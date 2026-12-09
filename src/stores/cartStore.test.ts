import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('@/api/client',()=>({default:{createSale:vi.fn(),request:vi.fn()},NETWORK_ERROR:'Network error. Please try again.'}));
vi.mock('@/stores/authStore',()=>({useAuthStore:{getState:()=>({shop:null})}}));
import api from '@/api/client';
import {db} from '@/lib/db';
import {setSyncContext} from '@/lib/outboxContext';
import {saveSnapshot,readProducts} from '@/offline/products';
import {useCartStore} from './cartStore';
import {useSyncStore,waitForSyncDrain} from './syncStore';
import type {Product} from '@/types';
const context={shopId:'shop-1',principalId:'user-1',mode:'staff' as const};
const product=(overrides:Partial<Product>={}):Product=>({id:'bread',shopId:'shop-1',name:'Bread',costPrice:10,sellPrice:15,quantity:100,reorderAt:5,unit:'each',isActive:true,createdAt:new Date(),updatedAt:new Date(),...overrides});
function online(value:boolean){Object.defineProperty(navigator,'onLine',{value,configurable:true});}
async function stock(...products:Product[]){await saveSnapshot(products,context);for(const p of products)useCartStore.getState().addItem(p);}
beforeEach(async()=>{await waitForSyncDrain();vi.clearAllMocks();online(false);localStorage.clear();setSyncContext(context,'verified-token');await db.syncQueue.clear();await db.deviceProducts.clear();await db.deviceReceipts.clear();useCartStore.getState().clear();vi.mocked(api.request).mockResolvedValue({data:[]});});
const checkout=()=>useCartStore.getState().checkout('user-1','shop-1');
async function payload(){const receipt=await checkout();return {receipt,data:(await db.syncQueue.toArray())[0]?.data as any};}
describe('durable checkout and pricing',()=>{
 it('saves the sale before returning a pending receipt and projects stock immediately',async()=>{await stock(product());const {receipt,data}=await payload();expect(receipt?.pendingSync).toBe(true);expect(data.localId).toBe(receipt?.localId);expect(data.offlineAt).toBeTruthy();expect(data.amountPaid).toBe(15);expect((await readProducts(context))[0].quantity).toBe(99);expect(useCartStore.getState().items).toEqual([]);expect(api.createSale).not.toHaveBeenCalled();});
 it('sums quantities and negotiated prices',async()=>{const p=product();await stock(p,product({id:'milk',sellPrice:12}));useCartStore.getState().updateQuantity(p.id,2);useCartStore.getState().setItemCustomPrice(p.id,14,'Negotiated');const {data}=await payload();expect(data.subtotal).toBe(40);expect(data.items[0]).toMatchObject({quantity:2,unitPrice:14,originalPrice:15,itemNote:'Negotiated'});});
 it('converts pack quantities to units and retains the pack receipt label',async()=>{const p=product({packSize:6,packPrice:72});await saveSnapshot([p],context);useCartStore.getState().addItem(p,true,2);const {data,receipt}=await payload();expect(data.items[0]).toMatchObject({quantity:12,unitPrice:12,isPack:true,packQty:2});expect(receipt?.items[0].productName).toContain('6-Pack');expect((await readProducts(context))[0].quantity).toBe(88);});
 it('checks the combined unit and pack quantity against saved stock',async()=>{const p=product({quantity:6,packSize:6,packPrice:72});await stock(p);useCartStore.getState().addItem(p,true,1);expect(await checkout()).toBeNull();expect(useCartStore.getState().error).toMatch(/stock/);expect(await db.syncQueue.count()).toBe(0);expect(useCartStore.getState().items).toHaveLength(2);});
 it('applies fixed and percentage discounts to the durable payload',async()=>{await stock(product());useCartStore.getState().setDiscountPercent(10,'Loyalty');expect((await payload()).data.amountPaid).toBe(13.5);});
 it('waits for a real server acknowledgement online and caches its stock',async()=>{const p=product();await stock(p);online(true);vi.mocked(api.createSale).mockResolvedValue({data:{id:'server-sale',tax:0,totalAmount:15,stockUpdates:[{...p,quantity:99}]}} as any);const receipt=await checkout();expect(receipt?.id).toBe('server-sale');expect(receipt?.pendingSync).toBe(false);expect(await db.syncQueue.count()).toBe(0);expect(await db.deviceReceipts.count()).toBe(1);});
 it('retains exactly one stable operation when the online response is lost',async()=>{await stock(product());online(true);vi.mocked(api.createSale).mockResolvedValue({error:'Network error. Please try again.'});const receipt=await checkout();expect(receipt?.pendingSync).toBe(true);await useSyncStore.getState().replay();expect(await db.syncQueue.count()).toBe(1);expect(vi.mocked(api.createSale).mock.calls.every(call=>call[0].localId===receipt?.localId)).toBe(true);});
 it('keeps a rejected saved sale visible for recovery instead of losing it',async()=>{await stock(product());online(true);vi.mocked(api.createSale).mockResolvedValue({error:'Product was archived',status:409});const receipt=await checkout();expect(receipt?.pendingSync).toBe(true);expect(useSyncStore.getState().lastError).toBe('Product was archived');expect(await db.syncQueue.count()).toBe(1);});
 it('does not show a receipt if IndexedDB cannot save the sale',async()=>{await stock(product());vi.spyOn(db.syncQueue,'add').mockRejectedValueOnce(new Error('Storage is full'));expect(await checkout()).toBeNull();expect(useCartStore.getState().items).toHaveLength(1);expect(useCartStore.getState().error).toBe('Storage is full');});
 it('rejects a foreign shop before writing',async()=>{useCartStore.getState().addItem(product({shopId:'other'}));expect(await checkout()).toBeNull();expect(await db.syncQueue.count()).toBe(0);});
});
describe('credit checkout',()=>{
 const customer={id:'customer',shopId:'shop-1',name:'QA',phone:null,email:null,address:null,creditLimit:100,balance:50,isActive:true,createdAt:'',updatedAt:''};
 it('requires a customer before accepting credit',async()=>{await stock(product());useCartStore.getState().setPaymentMethod('credit');expect(await checkout()).toBeNull();expect(useCartStore.getState().error).toMatch(/customer/);});
 it('books zero paid and projects the customer balance',async()=>{await stock(product());useCartStore.getState().setPaymentMethod('credit');useCartStore.getState().setCustomer(customer);const {data,receipt}=await payload();expect(data.customerId).toBe('customer');expect(data.amountPaid).toBe(0);expect(receipt?.customerBalance).toBe(65);});
 it('blocks over-limit credit before durable acceptance',async()=>{await stock(product());useCartStore.getState().setPaymentMethod('credit');useCartStore.getState().setCustomer({...customer,creditLimit:60});expect(await checkout()).toBeNull();expect(useCartStore.getState().error).toMatch(/Credit limit/);expect(await db.syncQueue.count()).toBe(0);});
});

