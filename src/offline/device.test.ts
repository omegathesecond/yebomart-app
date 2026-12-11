// @vitest-environment node
import {beforeEach,expect,it,vi} from 'vitest';
vi.mock('@/api/client',()=>({default:{request:vi.fn()},NETWORK_ERROR:'Network error. Please try again.'}));
vi.mock('./photos',()=>({thumbnail:vi.fn(async(blob)=>blob),photoFor:vi.fn()}));
vi.mock('@/lib/productPhoto',()=>({prepareProductPhoto:vi.fn(async(file)=>file)}));
import api from '@/api/client';
import {Blob as NodeBlob} from 'node:buffer';
import {db,YeboMartDB} from '@/lib/db';
import {setSyncContext,getSyncContext} from '@/lib/outboxContext';
import {enqueue,saveSnapshot,readProducts,acknowledge,scopeFor} from './products';
import {photoFor} from './photos';
import {ensureCapture,pairCapture,syncCaptures} from './captures';
import {verifyGrant} from './session';
import type {Product} from '@/types';
const memoryStorage=new Map<string,string>();vi.stubGlobal('localStorage',{getItem:(key:string)=>memoryStorage.get(key)??null,setItem:(key:string,value:string)=>memoryStorage.set(key,value),removeItem:(key:string)=>memoryStorage.delete(key),clear:()=>memoryStorage.clear()});vi.stubGlobal('navigator',{onLine:false});
const context={mode:'staff' as const,principalId:'QA',shopId:'shop'};
const product={id:'p',shopId:'shop',name:'QA product',quantity:10,sellPrice:15,costPrice:5,isActive:true} as Product;
beforeEach(async()=>{vi.clearAllMocks();localStorage.clear();setSyncContext(context,'verified');Object.defineProperty(navigator,'onLine',{configurable:true,value:false});for(const table of [db.deviceProducts,db.devicePhotos,db.deviceCaptures,db.deviceReceipts,db.deviceSessions,db.deviceMeta,db.syncQueue])await table.clear();});
it('reopens the durable catalogue and actual photo bytes with no network call',async()=>{
 await saveSnapshot([product],context);const scope=scopeFor(context),url='https://example.com/p.png';await db.devicePhotos.put({key:scope+':'+url,scope,url,blob:new NodeBlob(['actual-photo'],{type:'image/png'}) as unknown as Blob,updatedAt:Date.now()});
 const reopened=new YeboMartDB();try{expect((await reopened.deviceProducts.where('scope').equals(scope).toArray())[0].product.name).toBe('QA product');const saved=await reopened.devicePhotos.get(scope+':'+url);expect(await saved?.blob.text()).toBe('actual-photo');expect(api.request).not.toHaveBeenCalled();}finally{reopened.close();}
});
it('combines ordered sales and stock deltas, then acknowledges each once',async()=>{
 await saveSnapshot([product],context);await enqueue('sales','create',{items:[{productId:'p',quantity:3}],localId:'s'},context,'s');await enqueue('stock','create',{kind:'receive',items:[{productId:'p',quantity:5,costPrice:6}],localId:'r'},context,'r');expect((await readProducts(context))[0]).toMatchObject({quantity:12,costPrice:6});
 await acknowledge('s',{id:'sale'},[{...product,quantity:7}]);expect((await readProducts(context))[0].quantity).toBe(12);await acknowledge('r',{},[{...product,quantity:12,costPrice:6}]);await acknowledge('r',{},[{...product,quantity:17}]);expect((await readProducts(context))[0].quantity).toBe(12);
});
it('does not apply a fresh server snapshot over unacknowledged deltas',async()=>{await saveSnapshot([product],context);await enqueue('sales','create',{items:[{productId:'p',quantity:3}]},context);await saveSnapshot([{...product,quantity:7}],context);expect((await readProducts(context))[0].quantity).toBe(7);});
it('never exposes another principal or shop catalogue',async()=>{await saveSnapshot([product],context);setSyncContext({...context,principalId:'other'},'other');expect(await readProducts()).toEqual([]);});
it('pairs a photo durably while offline and uploads the same capture ID on reconnect',async()=>{
 const id=crypto.randomUUID(),photo=new NodeBlob(['photo'],{type:'image/jpeg'}) as unknown as Blob;
 await db.deviceCaptures.put({id,scope:scopeFor(context),shopId:'shop',context,shared:false,photo,preview:photo,status:'LOCAL',createdAt:1,updatedAt:1});await pairCapture(id,'ABC123');expect((await db.deviceCaptures.get(id))?.barcode).toBe('ABC123');expect(api.request).not.toHaveBeenCalled();
 Object.defineProperty(navigator,'onLine',{configurable:true,value:true});vi.mocked(api.request).mockResolvedValue({data:{id,status:'QUEUED'}});await ensureCapture(id,getSyncContext()!);expect(vi.mocked(api.request).mock.calls[0][1]?.body).toContain(id);expect(vi.mocked(api.request).mock.calls[1][0]).toBe('/api/captures/'+id);expect((await db.deviceCaptures.get(id))?.pairedOnServer).toBe(true);
});
it('syncs a barcode added after photo cleanup already finished',async()=>{
 const id=crypto.randomUUID(),photo=new NodeBlob(['photo'],{type:'image/jpeg'}) as unknown as Blob;
 await db.deviceCaptures.put({id,scope:scopeFor(context),shopId:'shop',context,shared:false,photo,preview:photo,status:'READY',serverStatus:'READY',createdAt:1,updatedAt:1});await pairCapture(id,'XYZ');Object.defineProperty(navigator,'onLine',{configurable:true,value:true});vi.mocked(api.request).mockResolvedValue({data:{id,status:'READY'}});await syncCaptures();expect((await db.deviceCaptures.get(id))?.pairedOnServer).toBe(true);
});
it('retains the photo and shows an upload failure for retry',async()=>{
 const id=crypto.randomUUID(),photo=new NodeBlob(['photo'],{type:'image/jpeg'}) as unknown as Blob;
 await db.deviceCaptures.put({id,scope:scopeFor(context),shopId:'shop',context,shared:false,photo,preview:photo,status:'LOCAL',createdAt:1,updatedAt:1});Object.defineProperty(navigator,'onLine',{configurable:true,value:true});vi.mocked(api.request).mockResolvedValue({error:'Storage unavailable'});await syncCaptures();const saved=await db.deviceCaptures.get(id);expect(saved?.error).toBe('Storage unavailable');expect(await saved?.photo.text()).toBe('photo');expect(photoFor).not.toHaveBeenCalled();
});
it('accepts only an intact, unexpired ES256 offline grant',async()=>{
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']),key=await crypto.subtle.exportKey('jwk',pair.publicKey);
 const encode=(s:unknown)=>btoa(JSON.stringify(s)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
 const sign=async(exp:number)=>{const value=encode({alg:'ES256'})+'.'+encode({iss:'yebomart',aud:'yebomart-device',iat:Math.floor(Date.now()/1000),exp,shopId:'shop',profile:{shop:{id:'shop'}},mode:'staff'});const signature=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,new TextEncoder().encode(value));return value+'.'+btoa(String.fromCharCode(...new Uint8Array(signature))).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');};
 const good=await sign(Math.floor(Date.now()/1000)+3600);expect((await verifyGrant(good,key)).shopId).toBe('shop');await expect(verifyGrant(good.slice(0,-8)+'AAAAAAAA',key)).rejects.toThrow('verified');await expect(verifyGrant(await sign(Math.floor(Date.now()/1000)-1),key)).rejects.toThrow('expired');
});

it('recovers a processed photo download without losing the original after a connection failure',async()=>{
 const id=crypto.randomUUID(),photo=new NodeBlob(['original'],{type:'image/jpeg'}) as unknown as Blob;
 await db.deviceCaptures.put({id,scope:scopeFor(context),shopId:'shop',context,shared:false,photo,preview:photo,barcode:'ABC',pairedOnServer:true,status:'FAILED',serverStatus:'READY',error:'Download interrupted',createdAt:1,updatedAt:1});
 Object.defineProperty(navigator,'onLine',{configurable:true,value:true});vi.mocked(api.request).mockResolvedValue({data:{id,status:'READY',imageUrl:'https://example.com/cutout.png'}});vi.mocked(photoFor).mockResolvedValue(new NodeBlob(['cutout'],{type:'image/png'}) as unknown as Blob);await syncCaptures();const saved=await db.deviceCaptures.get(id);expect(saved?.status).toBe('READY');expect(saved?.error).toBeUndefined();expect(await saved?.processedPhoto?.text()).toBe('cutout');expect(await saved?.photo.text()).toBe('original');
});
it('pulls admin approval back to a contributed capture on the phone',async()=>{
 const id=crypto.randomUUID(),photo=new NodeBlob(['original'],{type:'image/jpeg'}) as unknown as Blob;
 await db.deviceCaptures.put({id,scope:scopeFor(context),shopId:'shop',context,shared:true,photo,preview:photo,barcode:'6001206438684',pairedOnServer:true,status:'READY',serverStatus:'READY',createdAt:1,updatedAt:1});
 Object.defineProperty(navigator,'onLine',{configurable:true,value:true});vi.mocked(api.request).mockResolvedValue({data:{id,status:'READY',approvedAt:new Date().toISOString()}});await syncCaptures();expect((await db.deviceCaptures.get(id))?.status).toBe('APPROVED');
});
it('retains the original and the retake instruction after an unsuitable photo',async()=>{
 const id=crypto.randomUUID(),photo=new NodeBlob(['original'],{type:'image/jpeg'}) as unknown as Blob;
 await db.deviceCaptures.put({id,scope:scopeFor(context),shopId:'shop',context,shared:false,photo,preview:photo,status:'PROCESSING',serverStatus:'QUEUED',createdAt:1,updatedAt:1});
 Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
 vi.mocked(api.request).mockResolvedValueOnce({data:{id,status:'QUEUED'}}).mockResolvedValueOnce({data:{id,status:'QUEUED'}}).mockResolvedValueOnce({status:422,error:'Take a new photo'}).mockResolvedValueOnce({data:{id,status:'FAILED',retakeRequired:true,error:'Take a new photo'}});
 await syncCaptures();const saved=await db.deviceCaptures.get(id);expect(saved).toMatchObject({status:'FAILED',serverStatus:'FAILED',retakeRequired:true,error:'Take a new photo'});expect(await saved?.photo.text()).toBe('original');
});
