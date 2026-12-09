import {useSaleBarcodeSearch} from '@/components/scanner/useSaleBarcodeSearch';
import {needsCataloguePrice} from '@/lib/catalogueProduct';
import {ScanFeedback,useScanFeedback} from '@/components/scanner/ScanFeedback';
import { CartLink } from '@/components/pos/CartLink';
import { QuantityInput } from '@/components/pos/QuantityInput';
import {ProductPhoto} from '@/components/ProductPhoto';
import { UnknownBarcode } from '@/components/scanner/UnknownBarcode';
import { ScannerInput } from '@/components/scanner/ScannerInput';
import { getErrorMessage } from '@/utils/errorMessages';
import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  MinusIcon,
  TrashIcon,
  QrCodeIcon,
  BanknotesIcon,
  XMarkIcon,
  DevicePhoneMobileIcon,
  UserPlusIcon,
  UserCircleIcon,
} from '@heroicons/react/24/outline';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Toast } from '@/components/ui/Toast';
import { useToast } from '@/components/ui/useToast';
import { CustomerPicker } from '@/components/CustomerPicker';
import { ReceiptModal, type ReceiptSale } from '@/components/pos/ReceiptModal';
import { TillBanner } from '@/components/TillBanner';
import { useAuthStore } from '@/stores/authStore';
import { useInventoryStore } from '@/stores/inventoryStore';
import { useCartStore, useCartSubtotal, useCartDiscount, useCartTaxBreakdown } from '@/stores/cartStore';
import { computeChange } from '@/lib/money';
import { formatCurrency, type Product } from '@/types';
import { PaymentMethodIcon } from '@/components/ui/PaymentMethodIcon';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';

// Discount reasons for quick selection
const DISCOUNT_REASONS = [
  'Loyal customer',
  'Negotiated price',
  'Bulk purchase',
  'Damaged item',
  'Price match',
  'Promotion',
  'Other'
];

