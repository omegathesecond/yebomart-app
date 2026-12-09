import {useEffect,useState,useSyncExternalStore} from 'react';
import type {Product,SyncContext} from '@/types';
import {getSyncContext,onSyncContextChange} from '@/lib/outboxContext';
import {db} from '@/lib/db';
import {onlinePhoto} from '@/offline/photos';
import {onDeviceChange,scopeFor} from '@/offline/products';
import {useDeviceStore} from '@/offline/state';
async function decodedPhoto(source:string|Blob){
 const url=typeof source==='string'?source:URL.createObjectURL(source);
 try{const image=new Image();image.src=url;await image.decode();return url;}
 catch(error){if(url.startsWith('blob:'))URL.revokeObjectURL(url);throw error;}
}
export function ProductPhoto({product,className='h-full w-full object-contain'}:{product:Pick<Product,'imageUrl'|'captureId'|'name'>;className?:string}){
 const context=useSyncExternalStore(onSyncContextChange,getSyncContext);
 const [photo,setPhoto]=useState<{url:string;context:SyncContext|null}>({url:'',context:null}),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 const url=photo.context===context?photo.url:'';
 const setUrl=(url:string)=>setPhoto({url,context});
 // Revoke only after React has replaced the displayed image, never while it is
 // still being decoded or painted by the browser.
 useEffect(()=>()=>{if(url.startsWith('blob:'))URL.revokeObjectURL(url);},[url]);
 useEffect(()=>{
  let current=true,generation=0,shown='',brokenLocal='';setUrl('');setError('');
  const load=async()=>{
   const request=++generation;
   if(!context)throw new Error('Reconnect your session to load product photos.');
   let blob:Blob|undefined,version='',source:string|Blob|undefined;
   try{
    if(product.captureId){const capture=await db.deviceCaptures.get(product.captureId);if(capture?.scope===scopeFor(context)){blob=capture.processedPhoto||capture.preview;version='capture:'+capture.id+':'+capture.updatedAt;}}
    if(!blob&&product.imageUrl){const cached=await db.devicePhotos.get(scopeFor(context)+':'+product.imageUrl);if(cached){blob=cached.blob;version=product.imageUrl+':'+cached.updatedAt;}}
   }catch(error){if(!product.imageUrl||!navigator.onLine)throw error;if(current&&getSyncContext()===context)useDeviceStore.setState({photoError:'Saved photos could not be opened. Using online photos where available.'});}
   if(blob&&version===brokenLocal)blob=undefined;
   if(!blob&&product.imageUrl){version='online:'+product.imageUrl;if(version!==shown)source=await onlinePhoto(product.imageUrl,context);}
   if(!current||request!==generation||getSyncContext()!==context)return;
   if(version===shown&&shown)return;
   source=blob||source;if(!source){setUrl('');return;}
   let next:string;
   try{next=await decodedPhoto(source);}
   catch(error){
    if(!blob||!product.imageUrl||!navigator.onLine)throw error;
    brokenLocal=version;version='online:'+product.imageUrl;
    if(current&&getSyncContext()===context)useDeviceStore.setState({photoError:'A saved photo could not be opened. Using its online photo.'});
    next=await decodedPhoto(await onlinePhoto(product.imageUrl,context));
   }
   if(!current||request!==generation||getSyncContext()!==context){if(next.startsWith('blob:'))URL.revokeObjectURL(next);return;}
   shown=version;setUrl(next);setError('');
  };
  const refresh=()=>{const request=generation+1;void load().catch(e=>{if(current&&request===generation){setUrl('');setError(e instanceof Error?e.message:'Photo unavailable');}});};refresh();const off=onDeviceChange(refresh);
  return()=>{current=false;generation++;off();};
 },[product.imageUrl,product.captureId,attempt,context]);
 async function retry(){
  try{const context=getSyncContext();if(context&&product.imageUrl)await db.devicePhotos.delete(scopeFor(context)+':'+product.imageUrl);setAttempt(value=>value+1);}
  catch(error){setError(error instanceof Error?error.message:'The saved photo could not be refreshed.');}
 }
 return url?<img src={url} alt={product.name} className={className} onError={()=>{setUrl('');setError('The product photo could not be displayed.');}}/>:<span title={error||'No product photo'} className={'flex flex-col items-center justify-center text-mute '+className}>{error?<><span role="status">Photo unavailable</span><button type="button" className="btn btn-secondary mt-2 min-h-11" onClick={()=>void retry()}>Retry photo</button></>:product.name.slice(0,1)}</span>;
}
