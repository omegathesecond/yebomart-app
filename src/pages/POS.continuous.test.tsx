import {render,screen,fireEvent,waitFor,cleanup,within} from '@testing-library/react';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {MemoryRouter} from 'react-router-dom';
vi.mock('@/api/client',()=>({default:{request:vi.fn(),createSale:vi.fn()},NETWORK_ERROR:'Network error. Please try again.'}));
vi.mock('@/stores/authStore',()=>{const state={user:{id:'qa',role:'owner'},shop:{id:'shop',name:'QA',taxRate:0}};return {useAuthStore:Object.assign(()=>state,{getState:()=>state})};});
vi.mock('@/components/ProductPhoto',()=>({ProductPhoto:({product}:any)=><img alt={product.name}/>}));
vi.mock('@/components/CustomerPicker',()=>({CustomerPicker:()=>null}));
vi.mock('@/components/pos/ReceiptModal',()=>({ReceiptModal:()=>null}));
vi.mock('@/components/scanner/ContinuousBarcodeCamera',()=>({ContinuousBarcodeCamera:()=> <div>Camera requested</div>}));
import {POS} from './POS';
import {useInventoryStore} from '@/stores/inventoryStore';
import {useCartStore} from '@/stores/cartStore';
import type {Product} from '@/types';
const bread={id:'bread',shopId:'shop',name:'Bread',barcode:'036000291452',sellPrice:15,costPrice:7,quantity:20,isActive:true,unit:'each'} as Product;
beforeEach(()=>{useCartStore.getState().clear();useInventoryStore.setState({products:[bread],loadAll:vi.fn().mockResolvedValue(undefined)});});afterEach(cleanup);
const open=()=>render(<MemoryRouter initialEntries={['/pos']}><POS/></MemoryRouter>);
it('uses one scanner input, adds repeated scans, keeps unknown scans non-blocking and leaves camera on demand',async()=>{
 open();expect(screen.getAllByRole('textbox')).toHaveLength(1);const input=screen.getByLabelText('Scan or find a product');fireEvent.click(screen.getByRole('button',{name:'Start scanning'}));expect(screen.queryByText('Camera requested')).toBeNull();
 fireEvent.change(input,{target:{value:'036000291452'}});await waitFor(()=>expect(useCartStore.getState().items[0]?.quantity).toBe(1));expect(input).toHaveValue('');expect(input).toHaveFocus();expect(screen.getByRole('region',{name:'Scanned product'})).toHaveTextContent('Bread');
 fireEvent.change(input,{target:{value:'036000291452'}});await waitFor(()=>expect(useCartStore.getState().items[0]?.quantity).toBe(2));
 fireEvent.change(input,{target:{value:'96385074'}});await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('Product not found'));expect(input).not.toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'Clear',exact:true}));expect(useCartStore.getState().items[0].quantity).toBe(2);expect(input).toHaveFocus();
 fireEvent.click(screen.getByRole('button',{name:'Camera',exact:true}));expect(screen.getByText('Camera requested')).toBeInTheDocument();
});
it('updates total after cart quantity edits and Complete opens existing payment options without charging',async()=>{
 open();fireEvent.change(screen.getByLabelText('Scan or find a product'),{target:{value:'036000291452'}});await waitFor(()=>expect(useCartStore.getState().items).toHaveLength(1));const quantity=screen.getByLabelText('Quantity');fireEvent.change(quantity,{target:{value:'3'}});fireEvent.blur(quantity);
 fireEvent.click(screen.getByRole('button',{name:'Complete sale'}));const dialog=screen.getByRole('dialog',{name:'Payment method'});expect(dialog).toHaveTextContent('E45.00');expect(within(dialog).getByRole('button',{name:'Cash',exact:true})).toBeInTheDocument();expect(screen.getByLabelText('Scan or find a product')).toBeDisabled();fireEvent.click(within(dialog).getByRole('button',{name:'Close dialog'}));expect(screen.getByLabelText('Scan or find a product')).not.toBeDisabled();expect(useCartStore.getState().items[0].quantity).toBe(3);
});
it('can review the cart and return to scanning in the same sale',async()=>{
 open();fireEvent.change(screen.getByLabelText('Scan or find a product'),{target:{value:'036000291452'}});await waitFor(()=>expect(useCartStore.getState().items).toHaveLength(1));fireEvent.click(screen.getByRole('button',{name:'Cart',exact:true}));expect(screen.getByRole('button',{name:'Back',exact:true})).toBeInTheDocument();fireEvent.click(screen.getByRole('button',{name:'Back',exact:true}));expect(screen.getByLabelText('Scan or find a product')).toHaveFocus();expect(useCartStore.getState().items[0].quantity).toBe(1);
});
