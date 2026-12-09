import {beforeEach,it,expect,vi} from 'vitest';
import {syncShopCatalogue} from './shopCatalogueSync';
import {needsCataloguePrice} from './catalogueProduct';
const mocks=vi.hoisted(()=>({context:{shopId:'shop'},token:'verified-token',offline:false,pending:vi.fn(),refresh:vi.fn(),request:vi.fn(),drain:vi.fn(),replay:vi.fn()}));
vi.mock('@/api/client',()=>({default:{request:mocks.request}}));
vi.mock('@/lib/outboxContext',()=>({getSyncContext:()=>mocks.context,getSyncToken:()=>mocks.token,usingOfflineLease:()=>mocks.offline}));
vi.mock('@/offline/products',()=>({pendingFor:mocks.pending}));
vi.mock('@/offline/refresh',()=>({refreshProducts:mocks.refresh}));
vi.mock('@/stores/syncStore',()=>({waitForSyncDrain:mocks.drain,useSyncStore:{getState:()=>({replay:mocks.replay})}}));
const result={added:3,existing:2,total:5,syncedAt:'2026-12-09T08:00:00Z'};
beforeEach(()=>{vi.clearAllMocks();mocks.context={shopId:'shop'};mocks.offline=false;mocks.pending.mockResolvedValue([]);mocks.request.mockResolvedValue({data:result});mocks.refresh.mockResolvedValue(undefined);Object.defineProperty(navigator,'onLine',{value:true,configurable:true});});
it('drains saved changes, syncs only this shop, and forces the device product download',async()=>{
 expect(await syncShopCatalogue('shop')).toEqual(result);expect(mocks.replay).toHaveBeenCalledOnce();expect(mocks.request).toHaveBeenCalledWith('/api/products/sync-catalogue',expect.objectContaining({body:JSON.stringify({confirmed:true}),headers:{'X-Shop-Id':'shop'}}),expect.objectContaining({token:'verified-token'}));expect(mocks.refresh).toHaveBeenCalledWith(mocks.context,true);
});
it('does not send a sync when offline, on an offline lease or with unresolved saved changes',async()=>{
 mocks.offline=true;await expect(syncShopCatalogue('shop')).rejects.toThrow('Connect');mocks.offline=false;mocks.pending.mockResolvedValue([{}]);await expect(syncShopCatalogue('shop')).rejects.toThrow('saved changes');expect(mocks.request).not.toHaveBeenCalled();
});
it('surfaces server failure and distinguishes a device-refresh failure after server success',async()=>{
 mocks.request.mockResolvedValueOnce({error:'Service unavailable'});await expect(syncShopCatalogue('shop')).rejects.toThrow('Service unavailable');expect(mocks.refresh).not.toHaveBeenCalled();mocks.refresh.mockRejectedValueOnce(new Error('Download failed'));await expect(syncShopCatalogue('shop')).rejects.toThrow('Products synced to this shop, but this device could not refresh');
});
it('refuses to continue when the signed-in shop changes during the drain',async()=>{
 mocks.drain.mockImplementationOnce(async()=>{mocks.context={shopId:'another'};});await expect(syncShopCatalogue('shop')).rejects.toThrow('shop changed');expect(mocks.request).not.toHaveBeenCalled();
});
it('requires pricing only on unpriced synced catalogue products',()=>{
 expect(needsCataloguePrice({sellPrice:0,attributes:{catalogueGtin:'00036000291452'}})).toBe(true);expect(needsCataloguePrice({sellPrice:12,attributes:{catalogueGtin:'00036000291452'}})).toBe(false);expect(needsCataloguePrice({sellPrice:0})).toBe(false);
});