it('includes earlier offline credit sales when checking the next customer limit',async()=>{
 const p=product();await stock(p);const customer={id:'credit-repeat',shopId:'shop-1',name:'QA',phone:null,email:null,address:null,creditLimit:75,balance:50,isActive:true,createdAt:'',updatedAt:''};
 useCartStore.getState().setCustomer(customer);useCartStore.getState().setPaymentMethod('credit');expect((await checkout())?.customerBalance).toBe(65);
 useCartStore.getState().addItem(p);useCartStore.getState().setCustomer(customer);useCartStore.getState().setPaymentMethod('credit');expect(await checkout()).toBeNull();expect(useCartStore.getState().error).toMatch(/Credit limit/);expect(await db.syncQueue.count()).toBe(1);
});

it('still returns the saved receipt if reading sync status fails after durable acceptance',async()=>{await stock(product());vi.spyOn(db.deviceReceipts,'get').mockRejectedValueOnce(new Error('Device read interrupted'));const result=await checkout();expect(result?.pendingSync).toBe(true);expect(await db.syncQueue.count()).toBe(1);expect(useCartStore.getState().items).toHaveLength(0);expect(useSyncStore.getState().lastError).toMatch(/Sale saved/);});

it('does not accept an unpriced synced product offline',async()=>{await stock(product({sellPrice:0,attributes:{catalogueGtin:'00036000291452'}}));expect(await checkout()).toBeNull();expect(useCartStore.getState().error).toMatch(/selling price/);expect(await db.syncQueue.count()).toBe(0);});
