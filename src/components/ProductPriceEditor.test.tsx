import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {afterEach,it,expect,vi} from 'vitest';
import {ProductPriceEditor} from './ProductPriceEditor';
import type {Product} from '@/types';
const product={id:'p',name:'Yam flour',sellPrice:0,costPrice:7,attributes:{catalogueGtin:'00036000291452'},quantity:4} as Product;
afterEach(cleanup);
it('saves only the selling price and moves to the next row without requiring cost',async()=>{
 const save=vi.fn().mockResolvedValue(undefined),next=vi.fn();render(<ProductPriceEditor product={product} showCost={false} onSave={save} onNext={next}/>);
 expect(screen.queryByLabelText(/Cost price/)).toBeNull();fireEvent.change(screen.getByLabelText('Selling price for Yam flour'),{target:{value:'12.50'}});fireEvent.submit(screen.getByRole('form'));
 await waitFor(()=>expect(save).toHaveBeenCalledWith('p',{sellPrice:12.5}));expect(next).toHaveBeenCalledOnce();expect(screen.getByRole('status')).toHaveTextContent('Saved on this device');
});
it('includes cost only when explicitly edited and accepts decimal comma',async()=>{
 const save=vi.fn().mockResolvedValue(undefined);render(<ProductPriceEditor product={product} showCost onSave={save} onNext={()=>{}}/>);
 fireEvent.change(screen.getByLabelText('Selling price for Yam flour'),{target:{value:'15,50'}});fireEvent.change(screen.getByLabelText('Cost price for Yam flour'),{target:{value:'8.25'}});fireEvent.submit(screen.getByRole('form'));await waitFor(()=>expect(save).toHaveBeenCalledWith('p',{sellPrice:15.5,costPrice:8.25}));
});
it('rejects invalid or zero synced selling prices without writing',async()=>{
 const save=vi.fn();render(<ProductPriceEditor product={product} showCost={false} onSave={save} onNext={()=>{}}/>);
 for(const value of ['-1','abc','0']){fireEvent.change(screen.getByLabelText('Selling price for Yam flour'),{target:{value}});fireEvent.submit(screen.getByRole('form'));expect(screen.getByRole('alert')).toBeInTheDocument();}expect(save).not.toHaveBeenCalled();
});
it('retains typed prices and reports storage or sync failures',async()=>{
 const save=vi.fn().mockRejectedValue(new Error('Storage full')),next=vi.fn();const view=render(<ProductPriceEditor product={product} showCost={false} onSave={save} onNext={next}/>);
 fireEvent.change(screen.getByLabelText('Selling price for Yam flour'),{target:{value:'12'}});fireEvent.submit(screen.getByRole('form'));await waitFor(()=>expect(screen.getByRole('alert')).toHaveTextContent('Storage full'));expect(screen.getByLabelText('Selling price for Yam flour')).toHaveValue('12');expect(next).not.toHaveBeenCalled();
 view.rerender(<ProductPriceEditor product={product} showCost={false} pending={{error:'Price changed on another device'}} onSave={save} onNext={next}/>);expect(screen.getByRole('alert')).toHaveTextContent('Storage full');
});
it('shows the actual pending sync error and preserves drafts across unrelated product refreshes',()=>{
 const view=render(<ProductPriceEditor product={product} showCost={false} pending={{error:'Price changed on another device'}} onSave={vi.fn()} onNext={()=>{}}/>);expect(screen.getByRole('alert')).toHaveTextContent('Price changed');
 fireEvent.change(screen.getByLabelText('Selling price for Yam flour'),{target:{value:'19'}});view.rerender(<ProductPriceEditor product={{...product,costPrice:9}} showCost={false} onSave={vi.fn()} onNext={()=>{}}/>);expect(screen.getByLabelText('Selling price for Yam flour')).toHaveValue('19');
});
it('saves total stock with the price in one list action',async()=>{
 const save=vi.fn().mockResolvedValue(undefined);render(<ProductPriceEditor product={product} showCost={false} onSave={save} onNext={()=>{}}/>);fireEvent.change(screen.getByLabelText('Selling price for Yam flour'),{target:{value:'18'}});fireEvent.change(screen.getByLabelText('Stock quantity for Yam flour'),{target:{value:'20'}});fireEvent.submit(screen.getByRole('form'));await waitFor(()=>expect(save).toHaveBeenCalledWith('p',{sellPrice:18,quantity:20,expectedQuantity:4}));
});
it('offers latest-stock recovery instead of overwriting a changed count',()=>{
 const save=vi.fn(),view=render(<ProductPriceEditor product={product} showCost={false} onSave={save} onNext={()=>{}}/>);fireEvent.change(screen.getByLabelText('Stock quantity for Yam flour'),{target:{value:'20'}});view.rerender(<ProductPriceEditor product={{...product,quantity:3}} showCost={false} onSave={save} onNext={()=>{}}/>);expect(screen.getByRole('alert')).toHaveTextContent('Stock changed to 3');fireEvent.click(screen.getByRole('button',{name:'Use latest stock'}));expect(screen.getByLabelText('Stock quantity for Yam flour')).toHaveValue('3');expect(screen.queryByRole('alert')).toBeNull();
});
it('autosaves price and stock when focus moves to another product without stealing focus',async()=>{
 const save=vi.fn().mockResolvedValue(undefined),next=vi.fn();render(<><ProductPriceEditor product={product} showCost={false} onSave={save} onNext={next}/><input aria-label="Next item"/></>);const sell=screen.getByLabelText('Selling price for Yam flour'),stock=screen.getByLabelText('Stock quantity for Yam flour');fireEvent.change(sell,{target:{value:'18'}});fireEvent.blur(sell,{relatedTarget:stock});expect(save).not.toHaveBeenCalled();fireEvent.change(stock,{target:{value:'20'}});const other=screen.getByLabelText('Next item');other.focus();fireEvent.blur(stock,{relatedTarget:other});await waitFor(()=>expect(save).toHaveBeenCalledWith('p',{sellPrice:18,quantity:20,expectedQuantity:4}));expect(next).not.toHaveBeenCalled();expect(other).toHaveFocus();
});
it('reports failed autosaves outside the row and keeps the edited values',async()=>{
 const report=vi.fn();render(<ProductPriceEditor product={product} showCost={false} onSave={vi.fn().mockRejectedValue(new Error('Device full'))} onError={report} onNext={()=>{}}/>);const sell=screen.getByLabelText('Selling price for Yam flour');fireEvent.change(sell,{target:{value:'18'}});fireEvent.blur(sell,{relatedTarget:document.body});await waitFor(()=>expect(report).toHaveBeenCalledWith('Yam flour: Device full'));expect(sell).toHaveValue('18');
});
