import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('@/api/client',()=>({default:{request:vi.fn()},NETWORK_ERROR:'Network error. Please try again.'}));
import api from '@/api/client';
import {db} from '@/lib/db';
import {setSyncContext} from '@/lib/outboxContext';
import {saveSnapshot} from '@/offline/products';
import {useInventoryStore} from './inventoryStore';
import {useSyncStore,waitForSyncDrain} from './syncStore';
import type {Product} from '@/types';
const context={principalId:'manager',shopId:'shop',mode:'staff' as const};
const p={id:'bread',shopId:'shop',name:'Bread',quantity:20,costPrice:10,sellPrice:15,reorderAt:5,isActive:true} as Product;
beforeEach(async()=>{await waitForSyncDrain();vi.clearAllMocks();Object.defineProperty(navigator,'onLine',{configurable:true,value:false});setSyncContext(context,'verified');await db.syncQueue.clear();await db.deviceProducts.clear();await saveSnapshot([p],context);useInventoryStore.setState({products:[p]});});
it('saves a receive with a stable ID, cost and note; projects the count offline',async()=>{await useInventoryStore.getState().receiveStock('bread',10,'Supplier delivery',12);const row=(await db.syncQueue.toArray())[0];expect(row.data).toMatchObject({kind:'receive',localId:row.id,items:[{productId:'bread',quantity:10,note:'Supplier delivery',costPrice:12}]});expect(useInventoryStore.getState().products[0]).toMatchObject({quantity:30,costPrice:12});expect(api.request).not.toHaveBeenCalled();});
it('retains cost when no new cost is supplied',async()=>{await useInventoryStore.getState().receiveStock('bread',5);expect(useInventoryStore.getState().products[0]).toMatchObject({quantity:25,costPrice:10});});
it('drains through the receive endpoint and rebases the acknowledged stock once',async()=>{await useInventoryStore.getState().receiveStock('bread',10,undefined,12);Object.defineProperty(navigator,'onLine',{configurable:true,value:true});vi.mocked(api.request).mockImplementation(async(endpoint)=>endpoint==='/api/stock/receive'?{data:[{product:{...p,quantity:30,costPrice:12}}]}:{error:'Refresh unavailable'});await useSyncStore.getState().replay();expect(vi.mocked(api.request).mock.calls[0][0]).toBe('/api/stock/receive');expect(await db.syncQueue.count()).toBe(0);expect(useInventoryStore.getState().products[0]).toMatchObject({quantity:30,costPrice:12});});
it('retains and displays server rejection without pretending the delivery synced',async()=>{await useInventoryStore.getState().receiveStock('bread',5);Object.defineProperty(navigator,'onLine',{configurable:true,value:true});vi.mocked(api.request).mockResolvedValue({error:'Product not found',status:404});await useSyncStore.getState().replay();expect(await db.syncQueue.count()).toBe(1);expect(useSyncStore.getState().lastError).toBe('Product not found');});
it('rejects invalid counts and storage errors without changing inventory',async()=>{await expect(useInventoryStore.getState().receiveStock('bread',0)).rejects.toThrow('positive');vi.spyOn(db.syncQueue,'add').mockRejectedValueOnce(new Error('Device full'));await expect(useInventoryStore.getState().receiveStock('bread',5)).rejects.toThrow('Device full');expect(useInventoryStore.getState().products[0].quantity).toBe(20);});
it('saves list price and total stock together as ordered durable operations',async()=>{
 await useInventoryStore.getState().saveProductListRow('bread',{sellPrice:18,quantity:27,expectedQuantity:20});
 const rows=await db.syncQueue.orderBy('createdAt').toArray();expect(rows).toHaveLength(2);expect(rows[0].data).toMatchObject({id:'bread',expectedValues:{sellPrice:15},updates:{sellPrice:18}});expect(rows[1].data).toMatchObject({kind:'adjust',productId:'bread',quantity:7,type:'ADJUSTMENT',localId:rows[1].id});expect(useInventoryStore.getState().products[0]).toMatchObject({sellPrice:18,quantity:27,costPrice:10});
});
it('rolls back the whole list save if storage cannot save its stock operation',async()=>{
 const add=db.syncQueue.add.bind(db.syncQueue);vi.spyOn(db.syncQueue,'add').mockImplementationOnce((...args)=>add(...args)).mockRejectedValueOnce(new Error('Device full'));
 await expect(useInventoryStore.getState().saveProductListRow('bread',{sellPrice:18,quantity:27,expectedQuantity:20})).rejects.toThrow('Device full');expect(await db.syncQueue.count()).toBe(0);expect(useInventoryStore.getState().products[0]).toMatchObject({sellPrice:15,quantity:20});vi.restoreAllMocks();
});
it('rejects stale and invalid list counts before writing either price or stock',async()=>{
 await expect(useInventoryStore.getState().saveProductListRow('bread',{sellPrice:18,quantity:27,expectedQuantity:19})).rejects.toThrow('Stock changed');await expect(useInventoryStore.getState().saveProductListRow('bread',{quantity:1.5,expectedQuantity:20})).rejects.toThrow('whole');expect(await db.syncQueue.count()).toBe(0);
});
it('does not enqueue a stock adjustment when only the selling price changes',async()=>{
 await useInventoryStore.getState().saveProductListRow('bread',{sellPrice:18});expect(await db.syncQueue.count()).toBe(1);expect((await db.syncQueue.toArray())[0].table).toBe('products');expect(useInventoryStore.getState().products[0].quantity).toBe(20);
});
it('replays price and stock through their existing endpoints without replaying stock twice',async()=>{
 await useInventoryStore.getState().saveProductListRow('bread',{sellPrice:18,quantity:27,expectedQuantity:20});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
 vi.mocked(api.request).mockImplementation(async(path)=>path==='/api/offline/products/bread'?{data:{...p,sellPrice:18}}:path==='/api/stock/adjust'?{data:{product:{...p,sellPrice:18,quantity:27}}}:{error:'Refresh unavailable'});
 await useSyncStore.getState().replay();await useSyncStore.getState().replay();expect(vi.mocked(api.request).mock.calls.filter(([path])=>path==='/api/stock/adjust')).toHaveLength(1);expect(await db.syncQueue.count()).toBe(0);expect(useInventoryStore.getState().products[0]).toMatchObject({sellPrice:18,quantity:27});
});
