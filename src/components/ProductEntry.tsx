import { useEffect, useRef, useState } from 'react';
import { api, type BarcodeEntry, type ProductPhotoDraft } from '@/api/client';
import { prepareProductPhoto } from '@/lib/productPhoto';
import { ScannerInput } from '@/components/scanner/ScannerInput';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

export type ProductEntryDetails = Pick<ProductPhotoDraft, 'name' | 'brand' | 'packLabel' | 'barcode' | 'category'> & { imageUrl?: string };
interface Props {
  initialBarcode?: string;
  onBarcode: (code: string) => void;
  onApply: (details: ProductEntryDetails, photo?: File) => Promise<void>;
}
export function ProductEntry({ initialBarcode = '', onBarcode, onApply }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [match, setMatch] = useState<BarcodeEntry | null>(null);
  const [draft, setDraft] = useState<ProductPhotoDraft | null>(null);
  const [photo, setPhoto] = useState<File>();
  const [camera, setCamera] = useState(false);
  const started = useRef(false);
  const mounted = useRef(true);
  const locked = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function lookup(code: string) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(''); setMatch(null); setDraft(null); setPhoto(undefined); setMessage('');
    onBarcode(code); setCamera(false);
    try {
      const result = await api.lookupCatalogue(code);
      if (!mounted.current) return;
      if (!result.data) throw new Error(result.error || 'The catalogue could not be checked. Try again.');
      setMatch(result.data.product); setMessage(result.data.message);
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : 'Catalogue lookup failed.'); }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  useEffect(() => {
    if (initialBarcode && !started.current) { started.current = true; void lookup(initialBarcode); }
    // The URL barcode starts one lookup. Later scans use the same handler.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialBarcode]);
  async function readPhoto(file: File) {
    if (locked.current) return;
    locked.current = true; setBusy(true); setError(''); setMatch(null); setDraft(null); setMessage(''); setPhoto(undefined);
    try {
      const prepared = await prepareProductPhoto(file);
      const result = await api.readProductPhoto(prepared);
      if (!mounted.current) return;
      if (!result.data) throw new Error(result.error || 'The product photo could not be read.');
      setDraft(result.data); setPhoto(prepared);
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : 'Photo reading failed.'); }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  async function apply() {
    if (locked.current || (!match && !draft)) return;
    locked.current = true; setBusy(true); setError('');
    try {
      await onApply((match || draft)!, draft ? photo : undefined);
      setMatch(null); setDraft(null); setPhoto(undefined);
      setMessage('Details filled in. Check the label, then enter your own prices and starting stock below.');
    } catch (e) { setError(e instanceof Error ? e.message : 'The details could not be applied.'); }
    finally { locked.current = false; if (mounted.current) setBusy(false); }
  }
  return <Card className="mb-5 space-y-4" accent>
    <div><h2 className="font-semibold text-ink">Start with a barcode or photo</h2><p className="text-sm text-mute mt-1">Scan a package to check YeboMart’s shared catalogue, or read its label with Yebo AI. You can also fill in the form yourself.</p></div>
    <ScannerInput onScan={lookup} enabled={!busy && !camera} captureKeys={false} />
    <div className="flex flex-wrap gap-3 items-center">
      <Button type="button" variant="secondary" disabled={busy} onClick={() => setCamera(true)}>Scan with camera</Button>
      <label className="btn btn-secondary cursor-pointer">Read package label
        <input aria-label="Read package label" type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" capture="environment" disabled={busy} onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void readPhoto(file); }} />
      </label>
    </div>
    <p className="text-xs text-mute">Photo reading uses one AI question from your plan, then the standard credit rate. Your photo is sent to Yebo AI when selected. It is added to this product only when you use the draft.</p>
    {busy && <p role="status" className="text-sm text-mute">Working on the product details…</p>}
    {error && <p role="alert" className="text-sm text-bad">{error}</p>}
    {message && <p role="status" className="text-sm text-body">{message}</p>}
    {(match || draft) && <div className="border border-line-strong bg-shade p-4 space-y-3">
      <h3 className="font-semibold">{match ? 'Catalogue match — check the package' : 'Yebo AI draft — review before using'}</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {Object.entries({ Name: (match || draft)!.name, Brand: (match || draft)!.brand, 'Pack size': (match || draft)!.packLabel, Barcode: (match || draft)!.barcode, Category: (match || draft)!.category }).map(([label, value]) => <div key={label} className="contents"><dt className="text-mute">{label}</dt><dd className="break-words">{value || 'Not read — enter it below'}</dd></div>)}
      </dl>
      {match && <p className="text-xs text-mute">Source: {match.source}{match.sourceUrl && <> · <a className="underline" href={match.sourceUrl} target="_blank" rel="noreferrer">View source</a></>}</p>}
      {draft && <><p className="text-sm text-mute">{draft.evidence}</p>{draft.warnings.map((w, i) => <p className="text-sm text-brick" key={i}>{w}</p>)}</>}
      <div className="flex flex-wrap gap-2"><Button type="button" disabled={busy} onClick={apply}>Use these details</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => { setMatch(null); setDraft(null); setPhoto(undefined); }}>Enter details myself</Button></div>
    </div>}
    {camera && <BarcodeScanner onScan={lookup} onClose={() => setCamera(false)} />}
  </Card>;
}
