import {normalizeGtin} from '@/lib/barcode';
import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {stageCapture,pairCapture,retryCapture} from '@/offline/captures';
import {db} from '@/lib/db';
import {getSyncContext} from '@/lib/outboxContext';
import {scopeFor,onDeviceChange} from '@/offline/products';
import type {LocalCapture} from '@/offline/types';
import {ScannerInput} from '@/components/scanner/ScannerInput';
import {BarcodeScanner} from '@/components/scanner/BarcodeScanner';
import {ProductPhoto} from '@/components/ProductPhoto';
import {useAuthStore} from '@/stores/authStore';
export function ProductCapture(){
 const [captures,setCaptures]=useState<LocalCapture[]>([]),[current,setCurrent]=useState<string>(),[shared,setShared]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[camera,setCamera]=useState(false);
 const photoInput=useRef<HTMLInputElement>(null);const pairing=useRef(false);const user=useAuthStore(s=>s.user);
 useEffect(()=>{let active=true;const load=async()=>{const c=getSyncContext();if(!c)return;const rows=await db.deviceCaptures.where('scope').equals(scopeFor(c)).reverse().sortBy('createdAt');if(active)setCaptures(rows.reverse());};const refresh=()=>void load().catch(e=>setError(e.message));refresh();const off=onDeviceChange(refresh);return()=>{active=false;off();};},[]);
 const selected=captures.find(c=>c.id===current);
 const receive=async(barcode:string)=>{
  if(!current||pairing.current)return;
  if(shared&&!normalizeGtin(barcode)){setError('Scan the product’s EAN/UPC barcode. This code did not pass its check digit.');return;}
  pairing.current=true;setError('');
  try{await pairCapture(current,barcode);setCurrent(undefined);setCamera(false);navigator.vibrate?.(50);}catch(e){setError(e instanceof Error?e.message:'This barcode could not be saved.');}finally{pairing.current=false;}
 };
 return <div className="max-w-3xl mx-auto p-4 space-y-5">
  <Link to="/products" className="text-sm underline">Back to products</Link>
  <div><h1 className="text-2xl font-bold">Build your product library</h1><p className="text-mute mt-1">One photo. One barcode. Next product.</p></div>
  {error&&<p role="alert" className="bg-red-50 text-red-800 p-3">{error}</p>}
  {!selected?<section className="rounded-2xl border border-line bg-white p-6 space-y-4">
    <p className="text-xs uppercase tracking-widest text-mute">Step 1 · Photograph one product</p>
    <p>Keep the whole package in view, with a little space around it. We’ll remove the background and crop it while you continue.</p>
    {user?.role==='owner'&&<label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={shared} onChange={e=>setShared(e.target.checked)} className="mt-1"/><span>Contribute these product photos and barcodes to YeboMart’s shared catalogue. Product identity is reviewed before publication; shop prices and stock stay private.</span></label>}
    <button className="btn btn-primary w-full min-h-16" disabled={busy} onClick={()=>photoInput.current?.click()}>{busy?'Saving photo on this device…':'Take product photo'}</button>
  </section>:<section className="rounded-2xl border border-line bg-white p-5 space-y-4">
    <div className="flex gap-4 items-center"><div className="h-32 w-32 shrink-0 bg-sand rounded-xl p-2"><ProductPhoto product={{captureId:selected.id,name:'Product capture'}}/></div><div><p className="text-xs uppercase tracking-widest text-mute">Step 2 · Scan its barcode</p><h2 className="font-bold text-lg mt-2">Photo saved. Keep moving.</h2><p className="text-sm text-mute">{selected.error||(selected.status==='LOCAL'?'Saved on device; waiting to upload.':'Photo cleanup is running in the background.')}</p></div></div>
    <ScannerInput key={selected.id} onScan={code=>void receive(code)} autoFocus/>
    <button className="btn btn-secondary w-full" onClick={()=>setCamera(true)}>Scan barcode with phone camera</button>
    <p className="text-xs text-mute">The pair saves as soon as you scan. The next photo is ready immediately.</p>
  </section>}
  <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" ref={photoInput} onChange={async e=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;setBusy(true);setError('');try{const c=await stageCapture(file,shared);setCurrent(c.id);}catch(e){setError(e instanceof Error?e.message:'Photo could not save.');}finally{setBusy(false);}}}/>
  {camera&&<BarcodeScanner onScan={code=>void receive(code)} onClose={()=>setCamera(false)}/>}
  <div><h2 className="font-semibold mb-3">Saved captures <span className="text-mute">{captures.length}</span></h2><div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{captures.map(c=><article key={c.id} className="rounded-xl bg-white border border-line p-3 min-w-0"><div className="h-32 mb-2"><ProductPhoto product={{captureId:c.id,name:c.draft?.name||'Product capture'}}/></div><p className="font-medium truncate">{c.draft?.name||c.barcode||'Waiting for barcode'}</p><p className="text-xs break-all">{c.barcode}</p><p className="text-xs text-mute mt-1">{c.status==='READY'?(c.shared?'Ready for catalogue review':'Photo ready'):c.status==='APPROVED'?'In shared catalogue':c.status==='FAILED'?'Needs attention':c.status==='LOCAL'?'Saved on device':'Processing photo'}</p>{c.error&&<p className="text-xs text-red-700 mt-1">{c.error}</p>}{!c.barcode&&<button className="text-xs underline min-h-11" onClick={()=>{setCurrent(c.id);setShared(c.shared);}}>Add barcode</button>}{c.status==='FAILED'&&!c.retakeRequired&&<button className="text-xs underline min-h-11" onClick={()=>void retryCapture(c.id).catch(e=>setError(e.message))}>Retry processing</button>}</article>)}</div></div>
 </div>;
}
