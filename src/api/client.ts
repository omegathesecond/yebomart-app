// YeboMart PWA API Client
//
// Two auth flows live behind this client:
//   1. Owner — YeboID OAuth (PKCE). Token storage + silent refresh in
//      lib/yeboid.ts. Used by all owner-facing requests.
//   2. Staff — yebomart-internal token issued by /api/auth/login/user after
//      a phone+PIN check. Stored in localStorage under `yebomart_staff_token`.
//
// `getActiveToken()` returns whichever is present (staff takes precedence,
// since a shared POS device may have an owner-installed but be currently in
// staff mode). On 401 for owner mode we retry once after a yeboid refresh;
// on 401 for staff mode we surface it (no refresh — staff re-signs-in).

import * as yeboid from '@/lib/yeboid';
import type { Expense, ExpenseCategory, Product, Sale, SaleItem, Shop, User, Subscription, StockLog } from '@/types';
import type { Return, ReturnSale, Supplier, PurchaseOrder, StaffDetailData } from './models';

export interface ExchangeItemInput { productId: string; quantity: number }
interface ReturnInputBase {
  saleId?: string;
  customerId?: string;
  reason: string;
  items: Array<{ productId: string; productName: string; quantity: number; unitPrice: number; restockable: boolean }>;
  refundAmount?: number;
  notes?: string;
}
export type CreateReturnInput = ReturnInputBase & (
  | { type: 'EXCHANGE'; exchangeItems: ExchangeItemInput[] }
  | { type: 'REFUND' | 'STORE_CREDIT'; exchangeItems?: never }
);
export type ReplacementProduct = Pick<Product, 'id' | 'name' | 'sellPrice' | 'quantity' | 'isActive'>;

const API_URL = import.meta.env.VITE_API_URL || 'https://api.yebomart.com';

const STAFF_TOKEN_KEY = 'yebomart_staff_token';

/**
 * Sentinel returned by `request()` when the fetch itself fails (offline / DNS /
 * connection reset) rather than the server returning an error response. The
 * offline outbox keys off this to decide "queue + retry" vs "surface to user":
 * a transport failure is retryable; a 4xx is a real rejection that must not be
 * silently retried. Exported so callers compare against the constant, not a
 * brittle string literal.
 */
export const NETWORK_ERROR = 'Network error. Please try again.';

/**
 * Machine-readable `code` returned alongside a 402 from credit-gated endpoints
 * (AI routes). Callers compare against this constant — not a string literal —
 * to tell "out of credits" apart from a generic failure and route the user to
 * the billing/top-up page. Mirrors api/src/middleware/billing.middleware.ts.
 */
export const INSUFFICIENT_CREDITS = 'INSUFFICIENT_CREDITS';

/**
 * Machine-readable `code` returned with a 422 from the customer-credit endpoint
 * when a ledger entry would push the customer over their credit limit. Callers
 * compare against this constant (and read `meta.requiresOverride`) — not the
 * human `message` — to decide whether to prompt for an owner override. Mirrors
 * api/src/controllers/customer.controller.ts (addCredit).
 */
export const CREDIT_LIMIT_EXCEEDED = 'CREDIT_LIMIT_EXCEEDED';

interface ApiResponse<T> {
  data?: T;
  error?: string;
  message?: string;
  details?: unknown;
  /** Machine-readable error code from the API body (e.g. INSUFFICIENT_CREDITS). */
  code?: string;
  /**
   * Public structured details that accompany a `code` (never gated on the
   * server's NODE_ENV). For CREDIT_LIMIT_EXCEEDED this carries
   * `requiresOverride` plus the limit/balance figures.
   */
  meta?: {
    requiresOverride?: boolean;
    creditLimit?: number;
    currentBalance?: number;
    attemptedBalance?: number;
    [key: string]: unknown;
  };
  /** HTTP status of the response — lets callers branch on 402 etc. */
  status?: number;
}

// ── Cash session shapes (mirror api/src/services/cashSession.service.ts) ──
export interface CashSession {
  id: string;
  shopId: string;
  userId: string | null;
  openingFloat: number;
  openedAt: string;
  closedAt: string | null;
  countedCash: number | null;
  expectedCash: number | null;
  variance: number | null;
  status: 'OPEN' | 'CLOSED';
  notes: string | null;
  user?: { id: string; name: string } | null;
  // Present on GET /current (live tally since openedAt):
  cashSalesTotal?: number;
  cashSalesCount?: number;
  cashRefundsTotal?: number;
  cashRefundsCount?: number;
}

export interface CashSessionZReport {
  cashRefundsTotal: number;
  cashRefundsCount: number;
  session: {
    id: string;
    status: 'OPEN' | 'CLOSED';
    openingFloat: number;
    openedAt: string;
    closedAt: string | null;
    countedCash: number | null;
    expectedCash: number | null;
    variance: number | null;
    notes: string | null;
    cashier?: { id: string; name: string } | null;
  };
  shop?: { name: string; currency: string; currencySymbol: string } | null;
  transactionCount: number;
  gross: number;
  totalDiscount: number;
  net: number;
  tax: number;
  totalAmount: number;
  byPaymentMethod: { method: string; total: number; discount: number; count: number }[];
}

// ── Audit log shapes (mirror api/prisma/schema.prisma AuditLog model) ──

// Mirrors api/src/services/audit.service.ts AuditAction — kept as a plain
// string here (not a union) so an API-side action we haven't added to this
// list yet still renders instead of failing a type check.
export const AUDIT_ACTIONS = [
  'LOGIN',
  'LOGOUT',
  'PRODUCT_CREATE',
  'PRODUCT_UPDATE',
  'PRODUCT_DELETE',
  'SALE_CREATE',
  'SALE_VOID',
  'STOCK_ADJUST',
  'STOCK_RECEIVE',
  'USER_CREATE',
  'USER_UPDATE',
  'USER_DELETE',
  'EXPENSE_CREATE',
  'EXPENSE_DELETE',
  'SETTINGS_UPDATE',
  'LICENSE_APPLY',
] as const;

