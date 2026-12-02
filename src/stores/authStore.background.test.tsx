import {beforeEach,expect,it,vi} from 'vitest';
import {act,fireEvent,render,screen} from '@testing-library/react';
import {useState} from 'react';
vi.mock('@/api/client',()=>({default:{getMe:vi.fn(),setSessionExpiredCallback:vi.fn(),clearAllTokens:vi.fn()},NETWORK_ERROR:'Network error. Please try again.'}));
vi.mock('@/lib/yeboid',()=>({getAccessToken:vi.fn()}));
vi.mock('@/offline/session',()=>({savedSession:vi.fn(),profileFromGrant:vi.fn(),prepareDeviceSession:vi.fn()}));
const queueActions=vi.hoisted(()=>({refreshPending:vi.fn(),replay:vi.fn()}));
vi.mock('@/stores/syncStore',()=>({useSyncStore:{setState:vi.fn(),getState:()=>queueActions},waitForSyncDrain:()=>Promise.resolve()}));
import {savedSession,profileFromGrant} from '@/offline/session';
import api,{NETWORK_ERROR} from '@/api/client';
import {setSyncContext,getSyncContext,getSyncToken,usingOfflineLease} from '@/lib/outboxContext';
import {useAuthStore} from './authStore';
const profile={user:{id:'QA',shopId:'shop',name:'QA cashier',role:'cashier'},shop:{id:'shop'},subscription:null} as any;
beforeEach(()=>{vi.clearAllMocks();localStorage.clear();localStorage.setItem('yebomart_staff_token','staff-token');Object.defineProperty(navigator,'onLine',{value:true,configurable:true});setSyncContext({principalId:'QA',shopId:'shop',mode:'staff'},undefined,true,Date.now()+3600000);useAuthStore.setState({...profile,isAuthenticated:true,isLoading:false,authMode:'staff'});});
function Checkout(){const [open,setOpen]=useState(false);return <><button onClick={()=>setOpen(true)}>Cash</button>{open&&<div role="dialog"><input aria-label="Cash received" defaultValue="12"/></div>}</>;}
function Screen(){const loading=useAuthStore(s=>s.isLoading);return loading?<p>Loading session</p>:<Checkout/>;}
it('keeps the tender dialog mounted throughout an unsuccessful background reconnect',async()=>{
 let finish!:(value:any)=>void;vi.mocked(api.getMe).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));render(<Screen/>);fireEvent.click(screen.getByText('Cash'));const context=getSyncContext();let reconnect!:Promise<void>;
 await act(async()=>{reconnect=useAuthStore.getState().loadUser(true);await Promise.resolve();});expect(screen.getByRole('dialog')).toBeInTheDocument();expect(getSyncContext()).toBe(context);
 await act(async()=>{finish({error:NETWORK_ERROR});await reconnect;});expect(screen.getByLabelText('Cash received')).toHaveValue('12');expect(getSyncContext()).toBe(context);expect(usingOfflineLease()).toBe(true);
});
it('opens the verified sync gate on reconnect without closing the tender dialog',async()=>{
 vi.mocked(api.getMe).mockResolvedValue({data:profile});render(<Screen/>);fireEvent.click(screen.getByText('Cash'));await act(()=>useAuthStore.getState().loadUser(true));expect(screen.getByRole('dialog')).toBeInTheDocument();expect(getSyncToken()).toBe('staff-token');expect(usingOfflineLease()).toBe(false);
});
it('still closes the offline gate when a reachable server explicitly rejects the session',async()=>{vi.mocked(api.getMe).mockResolvedValue({error:'Session expired',status:401});await useAuthStore.getState().loadUser(true);expect(getSyncContext()).toBeNull();expect(useAuthStore.getState().isAuthenticated).toBe(false);});

it('recounts durable pending work immediately when restoring an offline session',async()=>{vi.mocked(api.getMe).mockResolvedValue({error:NETWORK_ERROR});vi.mocked(savedSession).mockResolvedValue({principalId:'QA',shopId:'shop',mode:'staff',exp:Math.floor(Date.now()/1000)+3600} as any);vi.mocked(profileFromGrant).mockReturnValue(profile);await useAuthStore.getState().loadUser();expect(usingOfflineLease()).toBe(true);expect(queueActions.refreshPending).toHaveBeenCalled();expect(getSyncToken()).toBeNull();});

it('retains a valid offline screen when the server temporarily returns 503',async()=>{vi.mocked(api.getMe).mockResolvedValue({error:'Service unavailable',status:503});const context=getSyncContext();render(<Screen/>);fireEvent.click(screen.getByText('Cash'));await act(()=>useAuthStore.getState().loadUser(true));expect(screen.getByRole('dialog')).toBeInTheDocument();expect(getSyncContext()).toBe(context);expect(usingOfflineLease()).toBe(true);});
