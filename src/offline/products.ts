import { db } from '@/lib/db';
import { belongsToContext, getSyncContext } from '@/lib/outboxContext';
import type { Product, SyncContext, SyncQueueItem } from '@/types';
export const scopeFor = (context: SyncContext) => `${context.mode}:${context.principalId}:${context.shopId}`;
export function activeScope() { const c=getSyncContext(); if(!c) throw new Error('Sign in to this shop before using its saved data.'); return scopeFor(c); }
const callbacks = new Set<()=>void>();
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('yebomart-device-data');
channel?.addEventListener('message',()=>callbacks.forEach(fn=>fn()));
export function onDeviceChange(fn:()=>void) { callbacks.add(fn); return ()=>{callbacks.delete(fn);}; }
export function deviceChanged() { callbacks.forEach(fn=>fn()); channel?.postMessage('changed'); }
export async function pendingFor(context: SyncContext) {
  return (await db.syncQueue.toArray()).filter(item=>belongsToContext(item,context)).sort((a,b)=>new Date(a.createdAt).getTime()-new Date(b.createdAt).getTime() || a.id.localeCompare(b.id));
}
export function projectProducts(products: Product[], operations: SyncQueueItem[]): Product[] {
  const map=new Map(products.map(p=>[p.id,{...p}]));
  for(const op of operations) {
    const data=op.data as any;
    if(op.table==='products' && op.action==='create') {
      const p=map.get(data.localId); if(p) Object.assign(p,data,{id:data.localId,quantity:data.quantity || 0});
    }
    if(op.table==='products' && op.action==='update') { const p=map.get(data.id); if(p)Object.assign(p,data.updates); }
    if(op.table==='sales') for(const item of data.items || []) { const p=map.get(item.productId); if(p && p.trackStock!==false)p.quantity-=item.quantity; }
    if(op.table==='stock') {
      const items=data.kind==='receive' ? data.items : [{productId:data.productId,quantity:data.quantity}];
      for(const item of items) { const p=map.get(item.productId); if(p) { p.quantity+=item.quantity; if(item.costPrice!==undefined)p.costPrice=item.costPrice; } }
    }
  }
  return [...map.values()].filter(p=>p.isActive);
}
export async function readProducts(context=getSyncContext()) {
  if(!context)return [];
  const scope=scopeFor(context);
  const [records,pending]=await Promise.all([db.deviceProducts.where('scope').equals(scope).toArray(),pendingFor(context)]);
  return projectProducts(records.map(r=>r.product),pending);
}
export async function saveSnapshot(products:Product[], context:SyncContext) {
  const scope=scopeFor(context);
  await db.transaction('rw',db.deviceProducts,db.syncQueue,db.deviceMeta,async()=>{
    // A pending request may already have reached the server. Drain its stable
    // ID first; otherwise fresh counts plus its local delta would count twice.
    if((await pendingFor(context)).length) return;
    await db.deviceProducts.where('scope').equals(scope).delete();
    await db.deviceProducts.bulkPut(products.map(product=>({key:`${scope}:${product.id}`,scope,id:product.id,product})));
    await db.deviceMeta.put({key:`snapshot:${scope}`,value:Date.now()});
  });
  deviceChanged();
}
export interface DeviceOperation {table:string;action:SyncQueueItem['action'];data:any;id:string}
/** A list-row save is durable as one local unit, even when it needs multiple server operations. */
export async function enqueueOperations(operations:DeviceOperation[],context:SyncContext){
  await db.transaction('rw',db.syncQueue,db.deviceProducts,async()=>{
    for(const {table,action,data,id} of operations){
      const existing=await db.syncQueue.get(id);
      if(existing){if(!belongsToContext(existing,context)||JSON.stringify(existing.data)!==JSON.stringify(data))throw new Error('This saved operation has different details.');continue;}
      const latest=await db.syncQueue.orderBy('createdAt').last();
      const createdAt=new Date(Math.max(Date.now(),new Date(latest?.createdAt || 0).getTime()+1));
      if(table==='products' && action==='create') {
        const scope=scopeFor(context);
        const product={...data,shopId:context.shopId,id:data.localId,quantity:0,isActive:true,trackStock:data.trackStock!==false,createdAt,updatedAt:createdAt};
        await db.deviceProducts.put({key:`${scope}:${product.id}`,scope,id:product.id,product});
      }
      await db.syncQueue.add({id,table,action,data,context,createdAt,attempts:0});
    }
  });
  deviceChanged();
}
export async function enqueue(table:string,action:SyncQueueItem['action'],data:any,context:SyncContext,id=crypto.randomUUID()){
  await enqueueOperations([{table,action,data,id}],context);return id;
}
export async function acknowledge(id:string,result:any,stockUpdates:Product[]=[]){
  await db.transaction('rw',db.syncQueue,db.deviceProducts,db.deviceReceipts,async()=>{
    const item=await db.syncQueue.get(id);if(!item?.context)return;
    const scope=scopeFor(item.context);
    for(const product of stockUpdates)await db.deviceProducts.put({key:`${scope}:${product.id}`,scope,id:product.id,product});
    await db.deviceReceipts.put({key:`${scope}:${id}`,scope,operationId:id,result});
    await db.syncQueue.delete(id);
  });deviceChanged();
}