export interface AuditLogEntry {
  id: string;
  shopId: string;
  userId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | null;
  ipAddress?: string | null;
  createdAt: string;
  user?: { name: string; role: string } | null;
}

export interface AuditLogPagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

// ── Customer shapes (mirror api/src/controllers/customer.controller.ts) ──

export interface Customer {
  id: string;
  shopId: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  creditLimit: number;
  balance: number; // positive = customer owes the shop
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  _count?: { sales: number; credits: number };
}

export type CreditType = 'PURCHASE' | 'PAYMENT' | 'ADJUSTMENT' | 'REFUND';

export interface CustomerCredit {
  id: string;
  customerId: string;
  type: CreditType;
  amount: number;
  saleId?: string | null;
  note?: string | null;
  createdAt: string;
}

export interface CustomerSale {
  id: string;
  receiptNumber?: string | null;
  totalAmount: number;
  paymentMethod: string;
  createdAt: string;
  items?: Array<{
    id: string;
    productName: string;
    quantity: number;
    unitPrice: number;
    totalPrice: number;
  }>;
}

export interface CustomerDetail extends Customer {
  credits: CustomerCredit[];
  sales: CustomerSale[];
}

// ── Supplier ledger shapes (mirror api/src/controllers/supplier.controller.ts
// getLedger + purchaseOrder.controller.ts getPayments/recordPayment) ──

export type SupplierLedgerType = 'BILL' | 'PAYMENT' | 'ADJUSTMENT';

export interface SupplierLedgerEntry {
  id: string;
  supplierId: string;
  poId?: string | null;
  type: SupplierLedgerType;
  amount: number;
  note?: string | null;
  createdAt: string;
}

// ── Billing / credits (mirror api/src/config/creditPacks.ts + billing.routes.ts) ──

/** A purchasable credit pack. 1 credit = E1 (SZL); discounts are bonus credits. */
export interface CreditPack {
  id: 'STARTER' | 'STANDARD' | 'BULK';
  name: string;
  description: string;
  priceSzl: number;
  credits: number;
  discountPercent: number;
}

/** A YeboMart plan. TILL is free and is what a shop has when it has no
 *  subscription at all. An allowance of `null` means unlimited. */
export type PlanCode = 'TILL' | 'SHOP' | 'BUSY';

export interface Plan {
  code: PlanCode;
  name: string;
  tagline: string;
  price_szl: number;
  automated_messages: boolean;
  features: string[];
  allowances: Record<string, number | null>;
}

/** A plan cycle is PENDING until its invoice is paid, and PAST_DUE once it
 *  lapses. Both fall back to Till entitlements — the plan follows the money. */
export type SubscriptionStatus = 'PENDING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED';

export interface SubscriptionState {
  plan_code: PlanCode;
  status: SubscriptionStatus;
  current_period_start: string;
  current_period_end: string;
  cancel_at_period_end: boolean;
  /** Present only while a cycle is unpaid, so the UI can offer "Pay now". */
  invoice_number: string | null;
  pay_url: string | null;
}

export interface UsageSummary {
  plan_code: PlanCode;
  period_start: string;
  period_end: string | null;
  allowances: Array<{
    action: string;
    allowance: number | null;
    used: number;
    remaining: number | null;
  }>;
}

export interface SubscriptionResponse {
  subscription: SubscriptionState | null;
  usage: UsageSummary;
}

/** The shop's current wallet balance, from YeboPay. */
export interface CreditBalance {
  available: number;
  currency: string;
}

/** Result of POST /api/billing/checkout — the YeboPay-hosted checkout to redirect to. */
export interface TopUpCheckout {
  checkoutId: string;
  url: string | null;
  expiresAt?: string | null;
  status: string;
  pack: string;
  priceSzl: number;
  credits: number;
}

/** Result of POST /api/billing/checkout/confirm — latest balance after a top-up. */
export interface TopUpConfirmResult {
  completed: boolean;
  status: string;
  chargeId: string | null;
  balance: CreditBalance;
}

// ── Report shapes (mirror api/src/services/report.service.ts) ──

export interface ReportTotals {
  grossSales: number; returns: number; exchangeSales: number; totalSales: number;
  salesTax: number; returnedTax: number; exchangeTax: number; totalTax: number;
  grossCost: number; reversedCost: number; exchangeCost: number; totalCost: number;
  netRevenue: number; grossProfit: number;
}
export interface ReportEvidence {
  unknownCostCount?: number;
  receiptlessReturns: number; receiptlessCount: number;
  unvaluedExchange: number; unvaluedExchangeCount: number;
}
export interface SalesReport {
  summary: ReportTotals & ReportEvidence & {
    totalExpenses: number; netProfit: number; profitComplete: boolean;
    totalTransactions: number; averageBasket: number;
  };
  topProducts: Array<{ name: string; quantity: number; revenue: number }>;
  stock: { stockValue: number; lowStockCount: number; totalProducts: number };
}

/** Per-product performance row from GET /api/reports/products. */
export interface ProductReportRow extends ReportTotals {
  profitComplete?: boolean;
  id: string;
  name: string;
  category: string;
  quantitySold: number;
  revenue: number;
  cost: number;
  profit: number;
  /** Profit ÷ revenue × 100. */
  margin: number;
  averagePrice: number;
}

export interface ProductReport {
  range: { startDate: string; endDate: string };
  products: ProductReportRow[];
  adjustments: ReportEvidence;
  categories: Array<{ name: string; revenue: number; quantity: number }>;
}

/** Per-cashier performance row from GET /api/reports/staff. */
export interface StaffReportRow extends ReportTotals {
  id: string;
  name: string;
  role: string;
  totalSales: number;
  transactionCount: number;
  averageTransaction: number;
  voidCount: number;
}

export interface StaffReport {
  range: { startDate: string; endDate: string };
  staff: StaffReportRow[];
  adjustments: ReportEvidence;
}

export interface WeeklyReport {
  weekStart: string;
  weekEnd: string;
  summary: SalesReport['summary'] & { averageDaily: number };
  dailyBreakdown: Array<{
    date: string;
    sales: number;
    transactions: number;
    profit: number;
  }>;
}

