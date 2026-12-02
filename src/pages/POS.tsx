import {ScanCelebration,useScanCelebration} from '@/components/scanner/ScanCelebration';
import {ProductPhoto} from '@/components/ProductPhoto';
import { UnknownBarcode } from '@/components/scanner/UnknownBarcode';
import { ScannerInput } from '@/components/scanner/ScannerInput';
import { getErrorMessage } from '@/utils/errorMessages';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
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
  const {scan,celebrate}=useScanCelebration();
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
  const [searchQuery, setSearchQuery] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [showCart, setShowCart] = useState(false);
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastSale, setLastSale] = useState<ReceiptSale | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  
  // Discount modal state
  const [showDiscountModal, setShowDiscountModal] = useState(false);
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  
  // Cash payment modal state
  const [showCashModal, setShowCashModal] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [changeAmount, setChangeAmount] = useState(0);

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
      if (product.trackStock !== false && useCartStore.getState().items.filter(i => i.productId === product.id).reduce((n, i) => n + i.quantity * (i.isPack ? (product.packSize || 1) : 1), 0) >= product.quantity) {
        showToast(`${product.name} has no more available stock`, 'error');
        return;
      }
      addItem(product);celebrate(product,useCartStore.getState().items.filter(i=>i.productId===product.id).reduce((n,i)=>n+i.quantity,0));
      setSearchQuery('');
      showToast(`Added: ${product.name}`, 'success');
      setShowScanner(false);
    } else {
      setUnknownBarcode(barcode); setShowScanner(false);
    }
  };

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
  };

  return (
    <div className={`pos-workspace ${showCart ? 'pos-show-cart' : ''}`}>
      {/* Products Section */}
      <section className="pos-catalogue" aria-label="Products for sale">
        {/* Cash-drawer status — open till / cash up */}
        <TillBanner />
        {/* Search Bar */}
        <div className="pos-search flex flex-wrap gap-2 mb-3">
          <div className="min-w-0 flex-1 basis-40">
            <Input
              ref={searchRef}
              aria-label="Search products"
              placeholder="Search products or scan barcode..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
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
        </div>

        {unknownBarcode && <UnknownBarcode code={unknownBarcode} onDismiss={() => setUnknownBarcode('')} />}
      <ScanCelebration scan={scan}/><ScannerInput onScan={handleBarcodeScan} enabled={!unknownBarcode && !isProcessing && !showScanner && !showCashModal && !showDiscountModal && !showReceipt && !showCustomerPicker} />

        {/* Product Grid */}
        <div className="pos-product-list flex-1 overflow-y-auto space-y-6 pr-1">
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
                  const isOutOfStock = product.trackStock !== false && product.quantity <= 0;
                  const hasPack = product.packSize && product.packPrice;
                  const canSellPack = hasPack && (product.trackStock === false || product.quantity >= (product.packSize || 0));

                  return (
                    <div key={product.id} className="flex flex-col">
                      <button
                        onClick={() => !isOutOfStock && addItem(product)}
                        disabled={isOutOfStock}
                        className={`pos-product-card flex min-h-[112px] flex-1 flex-col justify-between text-left ${
                          inCart ? 'is-in-cart' : ''
                        } ${isOutOfStock ? 'opacity-60 cursor-not-allowed' : ''} ${
                          hasPack ? 'rounded-b-none border-b-0' : ''
                        }`}
                      >
                        <div className="h-20 mb-2"><ProductPhoto product={product}/></div>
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
                            {isOutOfStock ? 'OUT' : isLowStock ? `${product.quantity} low` : `${product.quantity} left`}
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
      </section>

      {/* Cart Section */}
      <section id="pos-basket" aria-label="Current sale" className="pos-cart bg-sand/50 rounded-sharp border border-line/50">
        {/* Cart Header */}
        <div className="p-4 border-b border-line space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-ink">Cart</h2>
            <button className="pos-back-to-products btn btn-secondary" onClick={() => setShowCart(false)}>Products</button>
            {items.length > 0 && (
              <button
                onClick={clear}
                className="text-sm text-bad hover:text-bad"
              >
                Clear all
              </button>
            )}
          </div>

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
        <div className="pos-cart-items overflow-y-auto px-4">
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
                    <input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max={maxQty}
                      value={item.quantity}
                      onChange={(e) => {
                        const qty = parseInt(e.target.value) || 0;
                        if (qty <= 0) {
                          removeItem(item.productId, item.isPack);
                        } else {
                          updateQuantity(item.productId, qty, item.isPack);
                        }
                      }}
                      aria-label="Quantity"
                      className="m border-y border-line-strong bg-cream px-0 text-center font-semibold focus:outline-none"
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

            {/* Amount due — the one ink band on the till. */}
            <div className="pos-total-band -mx-4">
              <span className="m text-[11px] uppercase tracking-[0.14em] text-mist">
                Amount due
              </span>
              <span className="m text-[28px] font-semibold tracking-[-0.02em]">
                {formatCurrency(cartTotal)}
              </span>
            </div>
            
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
          </div>
        )}
      </section>

      <button
        className="pos-basket-toggle btn btn-primary"
        onClick={() => setShowCart(value => !value)}
        aria-expanded={showCart}
        aria-controls="pos-basket"
      >
        <span>{showCart ? 'Back to products' : `Basket · ${items.reduce((count, item) => count + item.quantity, 0)} items`}</span>
        <span className="m">{formatCurrency(cartTotal)}</span>
      </button>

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
        customerPhone={customer?.phone || undefined}
      />

      {/* Discount Modal */}
      <Modal
        isOpen={showDiscountModal}
        onClose={() => {
          setShowDiscountModal(false);
          setDiscountValue('');
          setDiscountReason('');
        }}
        title="Apply Discount"
        size="sm"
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
            <label className="block text-sm font-medium text-body mb-2">
              {discountType === 'percent' ? 'Discount Percentage' : 'Discount Amount'}
            </label>
            <div className="relative">
              <input
                type="number"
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
            <label className="block text-sm font-medium text-body mb-2">
              Reason (required)
            </label>
            <select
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

          {/* Action Buttons */}
          <div className="flex gap-3 pt-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                setShowDiscountModal(false);
                setDiscountValue('');
                setDiscountReason('');
              }}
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
                  setShowDiscountModal(false);
                  setDiscountValue('');
                  setDiscountReason('');
                }
              }}
            >
              Apply Discount
            </Button>
          </div>
        </div>
      </Modal>

      {/* Cash Payment Modal */}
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
            <label htmlFor="pos-cash-received" className="block text-sm font-medium text-body mb-2">
              Cash Received
            </label>
            <div className="relative">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-mute font-medium">E</span>
              <input
                id="pos-cash-received"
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
            {[50, 100, 200, 500].map(amount => (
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

      {/* Non-blocking feedback — rendered last so it paints above any open modal */}
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
