import api from '@/api/client';
import {getSyncContext,getSyncToken,usingOfflineLease} from '@/lib/outboxContext';
import {pendingFor} from '@/offline/products';
import {refreshProducts} from '@/offline/refresh';
import {useSyncStore,waitForSyncDrain} from '@/stores/syncStore';
export interface CatalogueSyncResult {added:number;existing:number;total:number;syncedAt:string}
export async function syncShopCatalogue(shopId:string):Promise<CatalogueSyncResult>{
 const context=getSyncContext();
 if(!context||context.shopId!==shopId)throw new Error('Sign in to this shop before syncing products.');
 if(!navigator.onLine||usingOfflineLease())throw new Error('Connect to the internet to sync approved products.');
 const current=()=>getSyncContext()===context;
 const check=()=>{if(!current())throw new Error('The signed-in shop changed. Open Products again.');};
 await waitForSyncDrain();check();await useSyncStore.getState().replay();check();
 if((await pendingFor(context)).length)throw new Error('Some saved changes could not sync. Resolve the sync error above, then try Sync products again.');
 const token=getSyncToken();if(!token)throw new Error('Sign in again to sync approved products.');
 const response=await api.request<CatalogueSyncResult>('/api/products/sync-catalogue',{method:'POST',headers:{'X-Shop-Id':shopId},body:JSON.stringify({confirmed:true})},{token,isCurrent:current});
 check();
 if(response.error||!response.data)throw new Error(response.error||'Approved products could not sync.');
 const result=response.data;
 if(![result.added,result.existing,result.total].every(value=>Number.isInteger(value)&&value>=0)||result.added+result.existing!==result.total)throw new Error('The product sync response was incomplete. Retry Sync products.');
 try{await refreshProducts(context,true);check();if((await pendingFor(context)).length)throw new Error('Saved changes are still waiting.');}
 catch(error){throw new Error(`Products synced to this shop, but this device could not refresh: ${error instanceof Error?error.message:'Connection failed'}. Tap Sync products again.`);}
 return result;
}