// ── Expense shapes (mirror api/src/controllers/expense.controller.ts) ──

/** Raw expense as returned by yebomart-api (UPPERCASE category, ISO dates). */
interface ApiExpense {
  id: string;
  shopId: string;
  userId?: string | null;
  category: string;
  amount: number;
  description?: string | null;
  date: string;
  receiptUrl?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExpenseSummary {
  thisMonth: number;
  lastMonth: number;
  count: number;
  byCategory: Record<string, number>;
}

export interface ExpenseListResult {
  expenses: Expense[];
  totals: Record<string, number>;
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface NotificationSettings {
  notifyWhatsAppReports: boolean;
  notifyLowStock: boolean;
  notifyPhone: string | null;
  ownerPhone: string;
  /** Where the daily report actually goes: notifyPhone ?? ownerPhone. */
  recipientPhone: string;
}

export interface ReorderSuggestion {
  productId: string;
  name: string;
  barcode: string | null;
  category: string | null;
  unit: string;
  quantity: number;
  reorderAt: number;
  costPrice: number;
  velocityPerDay: number;
  /** Predicted days until stock-out; null when the product had no sales in the window. */
  daysOfCover: number | null;
  suggestedReorderQty: number;
  reason: 'predicted_stockout' | 'below_reorder';
}

export interface ReorderSuggestionsResponse {
  window: { days: number; within: number; targetCoverDays: number };
  total: number;
  items: ReorderSuggestion[];
}

export interface TaxSettings {
  taxRate: number;          // percent, e.g. 15 for 15% VAT
  taxInclusive: boolean;    // true = sell prices already include VAT
  taxNumber: string | null; // VAT registration number (prints on receipt)
}

/** Map the API's expense shape into the app's domain `Expense` (lowercase category, Date objects). */
function mapApiExpense(e: ApiExpense): Expense {
  return {
    id: e.id,
    shopId: e.shopId,
    category: (e.category?.toLowerCase() || 'other') as ExpenseCategory,
    amount: e.amount,
    description: e.description ?? undefined,
    date: new Date(e.date),
    receiptUrl: e.receiptUrl ?? undefined,
    createdAt: new Date(e.createdAt),
  };
}

export interface BarcodeEntry {
  gtin: string; barcode: string; name: string; brand: string; packLabel: string;
  category: string; imageUrl: string; markets: string[]; source: string; sourceUrl: string;
}
export interface ProductPhotoDraft {
  name: string; brand: string; packLabel: string; barcode: string; category: string;
  evidence: string; warnings: string[];
}

class ApiClient {
  // ── Token surface ─────────────────────────────────────────────────────

  private async getActiveToken(): Promise<string | null> {
    const staffToken = localStorage.getItem(STAFF_TOKEN_KEY);
    if (staffToken) return staffToken;
    return yeboid.getAccessToken();
  }

  setStaffToken(token: string) {
    // Clear any existing owner session first — only one principal active.
    yeboid.clearTokens();
    localStorage.setItem(STAFF_TOKEN_KEY, token);
  }

  clearStaffToken() {
    localStorage.removeItem(STAFF_TOKEN_KEY);
  }

  /** Wipe everything — call from logout. */
  clearAllTokens() {
    yeboid.clearTokens();
    this.clearStaffToken();
  }

  private onSessionExpired: (() => void) | null = null;

  setSessionExpiredCallback(callback: () => void) {
    this.onSessionExpired = callback;
  }

  private forceLogout() {
    this.clearAllTokens();
    this.onSessionExpired?.();
  }

  // ── Request core ──────────────────────────────────────────────────────

