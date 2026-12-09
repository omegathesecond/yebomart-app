import {useState} from 'react';
import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {useSaleBarcodeSearch} from './useSaleBarcodeSearch';
import {useInventoryStore} from '@/stores/inventoryStore';
import {useCartStore} from '@/stores/cartStore';
import type {Product} from '@/types';
vi.mock('@/api/client',()=>({default:{request:vi.fn(),createSale:vi.fn()},NETWORK_ERROR:'Network error. Please try again.'}));
vi.mock('@/stores/authStore',()=>({useAuthStore:{getState:()=>({shop:null})}}));
const product={id:'bread',name:'Bread',barcode:'036000291452',sellPrice:15,costPrice:7,quantity:20,isActive:true} as Product;
function TillSearch({enabled=true}:{enabled?:boolean}){
 const [query,setQuery]=useState(''),[unknown,setUnknown]=useState('');const lookup=useInventoryStore(s=>s.getProductByBarcode),items=useCartStore(s=>s.items);
 const key=useSaleBarcodeSearch(query,setQuery,lookup,code=>{const p=lookup(code);if(p)useCartStore.getState().addItem(p);else setUnknown(code);},enabled);
 return <><input aria-label="Till search" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={key}/><output aria-label="Cart quantity">{items.reduce((n,item)=>n+item.quantity,0)}</output><p>{unknown?'Unknown barcode: '+unknown:''}</p></>;
}
beforeEach(()=>{useCartStore.getState().clear();useInventoryStore.setState({products:[product]});});afterEach(cleanup);
it('auto-adds an equivalent scanned barcode from the sale search and repeated triggers increment the cart',async()=>{
 render(<TillSearch/>);const input=screen.getByLabelText('Till search');fireEvent.change(input,{target:{value:'0036000291452'}});await waitFor(()=>expect(screen.getByLabelText('Cart quantity')).toHaveTextContent('1'));expect(input).toHaveValue('');
 fireEvent.change(input,{target:{value:'036000291452'}});fireEvent.keyDown(input,{key:'Enter'});expect(screen.getByLabelText('Cart quantity')).toHaveTextContent('2');await new Promise(resolve=>setTimeout(resolve,180));expect(screen.getByLabelText('Cart quantity')).toHaveTextContent('2');
});
it('leaves product-name searches and partial barcodes alone, and reports unknown complete scans',async()=>{
 render(<TillSearch/>);const input=screen.getByLabelText('Till search');fireEvent.change(input,{target:{value:'Bread'}});fireEvent.keyDown(input,{key:'Enter'});await new Promise(resolve=>setTimeout(resolve,180));expect(screen.getByLabelText('Cart quantity')).toHaveTextContent('0');
 fireEvent.change(input,{target:{value:'96385074'}});fireEvent.keyDown(input,{key:'Tab'});expect(screen.getByText('Unknown barcode: 96385074')).toBeInTheDocument();expect(screen.getByLabelText('Cart quantity')).toHaveTextContent('0');
});
it('does not add while scanning is disabled',async()=>{
 render(<TillSearch enabled={false}/>);fireEvent.change(screen.getByLabelText('Till search'),{target:{value:'036000291452'}});await new Promise(resolve=>setTimeout(resolve,180));expect(screen.getByLabelText('Cart quantity')).toHaveTextContent('0');
});
