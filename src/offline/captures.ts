import api from '@/api/client';
import {db} from '@/lib/db';
import {getSyncContext,getSyncToken,usingOfflineLease} from '@/lib/outboxContext';
import {prepareProductPhoto} from '@/lib/productPhoto';
import type {SyncContext} from '@/types';
import type {LocalCapture} from './types';
import {scopeFor,deviceChanged} from './products';
import {thumbnail,photoFor} from './photos';
const flights=new Map<string,Promise<void>>();
export async function stageCapture(file:File,shared=false){
 const context=getSyncContext();if(!context)throw new Error('Sign in before taking product photos.');
 const photo=await prepareProductPhoto(file),preview=await thumbnail(photo),id=crypto.randomUUID();
 const value:LocalCapture={id,scope:scopeFor(context),shopId:context.shopId,context,shared,photo,preview,status:'LOCAL',createdAt:Date.now(),updatedAt:Date.now()};
 await db.deviceCaptures.add(value);deviceChanged();void syncCaptures();return value;
}
function options(context:SyncContext){const token=getSyncToken();if(!token||getSyncContext()!==context)throw new Error('Reconnect your session to sync product photos.');return {token,isCurrent:()=>getSyncContext()===context};}
async function request<T>(id:string,context:SyncContext,init:RequestInit={},suffix=''){
 const result=await api.request<T>('/api/captures/'+id+suffix,{...init,headers:{'X-Shop-Id':context.shopId,...init.headers}},options(context));
 if(!result.data)throw new Error(result.error||'The product photo could not sync.');return result.data;
}
export async function ensureCapture(id:string,context:SyncContext){
 const capture=await db.deviceCaptures.get(id);if(!capture||capture.scope!==scopeFor(context))throw new Error('This photo is not saved for this shop.');
 const bytes=await capture.photo.arrayBuffer();const imageHash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(n=>n.toString(16).padStart(2,'0')).join('');
 const result=await api.request<any>('/api/captures',{method:'POST',headers:{'X-Shop-Id':context.shopId},body:JSON.stringify({id,imageHash,mimeType:capture.photo.type,shared:capture.shared})},options(context));
 if(!result.data)throw new Error(result.error||'The photo capture could not be reserved.');
 if(capture.barcode&&!capture.pairedOnServer){await request(id,context,{method:'PATCH',body:JSON.stringify({barcode:capture.barcode})});await db.deviceCaptures.update(id,{pairedOnServer:true});}
 return capture;
}
export async function pairCapture(id:string,barcode:string){
 const context=getSyncContext();if(!context)throw new Error('Sign in first.');
 const value=await db.deviceCaptures.get(id);if(!value||value.scope!==scopeFor(context))throw new Error('This photo is not saved for your shop.');
 barcode=barcode.trim();if(!barcode||barcode.length>128)throw new Error('Scan or enter the product barcode.');
 if(value.barcode&&value.barcode!==barcode)throw new Error('This photo already has a different barcode.');
 // The durable pair is the hand-off point. Cleanup continues independently.
 await db.deviceCaptures.update(id,{barcode,updatedAt:Date.now()});deviceChanged();void syncCaptures();
}
async function syncOne(id:string,context:SyncContext){
 const value=await ensureCapture(id,context);
 await db.deviceCaptures.update(id,{status:'UPLOADING',error:undefined});deviceChanged();
 let server:any;
 if(!value.serverStatus||value.serverStatus==='UPLOADING'){
  const form=new FormData();form.append('file',value.photo,'product.jpg');form.append('shared',String(value.shared));
  server=await request<any>(id,context,{method:'POST',body:form},'/photo');
 }else server=await request<any>(id,context);
 if(server.status==='QUEUED'){
  const result=await api.request<any>('/api/captures/'+id+'/process',{method:'POST',headers:{'X-Shop-Id':context.shopId},signal:AbortSignal.timeout(140000)},options(context));
  if(!result.data&&result.status!==503&&result.status!==422)throw new Error(result.error||'Photo processing failed. The original is saved for retry.');
  server=await request<any>(id,context);
 }
 const update:Partial<LocalCapture>={serverStatus:server.status,retakeRequired:server.retakeRequired===true,draft:server.draft||undefined,status:server.approvedAt?'APPROVED':server.status==='READY'?'READY':server.status==='FAILED'?'FAILED':'PROCESSING',error:server.error||undefined,updatedAt:Date.now()};
 if(server.imageUrl)update.processedPhoto=await photoFor(server.imageUrl,context);
 await db.deviceCaptures.update(id,update);deviceChanged();
}
export async function syncCaptures(){
 const context=getSyncContext();if(!context||!getSyncToken()||!navigator.onLine||usingOfflineLease())return;
 const values=await db.deviceCaptures.where('scope').equals(scopeFor(context)).toArray();
 // Two simultaneous photo uploads leave the POS responsive on modest Android hardware.
 let index=0;await Promise.all(Array.from({length:Math.min(2,values.length)},async()=>{while(index<values.length){
  const value=values[index++];if(getSyncContext()!==context)return;
  if(flights.has(value.id)||value.status==='APPROVED')continue;
  if(value.status==='READY'&&(!value.barcode||value.pairedOnServer&&(!value.shared||Date.now()-value.updatedAt<60000)))continue;
  const task=syncOne(value.id,context).catch(async error=>{await db.deviceCaptures.update(value.id,{error:error instanceof Error?error.message:'Photo sync failed.',status:'FAILED'});deviceChanged();});
  flights.set(value.id,task);try{await task;}finally{flights.delete(value.id);}
 }}));
}
export async function retryCapture(id:string){
 const context=getSyncContext();if(!context)throw new Error('Sign in first.');
 const c=await db.deviceCaptures.get(id);if(!c||c.scope!==scopeFor(context))throw new Error('Capture not found.');
 if(c.serverStatus==='FAILED')await request(id,context,{method:'POST'},'/retry');
 await db.deviceCaptures.update(id,{status:'LOCAL',serverStatus:c.serverStatus==='FAILED'?'QUEUED':c.serverStatus,error:undefined});await syncCaptures();
}
