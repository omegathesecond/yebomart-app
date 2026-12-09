import {it,expect,vi} from 'vitest';
const mocks=vi.hoisted(()=>({context:{shopId:'shop'},request:vi.fn(),save:vi.fn(),meta:vi.fn(),state:vi.fn()}));
vi.mock('@/api/client',()=>({default:{request:mocks.request}}));
vi.mock('@/lib/db',()=>({db:{deviceMeta:{get:mocks.meta}}}));
vi.mock('@/lib/outboxContext',()=>({getSyncContext:()=>mocks.context,getSyncToken:()=> 'verified',usingOfflineLease:()=>false}));
vi.mock('./products',()=>({pendingFor:async()=>[],saveSnapshot:mocks.save,scopeFor:()=> 'scope'}));
vi.mock('./state',()=>({useDeviceStore:{setState:mocks.state}}));
vi.mock('./photos',()=>({cacheProductPhotos:vi.fn()}));
import {refreshProducts} from './refresh';
it('forces a new snapshot after an older in-flight download completes',async()=>{
 let release!:()=>void,started!:()=>void;const waiting=new Promise<void>(resolve=>{release=resolve}),began=new Promise<void>(resolve=>{started=resolve});
 mocks.meta.mockResolvedValue(null);mocks.request.mockImplementationOnce(async()=>{started();await waiting;return {data:[{id:'old'}]}}).mockResolvedValueOnce({data:[{id:'new-synced'}]});
 const old=refreshProducts(mocks.context as any);await began;const forced=refreshProducts(mocks.context as any,true);release();await Promise.all([old,forced]);expect(mocks.request).toHaveBeenCalledTimes(2);expect(mocks.save).toHaveBeenLastCalledWith([{id:'new-synced'}],mocks.context);
});
