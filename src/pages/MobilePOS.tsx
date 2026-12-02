import {ScanCelebration,useScanCelebration} from '@/components/scanner/ScanCelebration';
import {ProductPhoto} from '@/components/ProductPhoto';
import { UnknownBarcode } from '@/components/scanner/UnknownBarcode';
import { ScannerInput } from '@/components/scanner/ScannerInput';
import { getErrorMessage } from '@/utils/errorMessages';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Html5Qrcode, Html5QrcodeScannerState } from 'html5-qrcode';
import {
  MagnifyingGlassIcon,
  PlusIcon,
  MinusIcon,
  BoltIcon,
  XMarkIcon,
  ShoppingCartIcon,
  ArrowLeftIcon,
  UserIcon
} from '@heroicons/react/24/outline';
import { useAuthStore } from '@/stores/authStore';
import { useInventoryStore } from '@/stores/inventoryStore';
import { useCartStore, useCartSubtotal, useCartTaxBreakdown } from '@/stores/cartStore';
import { computeChange } from '@/lib/money';
import { formatCurrency, type Product, type PaymentMethod, PAYMENT_METHODS } from '@/types';
import { PaymentMethodIcon } from '@/components/ui/PaymentMethodIcon';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ReceiptModal, type ReceiptSale } from '@/components/pos/ReceiptModal';
import { CustomerPicker } from '@/components/CustomerPicker';

