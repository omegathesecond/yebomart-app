import {normalizeGtin} from '@/lib/barcode';
import { create } from 'zustand';
import type { 
  Product, 
  Sale, 
  StockLog, 
  LowStockAlert, 
  AIInsight, 
  DashboardMetrics,
  User,
  Expense
} from '@/types';
import api from '@/api/client';
import {call,type Workspace} from '@/restaurant/api';
import {getSyncContext,usingOfflineLease} from '@/lib/outboxContext';
import {db} from '@/lib/db';
import {readProducts,enqueue,enqueueOperations,type DeviceOperation,pendingFor,scopeFor,onDeviceChange} from '@/offline/products';
import {refreshProducts} from '@/offline/refresh';
import {useSyncStore} from './syncStore';
import {useDeviceStore} from '@/offline/state';

async function localInventory(){
 const context=getSyncContext();if(!context)return;
 const products=await readProducts(context);if(getSyncContext()!==context)return;
 const alerts:LowStockAlert[]=products.filter(p=>p.trackStock!==false&&p.quantity<=p.reorderAt).map(p=>({id:'alert-'+p.id,productId:p.id,productName:p.name,currentQty:p.quantity,reorderAt:p.reorderAt,severity:p.quantity<=0?'out':p.quantity<=p.reorderAt*.5?'critical':'low',createdAt:new Date()}));
 useInventoryStore.setState({products,alerts});
}
function currentContext(){const c=getSyncContext();if(!c)throw new Error('Sign in to this shop first.');return c;}
async function publishQueuedChanges(){await localInventory();await useSyncStore.getState().refreshPending();void useSyncStore.getState().replay();}
async function queueChange(table:string,data:unknown,action:'create'|'update'='create',id=crypto.randomUUID()){
 const context=currentContext();await enqueue(table,action,data,context,id);await publishQueuedChanges();
}

export interface ProductListChanges {sellPrice?:number;costPrice?:number;quantity?:number;expectedQuantity?:number}
function productEdit(product:Product,updates:Partial<Omit<Product,'quantity'>>):DeviceOperation|null{
 const {shopId:_shop,createdAt:_created,updatedAt:_updated,id:_id,...fields}=updates;
 for(const key of Object.keys(fields)){const value=(fields as any)[key],previous=(product as any)[key];if(value===undefined||JSON.stringify(value??null)===JSON.stringify(previous??null))delete (fields as any)[key];}
 if(!Object.keys(fields).length)return null;
 const operationId=crypto.randomUUID();
 return {table:'products',action:'update',id:operationId,data:{id:product.id,operationId,expectedValues:Object.fromEntries(Object.keys(fields).map(key=>[key,(product as any)[key]??null])),updates:fields}};
}

interface InventoryState {
  products: Product[];
  sales: Sale[];
  stockLogs: StockLog[];
  alerts: LowStockAlert[];
  insights: AIInsight[];
  insightsLoading: boolean;
  insightsError: string | null;
  staff: User[];
  expenses: Expense[];
  isLoading: boolean;
  lastSync: Date | null;
  isOnline: boolean;
  error: string | null;
  
  // Actions
  loadAll: (shopId: string) => Promise<void>;
  setOnlineStatus: (online: boolean) => void;
  clearError: () => void;
  clearAll: () => void;
  
  // Products
  addProduct: (product: Omit<Product, 'id' | 'createdAt' | 'updatedAt'>) => Promise<string>;
  updateProduct: (id: string, updates: Partial<Omit<Product, 'quantity'>>) => Promise<void>;
  saveProductListRow: (id:string,changes:ProductListChanges)=>Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  searchProducts: (query: string) => Product[];
  getProductByBarcode: (barcode: string) => Product | undefined;
  
  // Stock
  adjustStock: (productId: string, quantity: number, type: StockLog['type'], note?: string, userId?: string) => Promise<void>;
  receiveStock: (productId: string, quantity: number, note?: string, costPrice?: number) => Promise<void>;
  
  // Alerts
  acknowledgeAlert: (alertId: string) => Promise<void>;
  dismissAllAlerts: () => Promise<void>;
  
  // Insights
  loadInsights: () => Promise<void>;
  markInsightRead: (insightId: string) => Promise<void>;
  
