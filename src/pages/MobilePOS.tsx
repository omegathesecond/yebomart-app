import {useSaleBarcodeSearch} from '@/components/scanner/useSaleBarcodeSearch';
import {needsCataloguePrice} from '@/lib/catalogueProduct';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Html5Qrcode, Html5QrcodeScannerState } from 'html5-qrcode';
import { ArrowLeftIcon, MagnifyingGlassIcon, PlusIcon, BoltIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useAuthStore } from '@/stores/authStore';
import { useInventoryStore } from '@/stores/inventoryStore';
import { useCartStore, useCartTaxBreakdown } from '@/stores/cartStore';
import { formatCurrency, type Product } from '@/types';
import { ScannerInput } from '@/components/scanner/ScannerInput';
import { ScanFeedback, useScanFeedback } from '@/components/scanner/ScanFeedback';
import { UnknownBarcode } from '@/components/scanner/UnknownBarcode';
import { CartLink } from '@/components/pos/CartLink';

/** Reader mode collects products. Cart review and checkout use the shared till. */
export function MobilePOS() {
  const navigate = useNavigate();
  const { shop } = useAuthStore();
  const { loadAll, getProductByBarcode, searchProducts } = useInventoryStore();
  const { items, addItem } = useCartStore();
  const total = useCartTaxBreakdown().total;
  const { scan, confirmAdded } = useScanFeedback();
  const [unknownBarcode, setUnknownBarcode] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState('');
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [flashlightOn, setFlashlightOn] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerRef = useRef<HTMLDivElement>(null);
  const lastScannedCode = useRef<string | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { if (shop) void loadAll(shop.id); }, [shop, loadAll]);
  useEffect(() => () => { if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current); }, []);

  const addProduct = useCallback((product: Product) => {
    if(needsCataloguePrice(product)){setError('Set this product’s selling price in Products first.');return;}
    const inCart = useCartStore.getState().items.filter(item => item.productId === product.id).reduce((count,item) => count + item.quantity * (item.isPack ? (product.packSize || 1) : 1), 0);
    if (product.trackStock !== false && inCart >= product.quantity) { setError(`${product.name} has no more available stock`); return; }
    setError('');
    addItem(product);
    confirmAdded(product, useCartStore.getState().items.filter(item => item.productId === product.id).reduce((count,item) => count + item.quantity, 0));
  }, [addItem, confirmAdded]);
  const handleHardwareScan = useCallback((barcode: string) => {
    const product = getProductByBarcode(barcode);
    if (!product) { setUnknownBarcode(barcode); setCameraEnabled(false); return; }
    addProduct(product);
  }, [getProductByBarcode, addProduct]);
  const handleBarcodeScan = useCallback((barcode: string) => {
    if (barcode === lastScannedCode.current) return;
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    lastScannedCode.current = barcode;
    debounceTimerRef.current = setTimeout(() => { lastScannedCode.current = null; }, 2000);
    handleHardwareScan(barcode);
  }, [handleHardwareScan]);
  const scanSearchKey=useSaleBarcodeSearch(searchQuery,setSearchQuery,getProductByBarcode,handleHardwareScan,!unknownBarcode);
  // Camera is opt-in: paired HID readers do not require camera permission.
  useEffect(() => {
    if (!cameraEnabled) return;
    let mounted = true;
    let scanner: Html5Qrcode | null = null;

    const initScanner = async () => {
      try {
        if (!scannerContainerRef.current) return;

        scanner = new Html5Qrcode('mobile-scanner-region');
        scannerRef.current = scanner;

        const config = {
          fps: 10,
          qrbox: { width: 250, height: 120 },
          aspectRatio: 1.777,
          disableFlip: false,
        };

        await scanner.start(
          { facingMode: 'environment' },
          config,
          (decodedText) => {
            if (mounted) {
              handleBarcodeScan(decodedText);
            }
          },
          () => {
            // QR code parsing failure - ignore
          }
        );

        if (mounted) {
          setScannerError(null);
        }
      } catch (err: unknown) {
        console.error('Scanner init failed:', err);
        if (mounted) {
          setScannerError(
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Camera permission denied. Please allow camera access.'
              : 'Could not start camera. Try manual search below.'
          );
        }
      }
    };

    // Small delay to ensure DOM is ready
    const timer = setTimeout(initScanner, 300);

    return () => {
      mounted = false;
      clearTimeout(timer);
      if (scanner && scanner.getState() === Html5QrcodeScannerState.SCANNING) {
        scanner.stop().catch(() => {});
      }
    };
  }, [handleBarcodeScan, cameraEnabled]);

  // Toggle flashlight
  const toggleFlashlight = async () => {
    if (scannerRef.current) {
      try {
        const track = scannerRef.current.getRunningTrackCameraCapabilities?.();
        if (track && track.torchFeature()) {
          const newState = !flashlightOn;
          await track.torchFeature().apply(newState);
          setFlashlightOn(newState);
        }
      } catch (err: unknown) {
        setScannerError('The camera light could not be changed.');
      }
    }
  };


  const results = searchQuery.trim().length >= 2 ? searchProducts(searchQuery).slice(0, 10) : [];
  return <div className="reader-workspace bg-cream">
    <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-3 py-2">
      <button type="button" aria-label="Back to the till" className="btn btn-secondary" onClick={() => navigate('/pos')}><ArrowLeftIcon className="h-5 w-5" />Back</button>
      <h1 className="font-semibold">Scan & sell</h1>
      <button className="btn btn-secondary" type="button" onClick={() => { setCameraEnabled(value => !value); setScannerError(null); }}>{cameraEnabled ? 'Stop camera' : 'Camera'}</button>
    </header>
    <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 space-y-3">
      {unknownBarcode && <UnknownBarcode code={unknownBarcode} onDismiss={() => setUnknownBarcode('')} />}
      <ScannerInput onScan={handleHardwareScan} enabled={!unknownBarcode} />
      <ScanFeedback scan={scan} />
      {error && <p role="alert" className="border border-bad p-3 text-bad">{error}</p>}
      {/* Scanner Section - ~25% of screen */}
      <div className={`on-ink relative h-[28vh] min-h-[160px] max-h-[240px] shrink-0 bg-ink-2 ${cameraEnabled ? '' : 'hidden'}`}>
        {/* Scanner container */}
        <div
          ref={scannerContainerRef}
          id="mobile-scanner-region"
          className="w-full h-full"
        />

        {/* Scanner overlay UI */}
        <div className="absolute inset-0 pointer-events-none">
          {/* Top bar with back button and flashlight */}
          <div className="pointer-events-auto absolute inset-x-0 top-0 flex items-center justify-between bg-ink/70 p-3">
            <div className="flex items-center gap-3">
              <button
                onClick={() => navigate('/pos')}
                aria-label="Back to the till"
                className="grid h-11 w-11 place-items-center border border-cream/30 text-cream transition-colors hover:bg-cream/10"
              >
                <ArrowLeftIcon className="h-5 w-5" />
              </button>
              <span className="text-[14px] font-medium text-cream">Scan a barcode</span>
            </div>
            <button
              onClick={toggleFlashlight}
              aria-label={flashlightOn ? 'Turn the light off' : 'Turn the light on'}
              aria-pressed={flashlightOn}
              className={`grid h-11 w-11 place-items-center border transition-colors ${
                flashlightOn
                  ? 'border-brand bg-brand text-ink'
                  : 'border-cream/30 text-cream hover:bg-cream/10'
              }`}
            >
              <BoltIcon className="h-5 w-5" />
            </button>
          </div>

          {/* Scanning frame overlay */}
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="relative h-28 w-64">
              {/* Corner accents */}
              <div className="absolute -top-0.5 -left-0.5 h-[30px] w-[30px] border-t-3 border-l-3 border-brand" />
              <div className="absolute -top-0.5 -right-0.5 h-[30px] w-[30px] border-t-3 border-r-3 border-brand" />
              <div className="absolute -bottom-0.5 -left-0.5 h-[30px] w-[30px] border-b-3 border-l-3 border-brand" />
              <div className="absolute -bottom-0.5 -right-0.5 h-[30px] w-[30px] border-b-3 border-r-3 border-brand" />

              {/* Scanning line animation */}
              <div className="absolute inset-x-2 top-1/2 h-0.5 bg-brand animate-pulse" />
            </div>
          </div>

        </div>

        {/* Scanner error state */}
        {scannerError && (
          <div className="absolute inset-0 flex items-center justify-center bg-sand/90 p-4">
            <div className="text-center">
              <p className="text-body text-sm mb-2">{scannerError}</p>
              <p className="text-mist text-xs">Use manual search below</p>
            </div>
          </div>
        )}
      </div>


      <section aria-label="Find a product" className="space-y-3">
        <label className="block text-sm font-medium" htmlFor="reader-search">Find a product</label>
        <div className="relative"><MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-mute" /><input id="reader-search" ref={searchRef} type="search" inputMode="search" className="input pl-10" placeholder="Product name or code" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} onKeyDown={scanSearchKey} /></div>
        <div className="divide-y divide-line">{results.map(product => <button type="button" key={product.id} className="flex min-h-16 w-full items-center justify-between gap-3 py-3 text-left" disabled={needsCataloguePrice(product)||product.trackStock !== false && product.quantity <= 0} onClick={() => { addProduct(product); setSearchQuery(''); searchRef.current?.blur(); }}><span>{product.name}{product.category&&<span className="block text-xs text-mute">{product.category}</span>}<span className="m block text-sm text-mute">{needsCataloguePrice(product)?'Set price in Products':formatCurrency(product.sellPrice)}</span></span><PlusIcon className="h-5 w-5 shrink-0" /></button>)}</div>
        {searchQuery.trim().length >= 2 && !results.length && <p className="text-sm text-mute">No products found</p>}
      </section>
    </main>
    <footer className="shrink-0 border-t border-line p-3 safe-area-bottom"><CartLink from="/pos/mobile" className="btn btn-primary flex min-h-14 w-full justify-between"><span>Open cart · {items.reduce((count,item) => count + item.quantity, 0)} items</span><strong className="m">{formatCurrency(total)}</strong></CartLink></footer>
  </div>;
}
