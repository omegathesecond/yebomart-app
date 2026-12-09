import {needsCataloguePrice} from '@/lib/catalogueProduct';
import { create } from 'zustand';
import type { CartItem, Product, PaymentMethod, Sale, SaleItem } from '@/types';
import type { Customer } from '@/api/client';
import {db} from '@/lib/db';
import {enqueue,scopeFor,readProducts,pendingFor} from '@/offline/products';
import { getSyncContext } from '@/lib/outboxContext';
import { computeCartTotal } from '@/lib/money';
import { useSyncStore } from '@/stores/syncStore';
import { useAuthStore } from '@/stores/authStore';
import { computeTax, shopTaxConfig } from '@/lib/tax';

interface DiscountInfo {
  amount: number;
  percent?: number;
  reason?: string;
  approvedBy?: string; // Manager ID if override needed
}

interface CartState {
  items: CartItem[];
  paymentMethod: PaymentMethod;
  discount: DiscountInfo | null;
  customer: Customer | null;
  isProcessing: boolean;
  error: string | null;
  
  // Computed
  totalItems: number;
  subtotal: number;
  
  // Actions
  addItem: (product: Product, isPack?: boolean, quantity?: number) => void;
  removeItem: (productId: string, isPack?: boolean) => void;
  updateQuantity: (productId: string, quantity: number, isPack?: boolean) => void;
  setItemCustomPrice: (productId: string, price: number, note?: string, isPack?: boolean) => void;
  clearItemCustomPrice: (productId: string, isPack?: boolean) => void;
  setDiscount: (discount: DiscountInfo) => void;
  setDiscountPercent: (percent: number, reason?: string, approvedBy?: string) => void;
  setDiscountAmount: (amount: number, reason?: string, approvedBy?: string) => void;
  clearDiscount: () => void;
  setPaymentMethod: (method: PaymentMethod) => void;
  setCustomer: (customer: Customer | null) => void;
  clear: () => void;
  checkout: (userId: string, shopId: string) => Promise<Sale | null>;
}

// Helper to get item price (respects custom price, pack price, or regular price)
const getItemPrice = (item: CartItem): number => {
  if (item.customPrice !== undefined) {
    return item.customPrice;
  }
  if (item.isPack && item.product.packPrice) {
    return item.product.packPrice;
  }
  return item.product.sellPrice;
};