  async request<T>(
    endpoint: string,
    options: RequestInit = {},
    opts: { retried?: boolean; token?: string; isCurrent?: () => boolean } = {},
  ): Promise<ApiResponse<T>> {
    const url = `${API_URL}${endpoint}`;
    const token = opts.token ?? await this.getActiveToken();
    if (opts.isCurrent && !opts.isCurrent()) return { error: 'Session changed. Sale remains saved.' };

    // FormData bodies (multipart uploads) must NOT get a manual Content-Type:
    // the browser needs to set its own with the multipart boundary.
    const isFormData = options.body instanceof FormData;

    const headers: HeadersInit = {
      ...(!isFormData && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
      ...options.headers,
    };

    let response: Response;
    try {
      response = await fetch(url, { ...options, headers });
    } catch {
      return { error: NETWORK_ERROR };
    }

    if (response.status === 401 && opts.isCurrent && !opts.isCurrent()) {
      return { error: 'Session changed. Sale remains saved.' };
    }

    // Scoped requests never refresh from shared browser credentials.
    if (response.status === 401 && opts.token) {
      return { error: 'Session expired. Sign in again to sync saved sales.', status: 401 };
    }

    if (
      response.status === 401 &&
      !opts.retried &&
      !endpoint.includes('/auth/')
    ) {
      const staffToken = localStorage.getItem(STAFF_TOKEN_KEY);
      if (staffToken) {
        // Staff tokens don't refresh — surface the session expiry.
        this.forceLogout();
        return { error: 'Session expired. Please sign in again.' };
      }
      // Owner mode: try one silent refresh, then retry.
      yeboid.clearTokens();
      const fresh = await yeboid.getAccessToken();
      if (opts.isCurrent && !opts.isCurrent()) return { error: 'Session changed. Sale remains saved.' };
      if (fresh) {
        return this.request<T>(endpoint, options, { ...opts, retried: true });
      }
      this.forceLogout();
      return { error: 'Session expired. Please sign in again.' };
    }

    const json = await response.json().catch(() => ({}));

    if (!response.ok || json.success === false) {
      const errorMessage = json.message || json.error || 'Request failed';
      const details = json.details || json.errors;
      return { error: errorMessage, details, code: json.code, meta: json.meta, status: response.status };
    }

    return { data: Object.prototype.hasOwnProperty.call(json, 'data') ? json.data : json, message: json.message, status: response.status };
  }

  // ── Auth ──────────────────────────────────────────────────────────────

  /**
   * POST /api/auth/yeboid/exchange — owner sign-in / sign-up.
   *
   * Browser already exchanged the PKCE code for tokens. We send the access
   * token (+ optional bootstrap fields for first-time signup) to yebomart-api
   * which validates the token via JWKS and looks up / creates the Shop.
   */
  async exchangeYeboid(
    accessToken: string,
    bootstrap?: { shopName?: string; businessType?: string; assistantName?: string },
  ): Promise<ApiResponse<{ shop: Shop; isNewShop: boolean }>> {
    return this.request('/api/auth/yeboid/exchange', {
      method: 'POST',
      body: JSON.stringify({ accessToken, ...bootstrap }),
    });
  }

  /** Staff PIN login. Returns the yebomart-issued token; caller stores it. */
  async staffLogin(phone: string, pin: string, isCurrent?: () => boolean) {
    const response = await this.request<{
      accessToken: string;
      shop: Shop;
      user: User;
    }>('/api/auth/login/user', {
      method: 'POST',
      body: JSON.stringify({ phone, pin }),
    }, { isCurrent });

    if (isCurrent && !isCurrent()) return { error: 'Sign-in was cancelled' };
    if (response.data) {
      this.setStaffToken(response.data.accessToken);
      return {
        data: {
          token: response.data.accessToken,
          user: {
            id: response.data.user.id,
            shopId: response.data.shop.id,
            name: response.data.user.name,
            phone: response.data.user.phone,
            pin: '',
            role: response.data.user.role?.toLowerCase() as
              | 'owner'
              | 'manager'
              | 'cashier',
            isActive: true,
            createdAt: new Date(),
          },
          shop: response.data.shop,
        },
      };
    }
    return { error: response.error || 'Login failed', details: response.details };
  }

  async getMe(token?: string): Promise<ApiResponse<{ user: User; shop: Shop; subscription: Subscription | null }>> {
    const response = await this.request<{ shop: Shop; role?: string; user?: User; subscription?: Subscription }>(
      '/api/auth/me', {}, { token },
    );
    if (!response.data) return { ...response, data: undefined };
    const { shop, role, user, subscription } = response.data;
    if (!shop?.id || (!user && role !== 'OWNER')) return { error: 'Sign-in returned an incomplete business profile.' };
    const normalized = user ? { ...user, shopId: shop.id, role: user.role.toLowerCase() as User['role'] } : {
      id: shop.id, shopId: shop.id, name: shop.ownerName, phone: shop.ownerPhone,
      role: 'owner' as const, pin: '', isActive: true, createdAt: shop.createdAt,
    };
    return { ...response, data: { shop, user: normalized, subscription: subscription ?? null } };
  }

  // ── Notification settings ─────────────────────────────────────────────

  /** GET /api/shops/notifications — current shop's WhatsApp report / low-stock prefs. */
  async getNotificationSettings() {
    return this.request<NotificationSettings>('/api/shops/notifications');
  }

  /** PATCH /api/shops/notifications — owner-only. Send only the fields you change. */
  async updateNotificationSettings(data: Partial<Pick<NotificationSettings, 'notifyWhatsAppReports' | 'notifyLowStock' | 'notifyPhone'>>) {
    return this.request<NotificationSettings>('/api/shops/notifications', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // ── Tax / VAT settings ────────────────────────────────────────────────

  /** GET /api/shops/tax — current shop's VAT rate / inclusive flag / VAT number. */
  async getTaxSettings() {
    return this.request<TaxSettings>('/api/shops/tax');
  }

  /** PATCH /api/shops/tax — owner-only. Send only the fields you change. */
  async updateTaxSettings(data: Partial<TaxSettings>) {
    return this.request<TaxSettings>('/api/shops/tax', {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  /**
   * PATCH /api/shops/:id — owner-only. Persists shop profile fields (name,
   * ownerName, assistantName, address, etc.). Returns the updated shop so the
   * caller can replace its local copy with the authoritative server record.
   */
  async updateShop(
    id: string,
    data: { name?: string; ownerName?: string; assistantName?: string; address?: string; businessType?: string; currency?: string; timezone?: string; logoUrl?: string },
  ) {
    return this.request<Shop>(`/api/shops/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  // ── Uploads ───────────────────────────────────────────────────────────

  /**
   * POST /api/upload — multipart upload to R2 (field name must be `file`,
   * per api/src/routes/upload.routes.ts). Returns the public R2 url on
   * success; callers must surface `error` loudly rather than falling back
   * to a fabricated url.
   */
  async uploadImage(file: File): Promise<ApiResponse<{ url: string; key: string }>> {
    const formData = new FormData();
    formData.append('file', file);
    return this.request<{ url: string; key: string }>('/api/upload', {
      method: 'POST',
      body: formData,
    });
  }

  async lookupCatalogue(barcode: string) {
    return this.request<{ product: BarcodeEntry | null; message: string }>(`/api/catalogue/barcode/${encodeURIComponent(barcode)}`);
  }
  async readProductPhoto(file: File) {
    const body = new FormData(); body.append('file', file);
    return this.request<ProductPhotoDraft>('/api/catalogue/photo-draft', { method: 'POST', body });
  }

  // ── Products ──────────────────────────────────────────────────────────

  async getProducts(params?: { page?: number; limit?: number; search?: string; isActive?: boolean }) {
    const query = params
      ? `?${new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]))}`
      : '';
    return this.request<Product[]>(`/api/products${query}`);
  }

  async createProduct(data: Partial<Product>) {
    return this.request<Product>('/api/products', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateProduct(id: string, data: Partial<Product>) {
    return this.request<Product>(`/api/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteProduct(id: string) {
    return this.request<void>(`/api/products/${id}`, {
      method: 'DELETE',
    });
  }

  // ── Bulk operations ───────────────────────────────────────────────────

  async bulkImportProducts(products: Partial<Product>[], updateExisting = false) {
    return this.request<{
      created: number;
      updated: number;
      skipped: number;
      errors: unknown[];
    }>('/api/products/bulk/import', {
      method: 'POST',
      body: JSON.stringify({ products, updateExisting }),
    });
  }

  async bulkUpdateProducts(updates: Partial<Product>[]) {
    return this.request<{ updated: number; failed: number; errors: unknown[] }>(
      '/api/products/bulk/update',
      {
        method: 'POST',
        body: JSON.stringify({ updates }),
      },
    );
  }

  async exportProducts() {
    const token = await this.getActiveToken();
    const response = await fetch(`${API_URL}/api/products/export`, {
      headers: { ...(token && { Authorization: `Bearer ${token}` }) },
    });
    return response.text();
  }

  // ── Sales ─────────────────────────────────────────────────────────────

  async getSales(params?: { startDate?: string; endDate?: string }) {
    const query = params ? `?${new URLSearchParams(params as Record<string, string>)}` : '';
    return this.request<Sale[]>(`/api/sales${query}`);
  }

  async createSale(data: {
    items: Pick<SaleItem, 'productId' | 'quantity' | 'unitPrice'>[];
    paymentMethod: string;
    amountPaid: number;
    subtotal?: number;
    discount?: number;
    discountPercent?: number;
    discountReason?: string;
    discountApprovedBy?: string;
    customerId?: string | null;
    // Offline outbox idempotency: a client-generated id (sent on both the live
    // attempt and any queued replay) lets the API dedup, plus when the sale was
    // actually rung up. See SaleService.create + the syncQueue drain.
    localId?: string;
    offlineAt?: string;
  }, scope?: { shopId: string; token: string; isCurrent: () => boolean }) {
    // A scoped replay must never fall through to shared browser credentials.
    if (scope && (!scope.token || !scope.shopId)) {
      return { error: 'Verified session required. Sale remains saved.' };
    }
    return this.request<Sale>('/api/sales', {
      method: 'POST',
      body: JSON.stringify(data),
      ...(scope && { headers: { 'X-Shop-Id': scope.shopId } }),
    }, { isCurrent: scope?.isCurrent, token: scope?.token });
  }

  // ── Stock ─────────────────────────────────────────────────────────────

  async adjustStock(
    productId: string,
    data: { type: string; quantity: number; note?: string },
  ) {
    return this.request<{ product: Product; stockLog: StockLog }>('/api/stock/adjust', {
      method: 'POST',
      body: JSON.stringify({ productId, ...data }),
    });
  }

  /**
   * POST /api/stock/receive — purpose-built restock.
   *
   * Unlike adjustStock (shrinkage/counts), this records a RESTOCK movement and,
   * when `costPrice` is supplied, updates the product's cost so COGS/profit stay
   * accurate after a supplier price change. The endpoint takes an `items[]`
   * batch; we send a single-item batch for the receive modal.
   */
  async receiveStock(
    productId: string,
    data: { quantity: number; note?: string; costPrice?: number },
  ) {
    return this.request<Array<{ product: Product; stockLog: StockLog }>>('/api/stock/receive', {
      method: 'POST',
      body: JSON.stringify({
        items: [
          {
            productId,
            quantity: data.quantity,
            ...(data.note ? { note: data.note } : {}),
            ...(data.costPrice !== undefined ? { costPrice: data.costPrice } : {}),
          },
        ],
      }),
    });
  }

  async getStockLogs(productId?: string) {
    const endpoint = productId
      ? `/api/stock/movements?productId=${productId}`
      : '/api/stock/movements';
    return this.request<StockLog[]>(endpoint);
  }

  /**
   * GET /api/stock/reorder-suggestions — sales-velocity reorder suggestions.
   * Returns products predicted to run out within `within` days (or already
   * below their reorder threshold), each with a daily sales velocity, days of
   * cover, and a suggested reorder quantity.
   */
  async getReorderSuggestions(params?: {
    days?: number;
    within?: number;
    targetCoverDays?: number;
  }) {
    const qs = new URLSearchParams();
    if (params?.days) qs.set('days', String(params.days));
    if (params?.within) qs.set('within', String(params.within));
    if (params?.targetCoverDays) qs.set('targetCoverDays', String(params.targetCoverDays));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<ReorderSuggestionsResponse>(`/api/stock/reorder-suggestions${query}`);
  }

  // ── Reports ───────────────────────────────────────────────────────────

  async getDailyReport(date?: string) {
    const query = date ? `?date=${date}` : '';
    return this.request<SalesReport>(`/api/reports/daily${query}`);
  }

  /**
   * GET /api/reports/sales — server-aggregated summary (revenue, cost, profit,
   * expenses, transactions, top products, stock snapshot) over a date range.
   * This is the authoritative source for the Reports Summary tab.
   */
  async getSalesReport(startDate: string, endDate: string) {
    return this.request<SalesReport>(
      `/api/reports/sales?startDate=${startDate}&endDate=${endDate}`,
    );
  }

  /** GET /api/reports/weekly — server-aggregated week (current week if omitted). */
  async getWeeklyReport(weekStart?: string) {
    const query = weekStart ? `?weekStart=${weekStart}` : '';
    return this.request<WeeklyReport>(`/api/reports/weekly${query}`);
  }

  /**
   * GET /api/reports/products — per-product qty/revenue/cost/profit/margin over
   * a date range (defaults to the last 30 days server-side if omitted).
   */
  async getProductReport(range?: { startDate?: string; endDate?: string }) {
    const qs = new URLSearchParams();
    if (range?.startDate) qs.set('startDate', range.startDate);
    if (range?.endDate) qs.set('endDate', range.endDate);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<ProductReport>(`/api/reports/products${query}`);
  }

  /**
   * GET /api/reports/staff — per-cashier performance over a date range
   * (defaults to the current month server-side if omitted).
   */
  async getStaffReport(range?: { startDate?: string; endDate?: string }) {
    const qs = new URLSearchParams();
    if (range?.startDate) qs.set('startDate', range.startDate);
    if (range?.endDate) qs.set('endDate', range.endDate);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<StaffReport>(`/api/reports/staff${query}`);
  }

  // ── AI Assistant ──────────────────────────────────────────────────────

  async chat(message: string, context?: Record<string, unknown>) {
    return this.request<{
      response?: string;
      message?: string;
      suggestions?: string[];
      assistantName?: string;
      toolsUsed?: string[];
      reviewActions?: { label: string; to: string; state: unknown }[];
    }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({ message, context }),
    });
  }

  async getInsights() {
    return this.request<{
      insights: Array<{
        title: string;
        insight: string;
        action?: string;
        priority?: 'high' | 'medium' | 'low';
      }>;
      generated?: string;
      offline?: boolean;
    }>('/api/ai/insights');
  }

  // ── Staff/Users ───────────────────────────────────────────────────────

  async getStaff() {
    return this.request<(User & { lastLoginAt?: string })[]>('/api/users');
  }

  async getStaffDetail(userId: string, days: number = 30) {
    return this.request<StaffDetailData>(`/api/users/${userId}/detail?days=${days}`);
  }

  async createStaff(data: {
    name: string;
    phone: string;
    pin: string;
    role: string;
  }) {
    return this.request<User>('/api/users', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateStaff(
    id: string,
    data: Partial<{
      name: string;
      phone: string;
      pin: string;
      role: string;
      isActive: boolean;
    }>,
  ) {
    return this.request<User>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteStaff(id: string) {
    return this.request<User>(`/api/users/${id}`, {
      method: 'DELETE',
    });
  }

  // ── Audit Log (owner-only) ───────────────────────────────────────────
  //
  // GET /api/audit — gated by ownerAuth on the API (mirrors
  // api/src/routes/audit.routes.ts). Non-owners get a 403; callers should
  // branch on ApiResponse.status rather than assume a network error.

  async getAuditLogs(params?: {
    page?: number;
    limit?: number;
    userId?: string;
    action?: string;
    startDate?: string;
    endDate?: string;
  }) {
    const queryParams: Record<string, string> = {};
    if (params) {
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== '') queryParams[key] = String(value);
      }
    }
    const query = Object.keys(queryParams).length
      ? `?${new URLSearchParams(queryParams)}`
      : '';
    return this.request<{ logs: AuditLogEntry[]; pagination: AuditLogPagination }>(
      `/api/audit${query}`,
    );
  }

  // ── Health ────────────────────────────────────────────────────────────

  async health() {
    return this.request<unknown>('/health');
  }

  // ── Returns ───────────────────────────────────────────────────────────

  async getReturnEntitlement(saleId: string) {
    return this.request<Array<{ productId: string; productName: string; remainingQuantity: number; remainingCents: number }>>(`/api/returns/sale/${saleId}/remaining`);
  }

  async getReturns(params?: { status?: string }) {
    const query = params?.status ? `?status=${params.status}` : '';
    return this.request<Return[]>(`/api/returns${query}`);
  }

  async getReturn(id: string) {
    return this.request<Return>(`/api/returns/${id}`);
  }

  async createReturn(data: CreateReturnInput) {
    return this.request<Return>('/api/returns', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async processReturn(id: string, action: 'approve' | 'reject' | 'complete', settlement?: { method: 'CASH' | 'CARD' | 'MOMO' | 'EMALI'; confirmed: boolean; reference?: string }) {
    return this.request<Return>(`/api/returns/${id}/process`, {
      method: 'POST',
      body: JSON.stringify({ action, settlement }),
    });
  }

  async searchSaleByReceipt(receiptNumber: string) {
    return this.request<ReturnSale>(
      `/api/sales/search/receipt?receiptNumber=${encodeURIComponent(receiptNumber)}`,
    );
  }

  // ── Suppliers ─────────────────────────────────────────────────────────

  async getSuppliers(params?: { search?: string }) {
    const query = params?.search ? `?search=${params.search}` : '';
    return this.request<Supplier[]>(`/api/suppliers${query}`);
  }

  async getSupplier(id: string) {
    return this.request<Supplier>(`/api/suppliers/${id}`);
  }

  async createSupplier(data: Partial<Supplier>) {
    return this.request<Supplier>('/api/suppliers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateSupplier(id: string, data: Partial<Supplier>) {
    return this.request<Supplier>(`/api/suppliers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteSupplier(id: string) {
    return this.request<void>(`/api/suppliers/${id}`, {
      method: 'DELETE',
    });
  }

  /**
   * GET /api/suppliers/:id/ledger — the supplier's accounts-payable ledger
   * (BILL/PAYMENT/ADJUSTMENT entries), newest first.
   */
  async getSupplierLedger(id: string, params?: { page?: number; limit?: number }) {
    const qs = new URLSearchParams();
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<SupplierLedgerEntry[]>(`/api/suppliers/${id}/ledger${query}`);
  }

  async setSupplierProducts(supplierId: string, productIds: string[]) {
    return this.request<Supplier>(`/api/suppliers/${supplierId}/products`, {
      method: 'PUT',
      body: JSON.stringify({ productIds }),
    });
  }

  async getProductSuppliers(productId: string) {
    return this.request<{ supplierId: string; supplier?: Supplier }[]>(`/api/suppliers/product/${productId}`);
  }

  async setProductSuppliers(productId: string, supplierIds: string[]) {
    return this.request<Supplier>(`/api/suppliers/product/${productId}`, {
      method: 'PUT',
      body: JSON.stringify({ supplierIds }),
    });
  }

  // ── Purchase Orders ───────────────────────────────────────────────────

  async getPurchaseOrders(params?: { supplierId?: string; status?: string }) {
    const qs = new URLSearchParams();
    if (params?.supplierId) qs.set('supplierId', params.supplierId);
    if (params?.status) qs.set('status', params.status);
    const query = qs.toString() ? `?${qs.toString()}` : '';
    return this.request<PurchaseOrder[]>(`/api/purchase-orders${query}`);
  }

  async getPurchaseOrder(id: string) {
    return this.request<PurchaseOrder>(`/api/purchase-orders/${id}`);
  }

  async createPurchaseOrder(data: {
    supplierId: string;
    status?: 'DRAFT' | 'SENT';
    tax?: number;
    expectedDate?: string;
    notes?: string;
    items: { productId: string; qtyOrdered: number; unitCost: number }[];
  }) {
    return this.request<PurchaseOrder>('/api/purchase-orders', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /**
   * Receive a PO. Omit `items` to receive every line in full; pass line-level
   * quantities for a partial receipt. `updateCost` rewrites product costPrice
   * from the PO unit cost.
   */
  async receivePurchaseOrder(
    id: string,
    data?: { items?: { poItemId: string; quantity: number }[]; updateCost?: boolean; notes?: string },
  ) {
    return this.request<PurchaseOrder>(`/api/purchase-orders/${id}/receive`, {
      method: 'POST',
      body: JSON.stringify(data ?? {}),
    });
  }

  /**
   * Record a payment to the supplier against a PO's balance due. Partial
   * payments are allowed and may be repeated until the balance is settled.
   * Mirrors api/src/controllers/purchaseOrder.controller.ts recordPayment —
   * the server rejects (400) an amount exceeding the current balance due.
   */
  async recordSupplierPayment(id: string, data: { amount: number; note?: string }) {
    return this.request<PurchaseOrder>(`/api/purchase-orders/${id}/payments`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /**
   * GET /api/purchase-orders/:id/payments — the BILL entry booked on receive
   * plus every PAYMENT recorded against this PO, newest first.
   */
  async getPurchaseOrderPayments(id: string) {
    return this.request<SupplierLedgerEntry[]>(`/api/purchase-orders/${id}/payments`);
  }

  // ── Customers ─────────────────────────────────────────────────────────

  /** GET /api/customers — list/search. `search` matches name or phone. */
  async getCustomers(params?: { search?: string; hasBalance?: boolean }) {
    const query = new URLSearchParams();
    if (params?.search) query.set('search', params.search);
    if (params?.hasBalance) query.set('hasBalance', 'true');
    const qs = query.toString();
    return this.request<{ customers: Customer[]; totalOwed: number }>(
      `/api/customers${qs ? `?${qs}` : ''}`,
    );
  }

  /** GET /api/customers/:id — detail with recent credits + sales (purchase history). */
  async getCustomer(id: string) {
    return this.request<CustomerDetail>(`/api/customers/${id}`);
  }

  async createCustomer(data: {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    creditLimit?: number;
  }) {
    return this.request<Customer>('/api/customers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  /** PATCH /api/customers/:id — manager-only on the API. */
  async updateCustomer(
    id: string,
    data: Partial<{
      name: string;
      phone: string;
      email: string;
      address: string;
      creditLimit: number;
      isActive: boolean;
    }>,
  ) {
    return this.request<null>(`/api/customers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  /** POST /api/customers/:id/credit — record a ledger entry (payment, manual adjustment, etc.). */
  async addCustomerCredit(
    id: string,
    data: {
      type: 'PURCHASE' | 'PAYMENT' | 'ADJUSTMENT' | 'REFUND';
      amount: number;
      note?: string;
      saleId?: string;
    },
  ) {
    return this.request<{ credit: CustomerCredit; newBalance: number }>(
      `/api/customers/${id}/credit`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  }

  /**
   * POST /api/customers/:id/send-statement — WhatsApp (SMS fallback) the customer
   * their balance + recent ledger, or a short payment reminder. Manager-gated.
   */
  async sendCustomerStatement(id: string, data?: { reminder?: boolean }) {
    return this.request<{ channel: string; messageId: string; balance: number }>(
      `/api/customers/${id}/send-statement`,
      {
        method: 'POST',
        body: JSON.stringify(data ?? {}),
      },
    );
  }

  // ── Expenses ──────────────────────────────────────────────────────────

  /** GET /api/expenses — list (newest first), scoped to the caller's shop. */
  async listExpenses(params?: {
    page?: number;
    limit?: number;
    category?: ExpenseCategory | string;
    startDate?: string;
    endDate?: string;
  }): Promise<ApiResponse<ExpenseListResult>> {
    const query = new URLSearchParams();
    if (params?.page) query.set('page', String(params.page));
    if (params?.limit) query.set('limit', String(params.limit));
    if (params?.category) query.set('category', String(params.category).toUpperCase());
    if (params?.startDate) query.set('startDate', params.startDate);
    if (params?.endDate) query.set('endDate', params.endDate);
    const qs = query.toString();

    const res = await this.request<{
      expenses: ApiExpense[];
      totals: Record<string, number>;
      pagination: ExpenseListResult['pagination'];
    }>(`/api/expenses${qs ? `?${qs}` : ''}`);

    if (res.error || !res.data) return { error: res.error ?? 'Failed to load expenses', details: res.details };
    return {
      data: {
        expenses: (res.data.expenses || []).map(mapApiExpense),
        totals: res.data.totals || {},
        pagination: res.data.pagination,
      },
    };
  }

  /** GET /api/expenses/summary — this/last month totals + per-category breakdown. */
  async getExpenseSummary() {
    return this.request<ExpenseSummary>('/api/expenses/summary');
  }

  /** POST /api/expenses — manager-only on the API (managerAuth). */
  async createExpense(data: {
    category: ExpenseCategory | string;
    amount: number;
    description?: string;
    date?: string;
    receiptUrl?: string;
  }): Promise<ApiResponse<Expense>> {
    const res = await this.request<ApiExpense>('/api/expenses', {
      method: 'POST',
      body: JSON.stringify({ ...data, category: String(data.category).toUpperCase() }),
    });
    if (res.error || !res.data) return { error: res.error ?? 'Failed to record expense', details: res.details };
    return { data: mapApiExpense(res.data), message: res.message };
  }

  /**
   * PUT /api/expenses/:id — manager-only on the API (managerAuth).
   * Partial update. Pass `receiptUrl: ''` to detach an existing receipt —
   * the API maps that to NULL (the create schema rejects '', so createExpense
   * callers must omit the field instead).
   */
  async updateExpense(
    id: string,
    data: {
      category?: ExpenseCategory | string;
      amount?: number;
      description?: string;
      date?: string;
      receiptUrl?: string;
    },
  ): Promise<ApiResponse<Expense>> {
    const res = await this.request<ApiExpense>(`/api/expenses/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        ...data,
        ...(data.category ? { category: String(data.category).toUpperCase() } : {}),
      }),
    });
    if (res.error || !res.data) return { error: res.error ?? 'Failed to update expense', details: res.details };
    return { data: mapApiExpense(res.data), message: res.message };
  }

  /** DELETE /api/expenses/:id — manager-only on the API (managerAuth). */
  async deleteExpense(id: string) {
    return this.request<null>(`/api/expenses/${id}`, { method: 'DELETE' });
  }

  // ── Billing / credits ─────────────────────────────────────────────────

  /** GET /api/billing/credit-packs — public catalog for the top-up UI. */
  async getCreditPacks() {
    return this.request<{ packs: CreditPack[] }>('/api/billing/credit-packs');
  }

  /** GET /api/billing/plans — public. The three plans and what each includes. */
  async getPlans() {
    return this.request<{ plans: Plan[] }>('/api/billing/plans');
  }

  /**
   * GET /api/billing/subscription — the shop's plan, the cycle it is in, and
   * how much of each monthly allowance it has spent. `subscription` is null
   * for a shop that has never subscribed; `usage` always reflects what the
   * shop is ENTITLED to right now, which is Till unless a cycle is paid.
   */
  async getSubscription() {
    return this.request<SubscriptionResponse>('/api/billing/subscription');
  }

  /**
   * POST /api/billing/subscribe — raises the first cycle's invoice and returns
   * its pay link. The plan does NOT start until that invoice is paid, so the
   * caller should send the owner to `pay_url`.
   */
  async subscribe(planCode: Exclude<PlanCode, 'TILL'>) {
    return this.request<{
      pay_url: string;
      plan_code: PlanCode;
      status: SubscriptionStatus;
      invoice_number: string | null;
    }>('/api/billing/subscribe', {
      method: 'POST',
      body: JSON.stringify({ plan_code: planCode }),
    });
  }

  /** POST /api/billing/subscription/cancel — runs to the end of the paid period. */
  async cancelSubscription() {
    return this.request<{ plan_code: PlanCode; ends_at: string }>(
      '/api/billing/subscription/cancel',
      { method: 'POST' },
    );
  }

  /** GET /api/billing/balance — the shop's current credit balance (YeboPay wallet). */
  async getBalance() {
    return this.request<CreditBalance>('/api/billing/balance');
  }

  /**
   * POST /api/billing/checkout — start a credit top-up. Pass either `packId`
   * OR `amount` (custom SZL, >=10). Returns a YeboPay-hosted checkout URL to
   * redirect to. The `idempotency-key` guards against double-charging on a
   * double-tap/retry.
   */
  async createTopUpCheckout(
    body: { packId?: string; amount?: number; successUrl?: string; cancelUrl?: string },
    idempotencyKey: string,
  ) {
    return this.request<TopUpCheckout>('/api/billing/checkout', {
      method: 'POST',
      headers: { 'idempotency-key': idempotencyKey },
      body: JSON.stringify(body),
    });
  }

  /**
   * POST /api/billing/checkout/confirm — called from the success page with the
   * checkoutId. Returns the latest balance so the UI can render
   * "+N credits, new balance X".
   */
  async confirmTopUp(checkoutId: string) {
    return this.request<TopUpConfirmResult>('/api/billing/checkout/confirm', {
      method: 'POST',
      body: JSON.stringify({ checkoutId }),
    });
  }

  // ── Email receipt ─────────────────────────────────────────────────────

  async sendReceiptEmail(data: {
    saleId: string;
    email: string;
    shopName: string;
    receiptNumber: string;
    items: Pick<SaleItem, 'productName' | 'quantity' | 'totalPrice'>[];
    subtotal: number;
    discount: number;
    total: number;
    date: string;
  }) {
    return this.request<{ success: boolean }>('/api/sales/email-receipt', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  // ── SMS receipt ───────────────────────────────────────────────────────

  /**
   * Text a concise receipt to the customer via the YeboLink SMS gateway. The
   * server loads the line items + totals from the persisted sale, so the client
   * only needs the sale id and the recipient phone.
   */
  async sendReceiptSMS(data: { saleId: string; phone: string }) {
    return this.request<{ success: boolean; messageId: string; status: string }>(
      '/api/sales/sms-receipt',
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  }

  // ── Cash drawer / shifts ──────────────────────────────────────────────

  /** GET /api/cash-sessions/current — the open till (or null) + live cash tally. */
  async getCashSessionHistory(filters: { page: number; status?: string; from?: string; to?: string }) {
    const query = new URLSearchParams({ page: String(filters.page), limit: '20' });
    for (const key of ['status', 'from', 'to'] as const) if (filters[key]) query.set(key, filters[key]);
    return this.request<{ sessions: CashSession[]; pagination: { page: number; totalPages: number; hasNext: boolean; hasPrev: boolean } }>(`/api/cash-sessions?${query}`);
  }

  async getCurrentCashSession() {
    return this.request<CashSession | null>('/api/cash-sessions/current');
  }

  /** POST /api/cash-sessions/open — open a till with a starting float. 409 if one is open. */
  async openCashSession(openingFloat: number) {
    return this.request<CashSession>('/api/cash-sessions/open', {
      method: 'POST',
      body: JSON.stringify({ openingFloat }),
    });
  }

  /** POST /api/cash-sessions/:id/close — cash up: counted cash + optional notes. */
  async closeCashSession(id: string, countedCash: number, notes?: string) {
    return this.request<CashSession>(`/api/cash-sessions/${id}/close`, {
      method: 'POST',
      body: JSON.stringify({ countedCash, notes }),
    });
  }

  /** GET /api/cash-sessions/:id/zreport — end-of-shift Z-report. */
  async getCashSessionZReport(id: string) {
    return this.request<CashSessionZReport>(`/api/cash-sessions/${id}/zreport`);
  }
}

export const api = new ApiClient();
export default api;
