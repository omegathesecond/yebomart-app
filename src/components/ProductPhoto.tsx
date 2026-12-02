import {useEffect,useState} from 'react';
import type {Product} from '@/types';
import {getSyncContext} from '@/lib/outboxContext';
import {db} from '@/lib/db';
import {photoFor} from '@/offline/photos';
import {onDeviceChange,scopeFor} from '@/offline/products';
export function ProductPhoto({product,className='h-full w-full object-contain'}:{product:Pick<Product,'imageUrl'|'captureId'|'name'>;className?:string}){
 const [url,setUrl]=useState('');const [error,setError]=useState('');
 useEffect(()=>{
  let current=true,objectUrl='';const context=getSyncContext();
  const load=async()=>{
   if(!context)return;let blob:Blob|undefined;
   if(product.captureId){const capture=await db.deviceCaptures.get(product.captureId);if(capture?.scope===scopeFor(context))blob=capture.processedPhoto||capture.preview;}
   if(!blob&&product.imageUrl)blob=await photoFor(product.imageUrl,context);
   if(!current||getSyncContext()!==context)return;
   if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=blob?URL.createObjectURL(blob):'';setUrl(objectUrl);setError('');
  };
  const refresh=()=>{void load().catch(e=>{if(current)setError(e instanceof Error?e.message:'Photo unavailable');});};refresh();const off=onDeviceChange(refresh);
  return()=>{current=false;off();if(objectUrl)URL.revokeObjectURL(objectUrl);};
 },[product.imageUrl,product.captureId]);
 return url?<img src={url} alt={product.name} className={className}/>:<span title={error||'No product photo'} className={'flex items-center justify-center text-mute '+className}>{error?'Photo unavailable':product.name.slice(0,1)}</span>;
}