export function MobilePOS() {
  const {scan,celebrate}=useScanCelebration();
  const navigate = useNavigate();
  const { user, shop } = useAuthStore();
  const { loadAll, getProductByBarcode, searchProducts } = useInventoryStore();
  const { items, addItem, updateQuantity, checkout, clear, setPaymentMethod, customer, setCustomer } =
    useCartStore();
  const cartSubtotal = useCartSubtotal();
  const taxBreakdown = useCartTaxBreakdown();
  const cartTotal = taxBreakdown.total;

  const [unknownBarcode, setUnknownBarcode] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [showSearchResults, setShowSearchResults] = useState(false);
  // Customer attachment — required before a CREDIT ("on the book") sale.
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [flashlightOn, setFlashlightOn] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const lastScannedCode = useRef<string | null>(null);
  const [scanFeedback, setScanFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Cash payment modal — capture cash tendered + show change for cash sales
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [changeAmount, setChangeAmount] = useState(0);

  // Receipt modal shown after a successful sale (shared with the desktop POS)
  const [showReceipt, setShowReceipt] = useState(false);
  const [lastSale, setLastSale] = useState<ReceiptSale | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerRef = useRef<HTMLDivElement>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Load products on mount
  useEffect(() => {
    if (shop) {
      loadAll(shop.id);
    }
  }, [shop, loadAll]);

  // Handle barcode scan with debounce
  const handleBarcodeScan = useCallback((barcode: string) => {
    // Debounce repeated scans of the same code
    if (barcode === lastScannedCode.current) return;

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    lastScannedCode.current = barcode;

    debounceTimerRef.current = setTimeout(() => {
      lastScannedCode.current = null;
    }, 2000);

    const product = getProductByBarcode(barcode);

    // Clear previous feedback timer
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }

    if (product) {
      const inCart=useCartStore.getState().items.filter(i=>i.productId===product.id).reduce((n,i)=>n+i.quantity*(i.isPack?(product.packSize||1):1),0);
      if(product.trackStock!==false&&inCart>=product.quantity){setScanFeedback({type:'error',message:product.name+' has no more available stock'});return;}
      addItem(product);celebrate(product,useCartStore.getState().items.filter(i=>i.productId===product.id).reduce((n,i)=>n+i.quantity,0));
      setScanFeedback({ type: 'success', message: `Added: ${product.name}` });
      // Haptic feedback if available
      if (navigator.vibrate) {
        navigator.vibrate(100);
      }
    } else {
      setUnknownBarcode(barcode); setCameraEnabled(false);
      setScanFeedback({ type: 'error', message: `Not found: ${barcode}` });
      if (navigator.vibrate) {
        navigator.vibrate([100, 50, 100]);
      }
    }

    // Clear feedback after 2 seconds
    feedbackTimerRef.current = setTimeout(() => {
      setScanFeedback(null);
    }, 2000);
  }, [getProductByBarcode, addItem]);

  const handleHardwareScan = (barcode: string) => {
    // Separate physical triggers must count, even on the same barcode. Camera
    // frame debouncing is deliberately confined to handleBarcodeScan.
    const product = getProductByBarcode(barcode);
    if (!product) { setUnknownBarcode(barcode); setCameraEnabled(false); return; }
    const inCart = useCartStore.getState().items.filter(i => i.productId === product.id).reduce((n, i) => n + i.quantity * (i.isPack ? (product.packSize || 1) : 1), 0);
    if (product.trackStock !== false && inCart >= product.quantity) { showError(`${product.name} has no more available stock`); return; }
    addItem(product);celebrate(product,useCartStore.getState().items.filter(i=>i.productId===product.id).reduce((n,i)=>n+i.quantity,0));
    setScanFeedback({ type: 'success', message: `Added: ${product.name}` });
  };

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
        console.error('Flashlight toggle failed:', err);
      }
    }
  };

  // Search products
  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    if (value.trim().length >= 2) {
      const results = searchProducts(value);
      setSearchResults(results.slice(0, 5));
      setShowSearchResults(true);
    } else {
      setSearchResults([]);
      setShowSearchResults(false);
    }
  };

  // Add product from search
  const handleAddFromSearch = (product: Product) => {
    addItem(product);celebrate(product,useCartStore.getState().items.filter(i=>i.productId===product.id).reduce((n,i)=>n+i.quantity,0));
    setSearchQuery('');
    setShowSearchResults(false);
    setScanFeedback({ type: 'success', message: `Added: ${product.name}` });

    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = setTimeout(() => {
      setScanFeedback(null);
    }, 2000);
  };

  // Show a transient error toast on the scanner overlay.
  const showError = (message: string) => {
    setScanFeedback({ type: 'error', message });
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = setTimeout(() => setScanFeedback(null), 3000);
  };

  // Pick a payment method. Cash opens the tender/change modal first; the other
  // methods (card/MoMo/eMali) settle immediately. Mirrors POS.tsx.
  const handlePayment = (method: PaymentMethod) => {
    if (!user || !shop || items.length === 0) {
      showError('Cart is empty or not logged in');
      return;
    }
    if (method === 'cash') {
      setCashReceived('');
      setChangeAmount(0);
      setShowCashModal(true);
      return;
    }
    // Credit ("on the book") lands on a customer's ledger, so one must be
    // attached. Open the picker instead of dead-ending on an error toast.
    if (method === 'credit' && !customer) {
      showError('Attach a customer before selling on credit');
      setShowCustomerPicker(true);
      return;
    }
    void processPayment(method);
  };

  // Recompute change as the cashier types the cash tendered.
  const handleCashReceivedChange = (value: string) => {
    setCashReceived(value);
    const received = parseFloat(value) || 0;
    setChangeAmount(computeChange(cartTotal, received));
  };

  // Settle a cash sale once enough cash has been tendered.
  const processCashPayment = async () => {
    const received = parseFloat(cashReceived) || 0;
    if (received < cartTotal) {
      showError('Insufficient cash received');
      return;
    }
    setShowCashModal(false);
    await processPayment('cash', received, changeAmount);
  };

  // Run the actual checkout and surface the receipt on success.
  const processPayment = async (
    method: PaymentMethod,
    cashReceivedAmount?: number,
    changeGiven?: number
  ) => {
    if (!user || !shop) return;

    // Capture the booked-to customer's name before checkout clears the cart, so
    // the credit receipt can name them.
    const creditCustomerName = method === 'credit' ? customer?.name : undefined;

    setPaymentMethod(method);
    setIsProcessing(true);
    try {
      const sale = await checkout(user.id, shop.id);
      if (sale) {
        setLastSale({
          total: sale.totalAmount,
          subtotal: sale.subtotal ?? sale.totalAmount,
          discount: sale.discount ?? 0,
          tax: sale.tax ?? 0,
          items: sale.items,
          id: sale.id,
          receiptNumber: sale.receiptNumber,
          date: new Date(),
          paymentMethod: method,
          cashReceived: cashReceivedAmount,
          changeGiven,
          pendingSync: sale.pendingSync,
          customerName: creditCustomerName,
          customerBalance: sale.customerBalance,
        });
        setShowReceipt(true);
      } else {
        // Surface the store's error loudly — never silently swallow a failed sale.
        const error = useCartStore.getState().error;
        showError(error || 'Sale failed. Please try again.');
      }
    } catch (err: unknown) {
      console.error('Checkout failed:', err);
      showError(getErrorMessage(err) || 'Checkout failed. Try again.');
    }
    setIsProcessing(false);
  };

  const handleCloseReceipt = () => {
    setShowReceipt(false);
    setLastSale(null);
  };

  // Get total items count
  const totalItemsCount = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div className="h-dvh flex flex-col bg-cream overflow-hidden">
      <header className="flex items-center gap-3 border-b border-line px-3 py-2 shrink-0">
        <button type="button" aria-label="Back to the till" className="min-h-11 min-w-11 grid place-items-center" onClick={() => navigate('/pos')}><ArrowLeftIcon className="w-5 h-5" /></button>
        <div><p className="font-semibold text-sm">Scan & sell</p><p className="text-xs text-mute">{shop?.name}</p></div>
      </header>
      {unknownBarcode && <UnknownBarcode code={unknownBarcode} onDismiss={() => setUnknownBarcode('')} />}
      <ScanCelebration scan={scan}/><ScannerInput onScan={handleHardwareScan} enabled={!unknownBarcode && !isProcessing && !showCashModal && !showReceipt && !showCustomerPicker} />
      <button className="btn btn-secondary min-h-11 shrink-0" type="button" onClick={() => { setCameraEnabled(!cameraEnabled); setScannerError(null); }}>{cameraEnabled ? 'Turn camera off' : 'Use camera instead'}</button>
      {scanFeedback && !cameraEnabled && <div role={scanFeedback.type === 'error' ? 'alert' : 'status'} className={`px-4 py-2 text-sm shrink-0 ${scanFeedback.type === 'error' ? 'bg-bad/10 text-bad' : 'bg-ok/10 text-ok'}`}>{scanFeedback.message}</div>}
      {/* Scanner Section - ~25% of screen */}
      <div className={`on-ink relative h-[28vh] min-h-[180px] shrink-0 bg-ink-2 ${cameraEnabled ? '' : 'hidden'}`}>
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

          {/* Scan feedback toast */}
          {scanFeedback && (
            <div className={`absolute bottom-3 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full text-sm font-medium shadow-lg pointer-events-auto ${
              scanFeedback.type === 'success'
                ? 'bg-brand text-ink'
                : 'bg-bad text-cream'
            }`}>
              {scanFeedback.message}
            </div>
          )}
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

      {/* Search Section */}
      <div className="relative px-4 py-3 bg-sand border-b border-line flex-shrink-0">
        <div className="relative">
          <MagnifyingGlassIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-mute" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            placeholder="Search product name or code..."
            className="w-full pl-10 pr-4 py-3 bg-shade border border-line-strong rounded-sharp text-ink placeholder-mist focus:outline-none focus:ring-2 focus:ring-ink"
          />
          {searchQuery && (
            <button
              onClick={() => {
                setSearchQuery('');
                setShowSearchResults(false);
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-mute hover:text-ink"
            >
              <XMarkIcon className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Search Results Dropdown */}
        {showSearchResults && searchResults.length > 0 && (
          <div className="absolute left-4 right-4 top-full mt-1 bg-shade border border-line-strong rounded-sharp shadow-xl z-50 overflow-hidden">
            {searchResults.map((product) => (
              <button
                key={product.id}
                onClick={() => handleAddFromSearch(product)}
                className="w-full flex items-center gap-3 p-3 hover:bg-shade transition-colors border-b border-line-strong last:border-0"
              >
                {/* Product thumbnail placeholder */}
                <div className="w-10 h-10 rounded-full bg-mist flex items-center justify-center flex-shrink-0">
                  <span className="text-lg">{product.name.charAt(0).toUpperCase()}</span>
                </div>
                <div className="flex-1 text-left">
                  <p className="text-ink font-medium text-sm">{product.name}</p>
                  <p className="m text-brick text-sm">{formatCurrency(product.sellPrice)}</p>
                </div>
                <PlusIcon className="w-5 h-5 text-brick" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Order Items Section */}
      <div className="flex-1 flex flex-col min-h-0 bg-cream">
        {/* Section Header */}
        <div className="px-4 py-2 flex items-center justify-between bg-sand/50 border-b border-line flex-shrink-0">
          <div className="flex items-center gap-2">
            <ShoppingCartIcon className="w-5 h-5 text-mute" />
            <span className="text-ink font-medium">Order Items</span>
            {totalItemsCount > 0 && (
              <span className="px-2 py-0.5 bg-brand text-ink text-xs font-bold rounded-full">
                {totalItemsCount}
              </span>
            )}
          </div>
          {items.length > 0 && (
            <button
              onClick={clear}
              className="text-bad text-sm hover:text-bad"
            >
              Clear all
            </button>
          )}
        </div>

        {/* Items List */}
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-2">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-8">
              <div className="w-16 h-16 rounded-full bg-sand flex items-center justify-center mb-3">
                <ShoppingCartIcon className="w-8 h-8 text-mist" />
              </div>
              <p className="text-mute text-sm">No items yet</p>
              <p className="text-mist text-xs mt-1">Scan products to add them</p>
            </div>
          ) : (
            items.map((item) => {
              const unitPrice = item.isPack && item.product.packPrice
                ? item.product.packPrice
                : item.product.sellPrice;
              const itemKey = `${item.productId}-${item.isPack ? 'pack' : 'single'}`;

              return (
                <div
                  key={itemKey}
                  className="flex items-center gap-3 p-3 bg-sand rounded-sharp border border-line"
                >
                  {/* Product thumbnail */}
                  <div className="w-12 h-12 rounded-full bg-shade flex items-center justify-center flex-shrink-0 overflow-hidden">
                    <ProductPhoto product={item.product} className="w-12 h-12 object-contain rounded-lg"/>
                  </div>

                  {/* Product info */}
                  <div className="flex-1 min-w-0">
                    <p className="text-ink font-medium text-sm truncate">
                      {item.product.name}
                      {item.isPack && item.product.packSize && (
                        <span className="text-brick ml-1">({item.product.packSize}-Pack)</span>
                      )}
                    </p>
                    <p className="m text-brick text-sm font-medium">
                      {formatCurrency(unitPrice)}
                    </p>
                  </div>

                  {/* Quantity controls */}
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      onClick={() => updateQuantity(item.productId, item.quantity - 1, item.isPack)}
                      className="grid h-11 w-11 shrink-0 place-items-center border border-line-strong bg-cream transition-colors hover:border-ink"
                    >
                      <MinusIcon className="w-4 h-4" />
                    </button>
                    <span className="m w-9 text-center text-[15px] font-semibold">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() => updateQuantity(item.productId, item.quantity + 1, item.isPack)}
                      className="grid h-11 w-11 shrink-0 place-items-center border border-line-strong bg-cream transition-colors hover:border-ink"
                    >
                      <PlusIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Fixed Bottom Section */}
      <div className="flex-shrink-0 p-4 bg-sand border-t border-line safe-area-bottom">
        {/* Attached customer — required for a credit sale, optional otherwise
            (it just files the sale under their purchase history). */}
        <div className="flex items-center justify-between mb-3">
          <button
            onClick={() => setShowCustomerPicker(true)}
            className="flex items-center gap-2 text-sm text-body hover:text-ink transition-colors"
          >
            <UserIcon className="w-4 h-4" />
            {customer ? customer.name : 'Attach customer'}
          </button>
          {customer && (
            <button
              onClick={() => setCustomer(null)}
              className="text-xs text-mist hover:text-body transition-colors"
            >
              Remove
            </button>
          )}
        </div>

        {/* VAT breakdown — only when the shop charges tax */}
        {taxBreakdown.tax > 0 && (
          <div className="space-y-1 mb-2 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-mute">Subtotal</span>
              <span className="m text-body">{formatCurrency(cartSubtotal)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-mute">
                VAT ({shop?.taxRate}%{shop?.taxInclusive ? ' incl.' : ''})
              </span>
              <span className="m text-body">{formatCurrency(taxBreakdown.tax)}</span>
            </div>
          </div>
        )}

        {/* Total */}
        <div className="flex items-center justify-between mb-4">
          <span className="text-mute">Total</span>
          <span className="m text-2xl font-bold text-ink">
            {formatCurrency(cartTotal)}
          </span>
        </div>

        {/* Payment Method Selector — pick how the customer pays */}
        <div className="grid grid-cols-2 gap-2">
          {PAYMENT_METHODS.map((method) => (
            <button
              key={method.value}
              onClick={() => handlePayment(method.value)}
              disabled={items.length === 0 || isProcessing}
              className={`py-4 rounded-sharp font-semibold text-base flex items-center justify-center gap-2 transition-all ${
                items.length === 0 || isProcessing
                  ? 'bg-shade text-mist cursor-not-allowed'
                  : method.value === 'cash'
                    ? 'bg-ok text-cream hover:bg-ok active:scale-[0.98]'
                    : 'bg-brand text-ink hover:bg-brand active:scale-[0.98]'
              }`}
            >
              {isProcessing ? (
                <span className="w-5 h-5 border-2 border-cream border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <PaymentMethodIcon method={method.value} />
                  <span>{method.label}</span>
                </>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Cash Payment Modal — capture cash tendered + show change */}
      <Modal
        isOpen={showCashModal}
        onClose={() => setShowCashModal(false)}
        title="Cash Payment"
        size="sm"
      >
        <div className="space-y-6">
          {/* Total Due */}
          <div className="bg-shade/50 rounded-sharp p-4 text-center">
            <p className="text-sm text-mute mb-1">Total Due</p>
            <p className="m text-3xl font-bold text-ink">{formatCurrency(cartTotal)}</p>
          </div>

          {/* Cash Received Input */}
          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Cash Received
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-mute font-medium">E</span>
              <input
                type="number"
                inputMode="decimal"
                min={cartTotal}
                step="0.01"
                value={cashReceived}
                onChange={(e) => handleCashReceivedChange(e.target.value)}
                placeholder="0.00"
                autoFocus
                className="w-full pl-8 pr-4 py-4 text-2xl font-bold bg-shade border border-line-strong rounded-sharp text-ink placeholder-mist focus:outline-none focus:ring-2 focus:ring-ink text-center"
              />
            </div>
          </div>

          {/* Quick Amount Buttons */}
          <div className="grid grid-cols-4 gap-2">
            {[50, 100, 200, 500].map((amount) => (
              <button
                key={amount}
                onClick={() => handleCashReceivedChange(amount.toString())}
                className={`py-2 px-3 rounded-sharp text-sm font-medium border transition-colors ${
                  parseFloat(cashReceived) === amount
                    ? 'bg-wash border-ink text-brick'
                    : 'border-line-strong text-body hover:border-line-strong'
                }`}
              >
                E{amount}
              </button>
            ))}
          </div>

          {/* Exact Amount Button */}
          <button
            onClick={() => handleCashReceivedChange(cartTotal.toFixed(2))}
            className={`w-full py-2 rounded-sharp text-sm font-medium border transition-colors ${
              parseFloat(cashReceived) === cartTotal
                ? 'bg-ok/20 border-ok text-ok'
                : 'border-line-strong text-body hover:border-line-strong'
            }`}
          >
            Exact Amount ({formatCurrency(cartTotal)})
          </button>

          {/* Change Display */}
          {parseFloat(cashReceived) >= cartTotal && (
            <div className="bg-ok/20 border border-ok/30 rounded-sharp p-4 text-center">
              <p className="text-sm text-ok mb-1">Change Due</p>
              <p className="m text-3xl font-bold text-ok">{formatCurrency(changeAmount)}</p>
            </div>
          )}

          {/* Insufficient Warning */}
          {cashReceived && parseFloat(cashReceived) < cartTotal && (
            <div className="bg-bad/20 border border-bad/30 rounded-sharp p-3 text-center">
              <p className="text-bad text-sm">
                Insufficient amount. Need {formatCurrency(cartTotal - (parseFloat(cashReceived) || 0))} more.
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex gap-3">
            <Button
              variant="secondary"
              size="lg"
              className="flex-1"
              onClick={() => setShowCashModal(false)}
            >
              Cancel
            </Button>
            <Button
              variant="success"
              size="lg"
              className="flex-1"
              onClick={processCashPayment}
              disabled={!cashReceived || parseFloat(cashReceived) < cartTotal}
              isLoading={isProcessing}
            >
              <PaymentMethodIcon method="cash" />
              Complete Sale
            </Button>
          </div>
        </div>
      </Modal>

      {/* Receipt Modal — print + email share, shared with the desktop POS */}
      <ReceiptModal
        isOpen={showReceipt}
        onClose={handleCloseReceipt}
        sale={lastSale}
        shop={shop}
        customerPhone={customer?.phone || undefined}
      />

      {/* Customer Picker — attach a buyer, and the gate for credit sales. */}
      <CustomerPicker
        isOpen={showCustomerPicker}
        onClose={() => setShowCustomerPicker(false)}
        onSelect={(c) => {
          setCustomer(c);
          setShowCustomerPicker(false);
        }}
      />
    </div>
  );
}

export default MobilePOS;