export function POS() {
  const {scan,confirmAdded}=useScanFeedback();
  const location = useLocation();
  const navigate = useNavigate();
  const cartPage = location.pathname === '/pos/cart';
  const cartHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (cartPage) cartHeading.current?.focus({ preventScroll: true });
  }, [cartPage]);
  const backToSelling = () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (location.state?.cartReturnTo === '/pos' || location.state?.cartReturnTo === '/pos/mobile') navigate(-1);
    else navigate('/pos', { replace: true });
  };
  const { user, shop } = useAuthStore();
  const { products, loadAll, getProductByBarcode } = useInventoryStore();
  const {
    items, addItem, removeItem, updateQuantity, setPaymentMethod, checkout, clear,
    setDiscountPercent, setDiscountAmount, clearDiscount,
    customer, setCustomer
  } = useCartStore();
  const cartSubtotal = useCartSubtotal();
  const discount = useCartDiscount();
  // Non-blocking feedback channel for a touchscreen POS — replaces native
  // alert() which freezes the till. Failures stay loud (error toasts).
  const { toast, showToast, dismissToast } = useToast();
  // Tax-aware money breakdown { subtotal, discount, tax, total }. `total` is the
  // amount actually collected (includes VAT when the shop charges it exclusively).
  const taxBreakdown = useCartTaxBreakdown();
  const cartTotal = taxBreakdown.total;

  const [unknownBarcode, setUnknownBarcode] = useState('');
  const [searchQuery, setSearchQuery] = useState(() => typeof location.state?.productSearch === 'string' ? location.state.productSearch : '');
  const [showScanner, setShowScanner] = useState(false);
  const [showPaymentMethods, setShowPaymentMethods] = useState(false);
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastSale, setLastSale] = useState<ReceiptSale | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const productListRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (unknownBarcode) return;
    const revealResults = () => {
      const list = productListRef.current, results = resultsRef.current;
      if (!list || !results || !list.clientHeight) return;
      const top = searchQuery.trim() ? results.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop : 0;
      list.scrollTo({ top, behavior: 'instant' });
    };
    revealResults();
    if (!searchQuery.trim()) return;
    window.addEventListener('resize', revealResults);
    window.visualViewport?.addEventListener('resize', revealResults);
    return () => {
      window.removeEventListener('resize', revealResults);
      window.visualViewport?.removeEventListener('resize', revealResults);
    };
  }, [searchQuery, unknownBarcode]);
  
  // Discount modal state
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  
  // Cash payment modal state
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [changeAmount, setChangeAmount] = useState(0);

  const closeDiscount = () => {
    setShowDiscountModal(false);
    setDiscountValue('');
    setDiscountReason('');
  };

  // Check if user can apply discounts
  const canDiscount = user?.role === 'owner' || user?.role === 'manager' || user?.canDiscount;
  const maxDiscountPercent = user?.role === 'owner' ? 100 : (user?.maxDiscountPercent ?? 20);

  useEffect(() => {
    if (shop) {
      loadAll(shop.id);
    }
  }, [shop, loadAll]);

  // Filter products by search
  const filteredProducts = searchQuery
    ? products.filter(p => 
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.category?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.barcode?.includes(searchQuery)
      )
    : products;

  // Group products by category
  const productsByCategory = filteredProducts.reduce((acc, product) => {
    const category = product.category || 'Other';
    if (!acc[category]) acc[category] = [];
    acc[category].push(product);
    return acc;
  }, {} as Record<string, Product[]>);

  const handleBarcodeScan = (barcode: string) => {
    const product = getProductByBarcode(barcode);
    if (product) {
      if(needsCataloguePrice(product)){showToast('Set this product’s selling price in Products first.','error');return;}
      if (product.trackStock !== false && useCartStore.getState().items.filter(i => i.productId === product.id).reduce((n, i) => n + i.quantity * (i.isPack ? (product.packSize || 1) : 1), 0) >= product.quantity) {
        showToast(`${product.name} has no more available stock`, 'error');
        return;
      }
      addItem(product);confirmAdded(product,useCartStore.getState().items.filter(i=>i.productId===product.id).reduce((n,i)=>n+i.quantity,0));
      setSearchQuery('');
      setShowScanner(false);
    } else {
      setSearchQuery('');
      setUnknownBarcode(barcode); setShowScanner(false);
    }
  };

  const scanSearchKey=useSaleBarcodeSearch(searchQuery,setSearchQuery,getProductByBarcode,handleBarcodeScan,!cartPage&&!unknownBarcode&&!showPaymentMethods&&!isProcessing&&!showScanner&&!showCashModal&&!showDiscountModal&&!showReceipt&&!showCustomerPicker);

  // Handle cash payment - show modal for change calculation
  const handleCashPayment = () => {
    if (!user || !shop || items.length === 0) {
      showToast('Cart is empty or not logged in', 'error');
      return;
    }
    setCashReceived('');
    setChangeAmount(0);
    setShowCashModal(true);
  };

  // Calculate change when cash received changes
  const handleCashReceivedChange = (value: string) => {
    setCashReceived(value);
    const received = parseFloat(value) || 0;
    setChangeAmount(computeChange(cartTotal, received));
  };

  // Process cash payment after receiving cash
  const processCashPayment = async () => {
    const received = parseFloat(cashReceived) || 0;
    if (received < cartTotal) {
      showToast('Insufficient cash received', 'error');
      return;
    }
    
    setShowCashModal(false);
    await processPayment('cash', received, changeAmount);
  };

  // Direct checkout with payment method
  const handlePayment = async (method: 'cash' | 'card' | 'momo' | 'emali' | 'credit') => {
    // Debug: check why payment might not work
    if (!user) {
      showToast('Please log in first', 'error');
      return;
    }
    if (!shop) {
      showToast('Shop not loaded', 'error');
      return;
    }
    if (items.length === 0) {
      showToast('Cart is empty', 'error');
      return;
    }

    setShowPaymentMethods(false);

    // For cash, show the cash modal first
    if (method === 'cash') {
      handleCashPayment();
      return;
    }

    // Credit ("on the book") requires an attached customer — the sale lands on
    // their ledger. Nudge the cashier to pick one instead of failing silently.
    if (method === 'credit' && !customer) {
      showToast('Attach a customer before selling on credit', 'error');
      setShowCustomerPicker(true);
      return;
    }

    await processPayment(method);
  };

  // Process the actual payment
  const processPayment = async (method: 'cash' | 'card' | 'momo' | 'emali' | 'credit', cashReceived?: number, changeGiven?: number) => {
    // Capture the booked-to customer's name before checkout clears the cart, so
    // the credit receipt can name them.
    const creditCustomerName = method === 'credit' ? customer?.name : undefined;
    const receiptCustomerPhone = customer?.phone || undefined;

    setPaymentMethod(method);
    setIsProcessing(true);

    try {
      const sale = await checkout(user!.id, shop!.id);
      setIsProcessing(false);

      if (sale) {
        setLastSale({
          total: sale.totalAmount,
          subtotal: sale.subtotal || sale.totalAmount,
          discount: sale.discount || 0,
          tax: sale.tax || 0,
          items: sale.items,
          id: sale.id,
          receiptNumber: sale.receiptNumber,
          date: new Date(),
          paymentMethod: method,
          cashReceived: cashReceived,
          changeGiven: changeGiven,
          pendingSync: sale.pendingSync,
          customerName: creditCustomerName,
          customerPhone: receiptCustomerPhone,
          customerBalance: sale.customerBalance,
        });
        setShowReceipt(true);
      } else {
        // Show error from cart store
        const error = useCartStore.getState().error;
        showToast(error || 'Sale failed. Please try again.', 'error');
      }
    } catch (err: unknown) {
      setIsProcessing(false);
      showToast(getErrorMessage(err) || 'An error occurred', 'error');
    }
  };

  const handleCloseReceipt = () => {
    setShowReceipt(false);
    setLastSale(null);
    if (cartPage) backToSelling();
  };

  return (
    <div className={`pos-workspace ${cartPage ? 'pos-cart-page' : ''}`}>
      {/* Products Section */}
      <section className="pos-catalogue" aria-label="Products for sale">
        {/* Search Bar */}
        <div className="pos-search flex flex-wrap gap-2 mb-3">
          <div className="min-w-0 flex-1 basis-40">
            <Input
              ref={searchRef}
              aria-label="Search products"
              placeholder="Search products or scan barcode..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={scanSearchKey}
              leftIcon={<MagnifyingGlassIcon className="w-5 h-5" />}
            />
          </div>
          <Button
            variant="secondary"
            onClick={() => setShowScanner(true)}
            className="px-4"
            title="Scan barcode"
            aria-label="Scan barcode"
          >
            <QrCodeIcon className="w-5 h-5" />
          </Button>
          {/* Mobile POS link - scan-centric mode */}
          <Link
            to="/pos/mobile"
            className="px-4 py-2 bg-brand hover:bg-brand text-ink rounded-sharp flex items-center gap-2 transition-colors"
            title="Scanner view for Android POS"
            aria-label="Reader view"
          >
            <DevicePhoneMobileIcon className="w-5 h-5" />
            <span className="text-sm font-medium">Reader</span>
          </Link>
          <CartLink className="pos-search-cart btn btn-secondary">Cart · {items.reduce((count, item) => count + item.quantity, 0)}</CartLink>
        </div>

        {/* Product Grid */}
        <div ref={productListRef} className="pos-product-list min-h-0 flex-1 overflow-y-auto pr-1">
          <TillBanner />
        {unknownBarcode && <UnknownBarcode code={unknownBarcode} onDismiss={() => setUnknownBarcode('')} />}
        <ScanFeedback scan={scan}/>
        <details className="mb-2 shrink-0 border-b border-line">
          <summary className="cursor-pointer py-3 text-sm text-mute">Scanner options</summary>
          <ScannerInput onScan={handleBarcodeScan} enabled={!cartPage && !unknownBarcode && !showPaymentMethods && !isProcessing && !showScanner && !showCashModal && !showDiscountModal && !showReceipt && !showCustomerPicker} />
        </details>

          <div ref={resultsRef} className="space-y-6">
          {Object.entries(productsByCategory).map(([category, categoryProducts]) => (
            <div key={category}>
              <div className="sticky top-0 z-10 mb-3 flex items-center gap-3 bg-cream py-1.5">
                <span className="eyebrow">{category}</span>
                <span className="h-px flex-1 bg-line" />
              </div>
              <div className="pos-product-grid">
                {categoryProducts.map((product) => {
                  const inCart = items.find(i => i.productId === product.id && !i.isPack);
                  const inCartPack = items.find(i => i.productId === product.id && i.isPack);
                  const isLowStock = product.trackStock !== false && product.quantity <= product.reorderAt;
                  const priceNeeded=needsCataloguePrice(product);
                  const isOutOfStock = priceNeeded || product.trackStock !== false && product.quantity <= 0;
                  const hasPack = product.packSize && product.packPrice;
                  const canSellPack = !priceNeeded && hasPack && (product.trackStock === false || product.quantity >= (product.packSize || 0));

                  return (
                    <div key={product.id} className="flex flex-col">
                      <button
                        onClick={() => !isOutOfStock && addItem(product)}
                        disabled={isOutOfStock}
                        className={`pos-product-card flex flex-1 flex-col justify-between text-left ${
                          inCart ? 'is-in-cart' : ''
                        } ${isOutOfStock ? 'opacity-60 cursor-not-allowed' : ''} ${
                          hasPack ? 'rounded-b-none border-b-0' : ''
                        }`}
                      >
                        <div className="pos-product-photo"><ProductPhoto product={product}/></div>
                        <div className="flex items-start justify-between gap-1.5">
                          <h4 className="line-clamp-2 text-[15px] font-medium leading-[1.3]">
                            {product.name}
                          </h4>
                          {inCart && (
                            <span className="m grid h-[19px] w-[19px] shrink-0 place-items-center bg-brand text-[11px] font-semibold text-ink">
                              {inCart.quantity}
                            </span>
                          )}
                        </div>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="m text-[16px] font-semibold">
                            {formatCurrency(product.sellPrice)}
                          </span>
                          <span className={`m text-[10.5px] ${
                            isOutOfStock ? 'font-medium text-bad' :
                            isLowStock ? 'font-medium text-warn' : 'text-mute'
                          }`}>
                            {priceNeeded ? 'SET PRICE' : isOutOfStock ? 'OUT' : isLowStock ? `${product.quantity} low` : `${product.quantity} left`}
                          </span>
                        </div>
                      </button>
                      {/* Pack option */}
                      {hasPack && (
                        <button
                          onClick={() => canSellPack && addItem(product, true)}
                          disabled={!canSellPack}
                          className={`rounded-b-sharp border px-3 py-2 text-[11.5px] transition-colors ${
                            inCartPack
                              ? 'border-ink bg-wash font-medium text-ink'
                              : 'border-line bg-sand text-body hover:border-line-strong'
                          } ${!canSellPack ? 'cursor-not-allowed opacity-60' : ''}`}
                        >
                          <span className="flex items-center justify-between">
                            <span className="m uppercase tracking-[0.04em]">{product.packSize}-pack</span>
                            <span className="m font-semibold">{formatCurrency(product.packPrice!)}</span>
                            {inCartPack && (
                              <span className="m ml-1 grid h-4 w-4 place-items-center bg-brand text-[10px] font-semibold text-ink">
                                {inCartPack.quantity}
                              </span>
                            )}
                          </span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {filteredProducts.length === 0 && (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <MagnifyingGlassIcon className="w-12 h-12 text-mist mb-3" />
              <p className="text-mute">No products found</p>
              <p className="text-sm text-mist">Try a different search term</p>
            </div>
          )}
          </div>
        </div>
      </section>

      {/* Cart Section */}
      <section id="pos-basket" aria-label="Current sale" className="pos-cart bg-sand/50 rounded-sharp border border-line/50">
        {/* Cart Header */}
        <div className="pos-cart-heading border-b border-line">
          <div className="flex items-center justify-between">
            {cartPage && <button type="button" className="btn btn-secondary" onClick={backToSelling}><ArrowLeftIcon className="h-5 w-5" />Back</button>}
            <h2 ref={cartHeading} tabIndex={-1} className="text-lg font-semibold text-ink">Cart</h2>
            {!cartPage && <CartLink className="text-sm underline min-h-12 flex items-center">Open cart</CartLink>}
            {items.length > 0 && (
              <button
                onClick={clear}
                className="text-sm text-bad hover:text-bad"
              >
                Clear all
              </button>
            )}
          </div>

        </div>
        <div className="pos-cart-content">
        <div className="p-4 border-b border-line">
          {/* Customer attach */}
          {customer ? (
            <div className="flex items-center gap-2 bg-shade/50 rounded-sharp px-3 py-2">
              <UserCircleIcon className="w-5 h-5 text-brick shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-ink truncate">{customer.name}</p>
                {customer.phone && (
                  <p className="text-xs text-mute truncate">{customer.phone}</p>
                )}
              </div>
              <button
                onClick={() => setCustomer(null)}
                className="p-1 rounded-sharp hover:bg-shade text-mute hover:text-bad"
                title="Remove customer"
              >
                <XMarkIcon className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              onClick={() => setShowCustomerPicker(true)}
              className="flex items-center gap-2 w-full px-3 py-2 rounded-sharp border border-dashed border-line-strong text-mute hover:border-ink/50 hover:text-brick transition-colors text-sm"
            >
              <UserPlusIcon className="w-5 h-5" />
              Attach customer (optional)
            </button>
          )}
        </div>

        {/* Cart Items */}
        {items.length > 0 && (
          <div className="flex shrink-0 items-center justify-between border-b border-line px-4 pb-2 pt-3">
            <span className="eyebrow">Item / quantity</span>
            <span className="eyebrow">Amount</span>
          </div>
        )}
        <div className="pos-cart-items px-4">
          {items.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-8 text-center">
              <BanknotesIcon className="mb-3 h-7 w-7 text-mist" />
              <p className="text-[13.5px] text-mute">Nothing rung up yet</p>
              <p className="m mt-1 text-[10.5px] uppercase tracking-[0.1em] text-mist">
                Tap a product to add it
              </p>
            </div>
          ) : (
            items.map((item) => {
              const unitPrice = item.isPack && item.product.packPrice 
                ? item.product.packPrice 
                : item.product.sellPrice;
              const itemKey = `${item.productId}-${item.isPack ? 'pack' : 'single'}`;
              const maxQty = item.isPack && item.product.packSize
                ? Math.floor(item.product.quantity / item.product.packSize)
                : item.product.quantity;

              return (
                <div key={itemKey} className="pos-cart-item">
                  <div className="pos-item-name min-w-0">
                    <h4 className="line-clamp-2 text-[15px] font-medium">
                      {item.product.name}
                      {item.isPack && item.product.packSize && (
                        <span className="m ml-1.5 text-[10.5px] uppercase tracking-[0.04em] text-brick">
                          {item.product.packSize}-pack
                        </span>
                      )}
                    </h4>
                    <p className="m mt-0.5 text-[10.5px] text-mute">
                      {formatCurrency(unitPrice)} {item.isPack ? 'per pack' : 'each'}
                    </p>
                  </div>
                  <div className="pos-quantity flex items-center">
                    <button
                      onClick={() => updateQuantity(item.productId, item.quantity - 1, item.isPack)}
                      aria-label="One fewer"
                      className="grid shrink-0 place-items-center border border-line-strong bg-cream transition-colors hover:border-ink"
                    >
                      <MinusIcon className="h-3.5 w-3.5" />
                    </button>
                    <QuantityInput quantity={item.quantity} max={item.product.trackStock !== false ? maxQty : undefined}
                      onCommit={quantity => updateQuantity(item.productId, quantity, item.isPack)}
                      onInvalid={message => showToast(message, 'error')}
                    />
                    <button
                      onClick={() => updateQuantity(item.productId, item.quantity + 1, item.isPack)}
                      disabled={item.product.trackStock !== false && item.quantity >= maxQty}
                      aria-label="One more"
                      className="grid shrink-0 place-items-center border border-line-strong bg-cream transition-colors hover:border-ink disabled:opacity-40"
                    >
                      <PlusIcon className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => removeItem(item.productId, item.isPack)}
                      aria-label={`Remove ${item.product.name}`}
                      className="ml-1.5 grid shrink-0 place-items-center text-mist transition-colors hover:text-bad"
                    >
                      <TrashIcon className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="pos-item-amount m text-right text-[15px] font-semibold">
                    {formatCurrency(unitPrice * item.quantity)}
                  </p>
                </div>
              );
            })
          )}
        </div>

        {/* Cart Footer - Payment Buttons */}
        {items.length > 0 && (
          <div className="pos-payment p-4 border-t border-line space-y-3">
            {/* Subtotal */}
            <div className="flex items-center justify-between text-sm">
              <span className="text-mute">Subtotal</span>
              <span className="m text-body">{formatCurrency(cartSubtotal)}</span>
            </div>
            
            {/* Discount Row */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-mute text-sm">Discount</span>
                {canDiscount && (
                  <button
                    onClick={() => setShowDiscountModal(true)}
                    className="text-xs text-brick hover:text-brick"
                  >
                    {discount ? 'Edit' : '+ Add'}
                  </button>
                )}
              </div>
              {discount ? (
                <div className="flex items-center gap-2">
                  <span className="m font-medium text-ok">
                    -{formatCurrency(discount.amount)}
                    {discount.percent && <span className="text-xs ml-1">({discount.percent}%)</span>}
                  </span>
                  <button 
                    onClick={clearDiscount}
                    aria-label="Remove discount"
                    className="text-bad hover:text-bad"
                  >
                    <XMarkIcon className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <span className="text-mist text-sm">-</span>
              )}
            </div>
            
            {/* Tax / VAT — only shown when the shop charges tax */}
            {taxBreakdown.tax > 0 && (
              <div className="flex items-center justify-between text-sm">
                <span className="text-mute">
                  VAT ({shop?.taxRate}%{shop?.taxInclusive ? ' incl.' : ''})
                </span>
                <span className="m text-body">{formatCurrency(taxBreakdown.tax)}</span>
              </div>
            )}


          </div>
        )}
        </div>
        <footer className="pos-checkout-footer border-t border-line">
          <div className="pos-footer-total"><span className="text-sm text-mute">Amount due</span><strong className="m text-2xl">{formatCurrency(cartTotal)}</strong></div>
          <Button className="pos-pay-action" size="lg" disabled={!items.length || isProcessing} onClick={() => setShowPaymentMethods(true)}>Choose payment</Button>
        </footer>
      </section>

      <CartLink
        className="pos-basket-toggle btn btn-primary"
      >
        <span>Open cart · {items.reduce((count, item) => count + item.quantity, 0)} items</span>
        <span className="m">{formatCurrency(cartTotal)}</span>
      </CartLink>

      <Modal isOpen={showPaymentMethods} onClose={() => setShowPaymentMethods(false)} title="Payment method" size="sm">
        <div className="text-sm text-mute">Amount due <strong className="m float-right text-ink">{formatCurrency(cartTotal)}</strong></div>
            {/* Payment Method Buttons */}
            <div className="grid grid-cols-2 gap-2 pt-2">
              <Button
                variant="primary"
                size="lg"
                className="w-full"
                onClick={() => handlePayment('cash')}
                isLoading={isProcessing}
              >
                <PaymentMethodIcon method="cash" />
                Cash
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                onClick={() => handlePayment('card')}
                isLoading={isProcessing}
              >
                <PaymentMethodIcon method="card" />
                Card
              </Button>
              <Button 
                variant="secondary" 
                size="lg"
                className="w-full"
                onClick={() => handlePayment('momo')}
                isLoading={isProcessing}
              >
                <PaymentMethodIcon method="momo" />
                MoMo
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                onClick={() => handlePayment('emali')}
                isLoading={isProcessing}
              >
                <PaymentMethodIcon method="emali" />
                eMali
              </Button>
            </div>

            {/* Credit / pay-later — books the sale to a customer's account.
                Requires an attached customer (enforced in handlePayment). */}
            <button
              onClick={() => handlePayment('credit')}
              disabled={isProcessing}
              className="flex h-[46px] w-full items-center justify-center gap-2 rounded-sharp border border-dashed border-brick/50 bg-transparent text-[13.5px] font-medium text-brick transition-colors hover:bg-wash disabled:opacity-50"
            >
              <PaymentMethodIcon method="credit" />
              Credit / On the book
              {customer && (
                <span className="text-xs text-brick/80">({customer.name.split(' ')[0]})</span>
              )}
            </button>
      </Modal>

      {/* Barcode Scanner Modal */}
      {showScanner && (
        <BarcodeScanner
          onScan={handleBarcodeScan}
          onClose={() => setShowScanner(false)}
        />
      )}

      {/* Customer Picker */}
      <CustomerPicker
        isOpen={showCustomerPicker}
        onClose={() => setShowCustomerPicker(false)}
        onSelect={(c) => {
          setCustomer(c);
          setShowCustomerPicker(false);
        }}
      />

      {/* Receipt Modal (shared with the mobile POS) */}
      <ReceiptModal
        isOpen={showReceipt}
        onClose={handleCloseReceipt}
        sale={lastSale}
        shop={shop}
        customerPhone={lastSale?.customerPhone}
      />

      {/* Discount Modal */}
      <Modal
        isOpen={showDiscountModal}
        onClose={closeDiscount}
        title="Apply Discount"
        size="sm"
        footer={<>
          {/* Action Buttons */}
          <div className="flex gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={closeDiscount}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              disabled={!discountValue || !discountReason || parseFloat(discountValue) <= 0}
              onClick={() => {
                const value = parseFloat(discountValue);
                if (value > 0 && discountReason) {
                  if (discountType === 'percent') {
                    // Check if within allowed limit
                    if (value > maxDiscountPercent) {
                      showToast(`Maximum discount is ${maxDiscountPercent}%`, 'error');
                      return;
                    }
                    setDiscountPercent(value, discountReason);
                  } else {
                    // Check if amount exceeds subtotal
                    if (value > cartSubtotal) {
                      showToast('Discount cannot exceed subtotal', 'error');
                      return;
                    }
                    setDiscountAmount(value, discountReason);
                  }
                  closeDiscount();
                }
              }}
            >
              Apply Discount
            </Button>
          </div>
        </>}
      >
        <div className="space-y-4">
          {/* Discount Type Toggle */}
          <div className="flex rounded-sharp bg-shade/50 p-1">
            <button
              onClick={() => setDiscountType('percent')}
              className={`flex-1 py-2 px-4 rounded-sharp text-sm font-medium transition-colors ${
                discountType === 'percent' 
                  ? 'bg-brand text-ink' 
                  : 'text-body hover:text-ink'
              }`}
            >
              Percentage (%)
            </button>
            <button
              onClick={() => setDiscountType('amount')}
              className={`flex-1 py-2 px-4 rounded-sharp text-sm font-medium transition-colors ${
                discountType === 'amount' 
                  ? 'bg-brand text-ink' 
                  : 'text-body hover:text-ink'
              }`}
            >
              Fixed Amount (E)
            </button>
          </div>

          {/* Discount Value Input */}
          <div>
            <label htmlFor="pos-discount-value" className="block text-sm font-medium text-body mb-2">
              {discountType === 'percent' ? 'Discount Percentage' : 'Discount Amount'}
            </label>
            <div className="relative">
              <input
                id="pos-discount-value"
                type="number"
                inputMode={discountType === 'percent' ? 'numeric' : 'decimal'}
                min="0"
                max={discountType === 'percent' ? maxDiscountPercent : cartSubtotal}
                step={discountType === 'percent' ? '1' : '0.01'}
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                placeholder={discountType === 'percent' ? 'e.g., 10' : 'e.g., 50.00'}
                className="w-full px-4 py-3 bg-shade border border-line-strong rounded-sharp text-ink placeholder-mist focus:outline-none focus:ring-2 focus:ring-ink"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-mute">
                {discountType === 'percent' ? '%' : 'E'}
              </span>
            </div>
            {discountType === 'percent' && maxDiscountPercent < 100 && (
              <p className="text-xs text-mute mt-1">
                Maximum discount allowed: {maxDiscountPercent}%
              </p>
            )}
          </div>

          {/* Quick Discount Buttons */}
          {discountType === 'percent' && (
            <div className="flex gap-2 flex-wrap">
              {[5, 10, 15, 20].filter(p => p <= maxDiscountPercent).map(percent => (
                <button
                  key={percent}
                  onClick={() => setDiscountValue(percent.toString())}
                  className={`px-3 py-1.5 rounded-sharp text-sm font-medium border transition-colors ${
                    discountValue === percent.toString()
                      ? 'bg-wash border-ink text-brick'
                      : 'border-line-strong text-body hover:border-line-strong'
                  }`}
                >
                  {percent}%
                </button>
              ))}
            </div>
          )}

          {/* Discount Reason */}
          <div>
            <label htmlFor="pos-discount-reason" className="block text-sm font-medium text-body mb-2">
              Reason (required)
            </label>
            <select
              id="pos-discount-reason"
              value={discountReason}
              onChange={(e) => setDiscountReason(e.target.value)}
              className="w-full px-4 py-3 bg-shade border border-line-strong rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink"
            >
              <option value="">Select reason...</option>
              {DISCOUNT_REASONS.map(reason => (
                <option key={reason} value={reason}>{reason}</option>
              ))}
            </select>
          </div>

          {/* Preview */}
          {discountValue && (
            <div className="bg-shade/30 rounded-sharp p-3 space-y-1">
              <div className="flex justify-between text-sm">
                <span className="text-mute">Subtotal</span>
                <span className="m text-ink">{formatCurrency(cartSubtotal)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-mute">Discount</span>
                <span className="text-ok">
                  -{formatCurrency(
                    discountType === 'percent' 
                      ? cartSubtotal * (parseFloat(discountValue) || 0) / 100
                      : parseFloat(discountValue) || 0
                  )}
                </span>
              </div>
              <div className="flex justify-between font-medium border-t border-line-strong pt-1">
                <span className="text-ink">New Total</span>
                <span className="m text-ink">
                  {formatCurrency(Math.max(0, 
                    cartSubtotal - (discountType === 'percent' 
                      ? cartSubtotal * (parseFloat(discountValue) || 0) / 100
                      : parseFloat(discountValue) || 0)
                  ))}
                </span>
              </div>
            </div>
          )}

        </div>
      </Modal>

      <Modal isOpen={showCashModal} onClose={() => setShowCashModal(false)} title="Cash Payment" size="sm"
        footer={<div className="flex gap-3"><Button variant="secondary" className="flex-1" onClick={() => setShowCashModal(false)}>Back</Button><Button className="flex-1" onClick={processCashPayment} disabled={!cashReceived || !Number.isFinite(Number(cashReceived)) || Number(cashReceived) < cartTotal} isLoading={isProcessing}>Complete Sale</Button></div>}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between"><span className="text-sm text-mute">Amount due</span><strong className="m text-2xl">{formatCurrency(cartTotal)}</strong></div>
          <Input label="Cash received" type="number" inputMode="decimal" min={cartTotal} step="0.01" value={cashReceived} onChange={e => handleCashReceivedChange(e.target.value)} placeholder="0.00" />
          <button type="button" className="btn btn-secondary w-full" onClick={() => handleCashReceivedChange(cartTotal.toFixed(2))}>Exact amount · {formatCurrency(cartTotal)}</button>
          <div className="grid grid-cols-4 gap-2">{[50,100,200,500].map(amount => <button key={amount} type="button" className="min-h-12 border border-line text-sm" onClick={() => handleCashReceivedChange(String(amount))}>{formatCurrency(amount)}</button>)}</div>
          <p className="min-h-6 text-sm" role="status">{cashReceived && (Number(cashReceived) >= cartTotal ? `Change due: ${formatCurrency(changeAmount)}` : `Still needed: ${formatCurrency(cartTotal - Number(cashReceived))}`)}</p>
        </div>
      </Modal>

      {/* Non-blocking feedback — rendered last so it paints above any open modal */}
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
