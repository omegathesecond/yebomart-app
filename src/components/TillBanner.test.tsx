import {useSyncStore} from '@/stores/syncStore';
import {beforeEach,expect,it,vi} from 'vitest';
import {act,render,screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
vi.mock('@/api/client',()=>({default:{getCurrentCashSession:vi.fn()}}));
vi.mock('@/lib/outboxContext',()=>({usingOfflineLease:()=>false}));
import api from '@/api/client';
import {TillBanner} from './TillBanner';
beforeEach(()=>{vi.clearAllMocks();useSyncStore.setState({lastSyncedAt:null});Object.defineProperty(navigator,'onLine',{value:true,configurable:true});});
it('surfaces a failed drawer request without claiming no till is open',async()=>{vi.mocked(api.getCurrentCashSession).mockResolvedValue({error:'Network unavailable'});render(<MemoryRouter><TillBanner/></MemoryRouter>);expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable');expect(screen.queryByText(/No till open/)).not.toBeInTheDocument();});
it('only shows no open till after an explicit successful null response',async()=>{vi.mocked(api.getCurrentCashSession).mockResolvedValue({data:null});render(<MemoryRouter><TillBanner/></MemoryRouter>);expect(await screen.findByText(/No till open/)).toBeInTheDocument();});
it('shows offline drawer state without making a request or inventing totals',()=>{Object.defineProperty(navigator,'onLine',{value:false,configurable:true});render(<MemoryRouter><TillBanner/></MemoryRouter>);expect(screen.getByRole('status')).toHaveTextContent('Till totals update when connected.');expect(api.getCurrentCashSession).not.toHaveBeenCalled();expect(screen.queryByText(/No till open/)).not.toBeInTheDocument();});

it('refreshes drawer totals after saved sales are acknowledged',async()=>{vi.mocked(api.getCurrentCashSession).mockResolvedValueOnce({data:{status:'OPEN',cashSalesTotal:84,expectedCash:184} as any}).mockResolvedValueOnce({data:{status:'OPEN',cashSalesTotal:96,expectedCash:196} as any});render(<MemoryRouter><TillBanner/></MemoryRouter>);expect(await screen.findByText(/cash E84/)).toBeInTheDocument();act(()=>useSyncStore.setState({lastSyncedAt:new Date()}));expect(await screen.findByText(/cash E96/)).toBeInTheDocument();});