export const useCartStore = create<CartState>((set, get) => ({
  items: [],
  paymentMethod: 'cash',
  discount: null,
  customer: null,
  isProcessing: false,
  error: null,

  get totalItems() {
    return get().items.reduce((sum, item) => sum + item.quantity, 0);
  },

  get subtotal() {
    return get().items.reduce((sum, item) => sum + (getItemPrice(item) * item.quantity), 0);
  },

  addItem: (product: Product, isPack: boolean = false, quantity: number = 1) => {
    set((state) => {
      // Find existing item (match by productId AND isPack)
      const existingIndex = state.items.findIndex(
        i => i.productId === product.id && (i.isPack || false) === isPack
      );
      
      if (existingIndex >= 0) {
        // Update existing item
        const newItems = [...state.items];
        newItems[existingIndex] = {
          ...newItems[existingIndex],
          quantity: newItems[existingIndex].quantity + quantity
        };
        return { items: newItems };
      } else {
        // Add new item
        return {
          items: [...state.items, { productId: product.id, product, quantity, isPack }]
        };
      }
    });
  },

  removeItem: (productId: string, isPack: boolean = false) => {
    set((state) => ({
      items: state.items.filter(i => !(i.productId === productId && (i.isPack || false) === isPack))
    }));
  },

  updateQuantity: (productId: string, quantity: number, isPack: boolean = false) => {
    if (quantity <= 0) {
      get().removeItem(productId, isPack);
      return;
    }
    
    set((state) => ({
      items: state.items.map(i => 
        (i.productId === productId && (i.isPack || false) === isPack) ? { ...i, quantity } : i
      )
    }));
  },

  // Set custom price for an item (for negotiated sales)
  setItemCustomPrice: (productId: string, price: number, note?: string, isPack: boolean = false) => {
    set((state) => ({
      items: state.items.map(i => 
        (i.productId === productId && (i.isPack || false) === isPack) 
          ? { ...i, customPrice: price, itemNote: note } 
          : i
      )
    }));
  },

  // Clear custom price for an item
  clearItemCustomPrice: (productId: string, isPack: boolean = false) => {
    set((state) => ({
      items: state.items.map(i => 
        (i.productId === productId && (i.isPack || false) === isPack) 
          ? { ...i, customPrice: undefined, itemNote: undefined } 
          : i
      )
    }));
  },

  // Set discount (raw)
  setDiscount: (discount: DiscountInfo) => {
    set({ discount });
  },

  // Set discount by percentage
  setDiscountPercent: (percent: number, reason?: string, approvedBy?: string) => {
    const subtotal = get().items.reduce((sum, item) => sum + (getItemPrice(item) * item.quantity), 0);
    const amount = Math.round((subtotal * percent / 100) * 100) / 100; // Round to 2 decimals
    set({ 
      discount: { 
        amount, 
        percent, 
        reason,
        approvedBy 
      } 
    });
  },

  // Set discount by fixed amount
  setDiscountAmount: (amount: number, reason?: string, approvedBy?: string) => {
    const subtotal = get().items.reduce((sum, item) => sum + (getItemPrice(item) * item.quantity), 0);
    const percent = subtotal > 0 ? Math.round((amount / subtotal * 100) * 10) / 10 : 0;
    set({ 
      discount: { 
        amount, 
        percent, 
        reason,
        approvedBy 
      } 
    });
  },

  clearDiscount: () => {
    set({ discount: null });
  },

  setPaymentMethod: (method: PaymentMethod) => {
    set({ paymentMethod: method });
  },

  setCustomer: (customer: Customer | null) => {
    set({ customer });
  },

  clear: () => {
    set({ items: [], paymentMethod: 'cash', discount: null, customer: null, error: null });
  },

  // Checkout via API — with an offline outbox fallback.
  //
  // Online: POST the sale, clear the cart, return the server sale.
  // Offline (or transport failure mid-request): enqueue the SAME payload in the
  // Dexie syncQueue and optimistically complete the sale locally. The drain in
  // syncStore replays it on reconnect; the server dedups on `localId` so an
  // online attempt whose response was lost is never double-applied.
  checkout: async (_userId, _shopId) => {
    const { items, paymentMethod, discount, customer } = get();

    const context = getSyncContext();
    if (!context || context.shopId !== _shopId || items.some(item => item.product.shopId !== context.shopId)) {
      set({ error: 'Sign in to this shop before completing the sale', isProcessing: false });
      return null;
    }

    // Calculate subtotal with custom/pack pricing
    const subtotal = items.reduce((sum, item) => {
      return sum + (getItemPrice(item) * item.quantity);
    }, 0);

    const discountAmount = discount?.amount || 0;

    // VAT. Computed from the shop's tax config with the SAME formula the server
    // uses, so amountPaid matches the server's total exactly (no false
    // "Insufficient payment"). Non-VAT shops (taxRate 0) → tax 0 and
    // total = subtotal - discount, unchanged from before.
    const { tax, total: totalAmount } = computeTax(
      subtotal,
      discountAmount,
      shopTaxConfig(useAuthStore.getState().shop),
    );

    if (items.length === 0) return null;
    if(items.some(item=>needsCataloguePrice(item.product))){set({isProcessing:false,error:'Set a selling price in Products before selling a synced product.'});return null;}

    // CREDIT ("on the book" / pay-later): the sale is booked against a customer's
    // ledger instead of being tendered now. A customer is mandatory — guard here
    // so we never queue an un-attachable credit sale (the server enforces this
    // too, but failing fast keeps the cashier from handing over goods first).
    const isCredit = paymentMethod === 'credit';
    if (isCredit && !customer) {
      set({ isProcessing: false, error: 'Attach a customer before selling on credit' });
      return null;
    }
    // Nothing is paid up front on a credit sale.
    const amountPaid = isCredit ? 0 : totalAmount;
    // Customer's projected new outstanding balance after this credit sale.
    // Online we prefer the authoritative figure the API returns; offline we show
    // this locally-computed projection so the receipt is still meaningful.
    let projectedBalance = isCredit && customer ? customer.balance + totalAmount : undefined;

    if(isCredit&&customer){
      try{
        for(const op of await pendingFor(context)){
          const saved=op.data as any;
          if(op.table!=='sales'||saved.paymentMethod!=='CREDIT'||saved.customerId!==customer.id)continue;
          if(!Number.isFinite(saved.subtotal)||!Number.isFinite(saved.discount))throw new Error('Review the earlier saved credit sale before adding more credit for this customer.');
          projectedBalance!+=computeTax(saved.subtotal,saved.discount,shopTaxConfig(useAuthStore.getState().shop)).total;
        }
      }catch(error){set({error:error instanceof Error?error.message:'Saved credit sales could not be checked.',isProcessing:false});return null;}
    }

    // Enforce the credit limit here, BEFORE we touch the network or the offline
    // outbox. Online the server re-checks this (defence in depth); but offline a
    // credit sale is queued and optimistically completed, so without this guard
    // an over-limit sale would be accepted locally (goods handed over) only to be
    // rejected by the server on sync — a silent failure. Mirror the server rule
    // exactly: creditLimit 0 = unlimited; reject only when the new balance would
    // exceed a configured (> 0) limit. No silent fallback — surface it as an error.
    if (isCredit && customer && customer.creditLimit > 0 && projectedBalance! > customer.creditLimit) {
      set({
        isProcessing: false,
        error: `Credit limit exceeded. Limit: ${customer.creditLimit}, current balance: ${customer.balance}, this sale: ${totalAmount}. New balance would be ${projectedBalance}.`,
      });
      return null;
    }

    set({ isProcessing: true, error: null });

    // Stable idempotency key for this checkout. Sent on the live attempt AND any
    // queued replay so the server commits the sale exactly once.
    const localId = crypto.randomUUID();

    // Format items for API
    const saleItems = items.map(item => {
      const price = getItemPrice(item);
      const originalPrice = item.isPack && item.product.packPrice
        ? item.product.packPrice
        : item.product.sellPrice;

      if (item.isPack && item.product.packSize && item.product.packPrice) {
        return {
          productId: item.productId,
          quantity: item.quantity * item.product.packSize, // Actual units sold
          unitPrice: price / item.product.packSize, // Per-unit price
          originalPrice: originalPrice / item.product.packSize,
          isPack: true,
          packQty: item.quantity,
          itemNote: item.itemNote
        };
      }
      return {
        productId: item.productId,
        quantity: item.quantity,
        unitPrice: price,
        originalPrice,
        itemNote: item.itemNote
      };
    });

    const payload = {
      items: saleItems,
      paymentMethod: paymentMethod.toUpperCase(),
      amountPaid,
      subtotal,
      discount: discountAmount,
      discountPercent: discount?.percent,
      discountReason: discount?.reason,
      discountApprovedBy: discount?.approvedBy,
      customerId: customer?.id,
      localId,
    };

    // Build receipt items BEFORE clearing cart. `saleId` is filled per-branch:
    // the server id when online, the localId when queued offline.
    const buildReceiptItems = (saleId: string): SaleItem[] =>
      items.map(item => {
        const price = getItemPrice(item);
        const originalPrice = item.isPack && item.product.packPrice
          ? item.product.packPrice
          : item.product.sellPrice;

        const productName = item.isPack && item.product.packSize && item.product.packPrice
          ? `${item.product.name} (${item.product.packSize}-Pack)`
          : item.product.name;

        return {
          id: crypto.randomUUID(),
          saleId,
          productId: item.productId,
          productName,
          quantity: item.quantity,
          originalPrice,
          unitPrice: price,
          totalPrice: price * item.quantity,
          itemDiscount: item.customPrice !== undefined ? (originalPrice - price) * item.quantity : undefined,
        };
      });

    let accepted=false;
    const receipt=(confirmed?:Partial<Sale>)=>({
      ...confirmed,id:confirmed?.id||localId,localId,pendingSync:!confirmed,
      items:buildReceiptItems(confirmed?.id||localId),subtotal,discount:discountAmount,
      discountPercent:discount?.percent,discountReason:discount?.reason,
      tax:confirmed?.tax??tax,totalAmount:confirmed?.totalAmount??totalAmount,
      paymentMethod,customerBalance:confirmed?.customerBalance??projectedBalance,createdAt:new Date(),
    } as Sale);
    try {
      const current=await readProducts(context);
      const units=new Map<string,number>();for(const item of saleItems)units.set(item.productId,(units.get(item.productId)||0)+item.quantity);
      for(const [id,quantity] of units){const product=current.find(p=>p.id===id);if(!product || product.trackStock!==false && quantity>product.quantity)throw new Error('The saved stock for an item is too low. Check the quantity before completing this sale.');}
      // Save before showing a receipt or contacting the server. A browser close
      // after this point leaves one stable operation to replay.
      await enqueue('sales','create',{...payload,offlineAt:new Date().toISOString()},context,localId);
      accepted=true;
      set({items:[],paymentMethod:'cash',discount:null,customer:null,isProcessing:false});
      await useSyncStore.getState().refreshPending();
      if(navigator.onLine)await useSyncStore.getState().replay();
      const saved=await db.deviceReceipts.get(scopeFor(context)+':'+localId);
      const confirmed=saved?.result as Partial<Sale>|undefined;
      return receipt(confirmed);
    }catch(error){
      if(accepted){useSyncStore.setState({lastError:'Sale saved on this device. Its sync status could not be read; reconnect and retry sync.'});return receipt();}
      set({isProcessing:false,error:error instanceof Error?error.message:'The sale could not be saved on this device.'});return null;
    }
  }
}));

