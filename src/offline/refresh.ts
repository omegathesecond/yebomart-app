import api from '@/api/client';
import { db } from '@/lib/db';
import { getSyncContext, getSyncToken, usingOfflineLease } from '@/lib/outboxContext';
import type { Product, SyncContext } from '@/types';
import { pendingFor,saveSnapshot,scopeFor } from './products';
import { useDeviceStore } from './state';
import { cacheProductPhotos } from './photos';
let refreshing:Promise<void>|null=null;
export async function refreshProducts(context:SyncContext,force=false){
 if(refreshing){await refreshing;return force?refreshProducts(context,true):undefined;}
 const scope=scopeFor(context),token=getSyncToken();
 if(!token||!navigator.onLine||usingOfflineLease())return;
 refreshing=(async()=>{
  if((await pendingFor(context)).length)return;
  const previous=await db.deviceMeta.get(`snapshot:${scope}`);if(!force&&previous&&Date.now()-(previous.value as number)<60000)return;
  useDeviceStore.setState({refreshing:true});
  try{
   const products:Product[]=[];let page=1;
   while(true){const result=await api.request<Product[]>(`/api/products?page=${page}&limit=100`,{headers:{'X-Shop-Id':context.shopId}}, {token,isCurrent:()=>getSyncContext()===context});if(!result.data)throw new Error(result.error||'Products could not refresh.');if(getSyncContext()!==context)return;products.push(...result.data);if(result.data.length<100)break;page++;}
   if(getSyncContext()!==context)return;
   await saveSnapshot(products,context);
   const stamp=await db.deviceMeta.get(`snapshot:${scope}`);
   if(getSyncContext()===context)useDeviceStore.setState({ready:true,lastSyncedAt:stamp?.value as number,connectionError:null});
   void cacheProductPhotos(products,context);
  }catch(error){if(getSyncContext()===context)useDeviceStore.setState({connectionError:(error instanceof Error?error.message:'Products could not refresh.')+' Your saved device copy is still available.'});throw error;}
  finally{if(getSyncContext()===context)useDeviceStore.setState({refreshing:false});}
 })();
 try{await refreshing;}finally{refreshing=null;}
}
