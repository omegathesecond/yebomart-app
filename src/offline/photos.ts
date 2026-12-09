import { db } from '@/lib/db';
import { getSyncContext,getSyncToken } from '@/lib/outboxContext';
import type { Product,SyncContext } from '@/types';
import { scopeFor,deviceChanged } from './products';
import { useDeviceStore } from './state';
const sessionsInFlight=new WeakMap<SyncContext,Map<string,Promise<Blob>>>();
export async function thumbnail(blob:Blob):Promise<Blob>{
 const url=URL.createObjectURL(blob);
 try{const image=new Image();image.src=url;await image.decode();const size=Math.min(1,640/Math.max(image.naturalWidth,image.naturalHeight));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.naturalWidth*size));canvas.height=Math.max(1,Math.round(image.naturalHeight*size));const context=canvas.getContext('2d');if(!context)throw new Error('This browser could not prepare an offline photo.');context.drawImage(image,0,0,canvas.width,canvas.height);return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('The product photo could not be saved offline.')),'image/webp',0.86));}finally{URL.revokeObjectURL(url);}
}
export async function photoFor(url:string,context:SyncContext):Promise<Blob>{
 const scope=scopeFor(context),key=`${scope}:${url}`;
 let inFlight=sessionsInFlight.get(context);if(!inFlight){inFlight=new Map();sessionsInFlight.set(context,inFlight);}
 const existing=await db.devicePhotos.get(key);if(existing)return existing.blob;
 if(!navigator.onLine)throw new Error('This photo has not been saved on the device yet.');
 if(inFlight.has(key))return inFlight.get(key)!;
 const task=(async()=>{
  const base=new URL(import.meta.env.VITE_API_URL || 'https://api.yebomart.com');const target=new URL(url,base);
  if(!['http:','https:'].includes(target.protocol))throw new Error('This product photo address is not supported.');
  const headers:Record<string,string>={};
  if(target.origin===base.origin){const token=getSyncToken();if(!token)throw new Error('Reconnect your session to download this product photo.');headers.Authorization='Bearer '+token;headers['X-Shop-Id']=context.shopId;}
  const response=await fetch(target,{headers,credentials:'omit',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw new Error('The product photo could not download.');
  if(Number(response.headers.get('content-length')||0)>8*1024*1024)throw new Error('This product photo is too large to save offline.');
  const original=await response.blob();if(original.size>8*1024*1024||!original.type.startsWith('image/'))throw new Error('This file is not a supported product photo.');
  const blob=await thumbnail(original);
  if(getSyncContext()!==context)throw new Error('The signed-in shop changed during the photo download.');
  await db.devicePhotos.put({key,scope,url,blob,updatedAt:Date.now()});deviceChanged();return blob;
 })();inFlight.set(key,task);try{return await task;}finally{inFlight.delete(key);}
}
export async function cacheProductPhotos(products:Product[],context:SyncContext){
 const urls=[...new Set(products.map(p=>p.imageUrl).filter((u):u is string=>!!u))];let next=0,remaining=urls.length;
 if(getSyncContext()===context)useDeviceStore.setState({photosPending:remaining,photoError:null});
 await Promise.all(Array.from({length:Math.min(3,urls.length)},async()=>{while(next<urls.length){const url=urls[next++];try{await photoFor(url,context);}catch(error){if(getSyncContext()===context)useDeviceStore.setState({photoError:error instanceof Error?error.message:'Some product photos could not be saved.'});}finally{remaining--;if(getSyncContext()===context)useDeviceStore.setState({photosPending:remaining});}}}));
}