// Selector helpers
export const useCartSubtotal = () => useCartStore((state) => 
  state.items.reduce((sum, item) => sum + (getItemPrice(item) * item.quantity), 0)
);

export const useCartTotal = () => useCartStore((state) => {
  const subtotal = state.items.reduce((sum, item) => sum + (getItemPrice(item) * item.quantity), 0);
  const discount = state.discount?.amount || 0;
  return computeCartTotal(subtotal, discount);
});

export const useCartDiscount = () => useCartStore((state) => state.discount);

/**
 * Full cart money breakdown including VAT, derived from the active shop's tax
 * config. Returns { subtotal, discount, tax, total }. For non-VAT shops tax is
 * 0 and total === subtotal - discount (same as useCartTotal).
 */
export const useCartTaxBreakdown = () => {
  const subtotal = useCartStore((state) =>
    state.items.reduce((sum, item) => sum + (getItemPrice(item) * item.quantity), 0),
  );
  const discountAmount = useCartStore((state) => state.discount?.amount || 0);
  const shop = useAuthStore((state) => state.shop);
  return computeTax(subtotal, discountAmount, shopTaxConfig(shop));
};

export const useCartItemCount = () => useCartStore((state) => 
  state.items.reduce((sum, item) => sum + item.quantity, 0)
);
