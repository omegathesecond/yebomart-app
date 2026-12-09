import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {SyncProductsButton} from './SyncProductsButton';
const mocks=vi.hoisted(()=>({sync:vi.fn(),load:vi.fn(),role:'owner'}));
vi.mock('@/lib/shopCatalogueSync',()=>({syncShopCatalogue:mocks.sync}));
vi.mock('@/stores/authStore',()=>({useAuthStore:()=>({shop:{id:'shop',name:'My shop'},user:{role:mocks.role}})}));
vi.mock('@/stores/inventoryStore',()=>({useInventoryStore:(select:any)=>select({loadAll:mocks.load})}));
beforeEach(()=>{vi.clearAllMocks();mocks.role='owner';mocks.sync.mockResolvedValue({added:4,existing:2,total:6});});afterEach(cleanup);
it('explains zero stock and existing prices before syncing, then reports actual counts',async()=>{
 render(<SyncProductsButton/>);fireEvent.click(screen.getByRole('button',{name:'Sync products'}));expect(screen.getByRole('dialog')).toHaveTextContent('zero stock');expect(screen.getByRole('dialog')).toHaveTextContent('Existing products, prices and stock stay');expect(mocks.sync).not.toHaveBeenCalled();fireEvent.click(screen.getByRole('button',{name:'Sync to this shop'}));await waitFor(()=>expect(screen.getByRole('status')).toHaveTextContent('4 products added · 2 already'));expect(mocks.load).toHaveBeenCalledWith('shop');
});
it('shows failed syncs and hides the action from cashiers',async()=>{
 mocks.sync.mockRejectedValue(new Error('Service unavailable'));render(<SyncProductsButton/>);fireEvent.click(screen.getByRole('button',{name:'Sync products'}));fireEvent.click(screen.getByRole('button',{name:'Sync to this shop'}));await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('Service unavailable'));cleanup();mocks.role='cashier';render(<SyncProductsButton/>);expect(screen.queryByRole('button',{name:'Sync products'})).toBeNull();
});