  // Staff
  addStaff: (staff: Omit<User, 'id' | 'createdAt'>) => Promise<string>;
  updateStaff: (id: string, updates: Partial<User>) => Promise<void>;
  deleteStaff: (id: string) => Promise<void>;
  
  // Expenses
  loadExpenses: () => Promise<void>;
  addExpense: (expense: Omit<Expense, 'id' | 'createdAt'>) => Promise<string>;
  updateExpense: (id: string, updates: Partial<Omit<Expense, 'id' | 'createdAt' | 'shopId'>>) => Promise<void>;
  deleteExpense: (id: string) => Promise<void>;
  
  // Dashboard
  getDashboardMetrics: (shopId: string) => Promise<DashboardMetrics>;
  
  // Sales
  createSale: (items: Parameters<typeof api.createSale>[0]['items'], paymentMethod: string, amountPaid: number) => Promise<Sale | null>;
  getSalesByDateRange: (shopId: string, startDate: Date, endDate: Date) => Promise<Sale[]>;
}

export const useInventoryStore = create<InventoryState>((set, get) => ({
  products: [],
  sales: [],
  stockLogs: [],
  alerts: [],
  insights: [],
  insightsLoading: false,
  insightsError: null,
  staff: [],
  expenses: [],
  isLoading: false,
  lastSync: null,
  isOnline: navigator.onLine,
  error: null,

  loadAll: async (shopId: string) => {
    const context=currentContext();if(context.shopId!==shopId)throw new Error('Select the signed-in shop.');
    set({isLoading:true,error:null});
    try{
      const snapshot=await db.deviceMeta.get('snapshot:'+scopeFor(context));
      await localInventory();
      const hasLocal=!!snapshot || (await pendingFor(context)).length>0;
      if(!hasLocal){
        if(!navigator.onLine||usingOfflineLease())throw new Error('This shop has no saved catalogue yet. Connect once to download its products.');
        await refreshProducts(context);await localInventory();
      }else if(navigator.onLine&&!usingOfflineLease()){
        void useSyncStore.getState().replay();
      }
      if(getSyncContext()!==context)return;
      useDeviceStore.setState({ready:true,lastSyncedAt:snapshot?.value as number || useDeviceStore.getState().lastSyncedAt});
      set({isLoading:false,lastSync:snapshot?new Date(snapshot.value as number):null});
      if(!navigator.onLine||usingOfflineLease())return;
      void (async()=>{
      const workspace=await call<Workspace>('/workspace');
      const can=(href:string)=>workspace.navigation.some(n=>n.href===href);
      const results=await Promise.allSettled([
        can('/sales')?api.getSales():Promise.resolve(null),
        can('/staff')?api.getStaff():Promise.resolve(null),
        can('/expenses')?api.listExpenses({limit:100}):Promise.resolve(null),
      ]);
      if(getSyncContext()!==context)return;
      const failures:string[]=[];
      results.forEach((result,index)=>{
        if(result.status==='rejected'){failures.push('Some business data could not refresh.');return;}
        const response=result.value;if(!response)return;
        if(response.error||!response.data){failures.push(response.error||'Business data could not refresh.');return;}
        if(index===0)set({sales:(response.data as Sale[]).map(s=>({...s,createdAt:new Date(s.createdAt),paymentMethod:s.paymentMethod.toLowerCase() as Sale['paymentMethod']})).slice(0,50)});
        if(index===1)set({staff:(response.data as User[]).map(u=>({...u,role:u.role.toLowerCase() as User['role'],createdAt:new Date(u.createdAt)}))});
        if(index===2)set({expenses:(response.data as {expenses:Expense[]}).expenses});
      });
      if(failures.length)useDeviceStore.setState({connectionError:failures.join(' ')});
      })().catch(error=>useDeviceStore.setState({connectionError:error instanceof Error?error.message:'Business data could not refresh.'}));
    }catch(error){
      const message=error instanceof Error?error.message:'The saved catalogue could not open.';
      set({isLoading:false,error:message});throw error;
    }
  },

  setOnlineStatus: (online: boolean) => set({ isOnline: online }),
  clearError: () => set({ error: null }),
  
  // Clear all data (call on logout)
  clearAll: () => set({
    products: [],
    sales: [],
    stockLogs: [],
    alerts: [],
    insights: [],
    insightsLoading: false,
    insightsError: null,
    staff: [],
    expenses: [],
    isLoading: false,
    lastSync: null,
    error: null
  }),

  addProduct: async (productData) => {
    currentContext();const localId=crypto.randomUUID();
    if(productData.barcode && get().products.some(p=>p.barcode===productData.barcode))throw new Error('This barcode is already in your products.');
    const {shopId:_shop,isActive:_active,...fields}=productData;
    await queueChange('products',{...fields,localId},'create',localId);
    return localId;
  },
  updateProduct: async (id, updates) => {
    const context=currentContext(),product=get().products.find(p=>p.id===id);if(!product)throw new Error('Product not found on this device.');
    const operation=productEdit(product,updates);if(!operation)return;
    await enqueueOperations([operation],context);await publishQueuedChanges();
  },
  saveProductListRow: async(id,changes)=>{
    const context=currentContext(),product=get().products.find(p=>p.id===id);if(!product)throw new Error('Product not found on this device.');
    const {quantity,expectedQuantity,...prices}=changes;
    if(Object.values(prices).some(value=>value!==undefined&&(!Number.isFinite(value)||value<0)))throw new Error('Enter valid prices at zero or above.');
    if(quantity!==undefined){
      if(!Number.isInteger(quantity)||quantity<0||quantity>2147483647)throw new Error('Stock must be a whole number at zero or above.');
      if(product.quantity!==expectedQuantity)throw new Error('Stock changed while you were editing. Check the latest stock count and try again.');
    }
    const operations:DeviceOperation[]=[];
    const edit=productEdit(product,prices);if(edit)operations.push(edit);
    if(quantity!==undefined&&quantity!==product.quantity){const localId=crypto.randomUUID();operations.push({table:'stock',action:'create',id:localId,data:{kind:'adjust',productId:id,quantity:quantity-product.quantity,type:'ADJUSTMENT',note:`Stock count entered in product list (${product.quantity} → ${quantity})`,localId}});}
    if(!operations.length)return;
    await enqueueOperations(operations,context);await publishQueuedChanges();
  },
  deleteProduct: async (id) => {await get().updateProduct(id,{isActive:false});},

  searchProducts: (query: string) => {
    if (!query.trim()) return get().products;
    const lowerQuery = query.toLowerCase();
    return get().products.filter(p => 
      p.name.toLowerCase().includes(lowerQuery) ||
      p.category?.toLowerCase().includes(lowerQuery) ||
      p.barcode?.includes(query)
    );
  },

  getProductByBarcode: (barcode: string) => {
    const gtin=normalizeGtin(barcode);return get().products.find(p=>p.barcode===barcode||!!gtin&&!!p.barcode&&normalizeGtin(p.barcode)===gtin);
  },

  adjustStock: async (productId,quantity,type,note) => {
    const product=get().products.find(p=>p.id===productId);if(!product)throw new Error('Product not found.');
    if(!Number.isInteger(quantity)||!quantity||product.quantity+quantity<0)throw new Error('Enter a valid stock change that keeps the quantity at zero or above.');
    const localId=crypto.randomUUID();await queueChange('stock',{kind:'adjust',productId,quantity,type,note,localId},'create',localId);
  },
  receiveStock: async (productId,quantity,note,costPrice) => {
    if(!Number.isInteger(quantity)||quantity<=0)throw new Error('Enter a positive whole number of items.');
    const localId=crypto.randomUUID();await queueChange('stock',{kind:'receive',items:[{productId,quantity,costPrice,note}],localId},'create',localId);
  },

  // Alerts - Local only (calculated from products)
  acknowledgeAlert: async (alertId) => {
    set((state) => ({
      alerts: state.alerts.filter((a) => a.id !== alertId)
    }));
  },

  dismissAllAlerts: async () => {
    set({ alerts: [] });
  },

  // Insights - Fetched from the AI insights endpoint (GET /api/ai/insights)
  loadInsights: async () => {
    set({ insightsLoading: true, insightsError: null });
    const { data, error } = await api.getInsights();
    if (error || !data) {
      set({
        insightsLoading: false,
        insightsError: error || 'Failed to load insights',
      });
      return;
    }

    // The endpoint returns rich insight objects ({ title, insight, action,
    // priority }); map them onto the store's AIInsight shape so the dashboard
    // and markInsightRead keep working off a single type.
    const insights: AIInsight[] = (data.insights || []).map((item, index) => ({
      id: `insight-${index}`,
      type: item.priority === 'high' ? 'warning' : 'opportunity',
      title: item.title,
      description: item.insight,
      data: { action: item.action, priority: item.priority },
      isRead: false,
      createdAt: new Date(),
    }));

    set({ insights, insightsLoading: false, insightsError: null });
  },

  markInsightRead: async (insightId) => {
    set((state) => ({
      insights: state.insights.filter((i) => i.id !== insightId)
    }));
  },

  // Staff - Would need API endpoints
  addStaff: async (staffData) => {
    try {
      const response = await api.createStaff({
        name: staffData.name,
        phone: staffData.phone,
        pin: staffData.pin,
        role: staffData.role.toUpperCase()
      });
      
      if (response.error || !response.data) {
        set({ error: response.error || 'Failed to add staff' });
        const err = new Error(response.error || 'Failed to add staff');
        Object.assign(err, { details: response.details });
        throw err;
      }
      
      const data = response.data;
      
      const staff: User = {
        id: data.id,
        shopId: staffData.shopId,
        name: data.name,
        phone: data.phone,
        pin: data.pin || '',
        role: data.role?.toLowerCase() as User['role'] || 'cashier',
        isActive: data.isActive ?? true,
        createdAt: new Date(data.createdAt)
      };
      set((state) => ({ staff: [...state.staff, staff] }));
      return data.id;
    } catch (e: unknown) {
      console.error('Failed to add staff:', e);
      throw e;
    }
  },

  updateStaff: async (id, updates) => {
    try {
      const response = await api.updateStaff(id, {
        ...updates,
        role: updates.role?.toUpperCase()
      });
      
      if (response.error) {
        set({ error: response.error || 'Failed to update staff' });
        const err = new Error(response.error);
        Object.assign(err, { details: response.details });
        throw err;
      }
      
      set((state) => ({
        staff: state.staff.map((s) =>
          s.id === id ? { ...s, ...updates } : s
        )
      }));
    } catch (e: unknown) {
      console.error('Failed to update staff:', e);
      throw e;
    }
  },

  deleteStaff: async (id) => {
    try {
      const { error } = await api.deleteStaff(id);
      
      if (error) {
        set({ error: error || 'Failed to delete staff' });
        throw new Error(error);
      }
      
      set((state) => ({
        staff: state.staff.filter((s) => s.id !== id)
      }));
    } catch (e: unknown) {
      console.error('Failed to delete staff:', e);
      throw e;
    }
  },

  // Expenses - Direct API calls (GET /api/expenses, POST/DELETE managerAuth)
  loadExpenses: async () => {
    const { data, error } = await api.listExpenses({ limit: 100 });
    if (error || !data) {
      set({ error: error || 'Failed to load expenses' });
      return;
    }
    set({ expenses: data.expenses });
  },

  addExpense: async (expenseData) => {
    const { data, error } = await api.createExpense({
      category: expenseData.category,
      amount: expenseData.amount,
      description: expenseData.description,
      date: expenseData.date ? new Date(expenseData.date).toISOString() : undefined,
      // The API's create schema rejects an empty-string uri, so only send a
      // receipt when one was actually uploaded.
      ...(expenseData.receiptUrl ? { receiptUrl: expenseData.receiptUrl } : {}),
    });
    if (error || !data) {
      set({ error: error || 'Failed to record expense' });
      throw new Error(error || 'Failed to record expense');
    }
    // Refresh from the API so totals/order stay authoritative
    await get().loadExpenses();
    return data.id;
  },

  updateExpense: async (id, updates) => {
    const { error } = await api.updateExpense(id, {
      category: updates.category,
      amount: updates.amount,
      description: updates.description,
      date: updates.date ? new Date(updates.date).toISOString() : undefined,
      // '' is meaningful here: it detaches an existing receipt. Only omit
      // the key when the caller didn't mention receiptUrl at all.
      ...(updates.receiptUrl === undefined ? {} : { receiptUrl: updates.receiptUrl }),
    });
    if (error) {
      set({ error });
      throw new Error(error);
    }
    await get().loadExpenses();
  },

  deleteExpense: async (id) => {
    const { error } = await api.deleteExpense(id);
    if (error) {
      set({ error: error || 'Failed to delete expense' });
      throw new Error(error || 'Failed to delete expense');
    }
    await get().loadExpenses();
  },

  // Dashboard metrics from API
  getDashboardMetrics: async () => {
    try {
      const { data } = await api.getDailyReport();
      // The daily-report API nests figures under `summary` and already
      // returns netProfit = grossProfit - totalExpenses.
      const summary = data?.summary;
      if (summary) {
        return {
          todaySales: summary.totalSales || 0,
          todayTransactions: summary.totalTransactions || 0,
          todayProfit: summary.netProfit || 0,
          weekSales: 0,
          monthSales: 0,
          topProducts: data.topProducts || [],
          lowStockCount: get().alerts.filter(a => a.severity === 'low').length,
          criticalStockCount: get().alerts.filter(a => a.severity === 'critical' || a.severity === 'out').length,
          recentSales: get().sales.slice(0, 10)
        };
      }
    } catch (e: unknown) {
      console.error('Failed to get dashboard metrics:', e);
    }

    // Fallback: calculate from local state
    const products = get().products;
    const sales = get().sales;
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    const todaySales = sales.filter(s => new Date(s.createdAt) >= todayStart);
    const todayTotal = todaySales.reduce((sum, s) => sum + s.totalAmount, 0);

    let todayProfit = 0;
    for (const sale of todaySales) {
      for (const item of sale.items) {
        const product = products.find(p => p.id === item.productId);
        if (product) {
          todayProfit += (item.unitPrice - product.costPrice) * item.quantity;
        }
      }
    }

    // Net of today's expenses, mirroring the API's netProfit
    const todayExpenses = get().expenses
      .filter(e => new Date(e.date) >= todayStart)
      .reduce((sum, e) => sum + e.amount, 0);
    todayProfit -= todayExpenses;

    const productSales: Record<string, { name: string; quantity: number; revenue: number }> = {};
    for (const sale of todaySales) {
      for (const item of sale.items) {
        if (!productSales[item.productId]) {
          productSales[item.productId] = { name: item.productName, quantity: 0, revenue: 0 };
        }
        productSales[item.productId].quantity += item.quantity;
        productSales[item.productId].revenue += item.totalPrice;
      }
    }
    
    const topProducts = Object.values(productSales)
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    return {
      todaySales: todayTotal,
      todayTransactions: todaySales.length,
      todayProfit,
      weekSales: 0,
      monthSales: 0,
      topProducts,
      lowStockCount: get().alerts.filter(a => a.severity === 'low').length,
      criticalStockCount: get().alerts.filter(a => a.severity === 'critical' || a.severity === 'out').length,
      recentSales: todaySales.slice(0, 10)
    };
  },

  // Create sale via API
  createSale: async (items, paymentMethod, amountPaid) => {
    set({ isLoading: true, error: null });
    try {
      const { data, error } = await api.createSale({ items, paymentMethod, amountPaid });
      if (error || !data) {
        set({ error: error || 'Failed to create sale', isLoading: false });
        return null;
      }
      
      // Update local state
      set((state) => ({
        sales: [data, ...state.sales].slice(0, 50),
        // Update product quantities
        products: state.products.map(p => {
          const soldItem = items.find((i) => i.productId === p.id);
          if (soldItem) {
            return { ...p, quantity: Math.max(0, p.quantity - soldItem.quantity) };
          }
          return p;
        }),
        isLoading: false
      }));
      
      return data;
    } catch {
      set({ isLoading: false, error: 'Failed to process sale' });
      return null;
    }
  },

  getSalesByDateRange: async (_shopId: string, startDate: Date, endDate: Date) => {
    try {
      const { data } = await api.getSales({
        startDate: startDate.toISOString().split('T')[0],
        endDate: endDate.toISOString().split('T')[0]
      });
      return (data || []).map((s) => ({
        ...s,
        createdAt: new Date(s.createdAt)
      }));
    } catch {
      return [];
    }
  }
}));

onDeviceChange(()=>{void localInventory().catch(error=>useInventoryStore.setState({error:error instanceof Error?error.message:"Device data could not load."}));});
