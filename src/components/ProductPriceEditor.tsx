import {useEffect,useRef,useState,type RefCallback} from 'react';
import type {Product} from '@/types';
import type {ProductListChanges} from '@/stores/inventoryStore';
import {formatCurrency} from '@/types';
import {needsCataloguePrice} from '@/lib/catalogueProduct';
interface Props {
 product:Product;showCost:boolean;pending?:{error?:string};
 onSave:(id:string,changes:ProductListChanges)=>Promise<void>;
 onSaved?:()=>void;onError?:(message:string)=>void;onNext:()=>void;inputRef?:RefCallback<HTMLInputElement>;
}
function priceValue(value:string,label:string){
 const clean=value.trim().replace(',','.');
 if(!/^\d+(?:\.\d{1,2})?$/.test(clean)||!Number.isFinite(Number(clean)))throw new Error(`Enter a valid ${label}, for example 12.50.`);
 return Number(clean);
}
export function ProductPriceEditor({product,showCost,pending,onSave,onNext,inputRef,onError,onSaved}:Props){
 const [sell,setSell]=useState(needsCataloguePrice(product)?'':String(product.sellPrice)),[cost,setCost]=useState(String(product.costPrice)),[quantity,setQuantity]=useState(String(product.quantity)),[stockBaseline,setStockBaseline]=useState(product.quantity),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 const touched=useRef({sell:false,cost:false,stock:false}),lock=useRef(false),sellingInput=useRef<HTMLInputElement|null>(null);
 useEffect(()=>{if(!touched.current.sell)setSell(needsCataloguePrice(product)?'':String(product.sellPrice));if(!touched.current.cost)setCost(String(product.costPrice));if(!touched.current.stock){setQuantity(String(product.quantity));setStockBaseline(product.quantity);}},[product.sellPrice,product.costPrice,product.quantity,product.attributes]);
 async function save(advance=true){
  if(lock.current)return;if(!advance&&!Object.values(touched.current).some(Boolean))return;setError('');
  try{
   const selling=priceValue(sell,'selling price');
   if(product.attributes?.catalogueGtin&&selling<=0)throw new Error('Set a selling price above 0 for this synced product.');
   const prices:ProductListChanges={};
   if(selling!==product.sellPrice)prices.sellPrice=selling;
   if(showCost&&touched.current.cost&&cost.trim()){const value=priceValue(cost,'cost price');if(value!==product.costPrice)prices.costPrice=value;}
   if(touched.current.stock){const value=Number(quantity);if(!/^\d+$/.test(quantity.trim())||!Number.isInteger(value)||value<0||value>2147483647)throw new Error('Enter a whole stock quantity, including 0 if there is none.');prices.quantity=value;prices.expectedQuantity=stockBaseline;}
   lock.current=true;setBusy(true);
   if(Object.keys(prices).length)await onSave(product.id,prices);
   touched.current={sell:false,cost:false,stock:false};setStockBaseline(Number(quantity));setSaved(true);onSaved?.();if(advance)onNext();
  }catch(error){const message=error instanceof Error?error.message:'Price and stock could not be saved.';setError(message);onError?.(product.name+': '+message);if(advance)sellingInput.current?.focus();}
  finally{lock.current=false;setBusy(false);}
 }
 return <form aria-label={'Prices for '+product.name} className="min-w-0 space-y-2" onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))void save(false);}} onSubmit={event=>{event.preventDefault();void save(true);}}>
  <label className="block text-xs font-semibold text-body">Selling price<input ref={node=>{sellingInput.current=node;inputRef?.(node);}} aria-label={'Selling price for '+product.name} inputMode="decimal" autoComplete="off" enterKeyHint="next" value={sell} placeholder="Set price" disabled={busy} onChange={event=>{touched.current.sell=true;setSell(event.target.value);setSaved(false);setError('');}} className="input mt-1 min-h-12 w-full text-xl font-semibold"/></label>
  {showCost&&<label className="block text-xs text-mute">Cost price (optional)<input aria-label={'Cost price for '+product.name} inputMode="decimal" autoComplete="off" value={cost} placeholder="Optional" disabled={busy} onChange={event=>{touched.current.cost=true;setCost(event.target.value);setSaved(false);setError('');}} className="input mt-1 min-h-11 w-full"/></label>}
  <label className="block text-xs font-semibold text-body">Stock on hand<input aria-label={'Stock quantity for '+product.name} inputMode="numeric" autoComplete="off" value={quantity} disabled={busy} onChange={event=>{if(!touched.current.stock)setStockBaseline(product.quantity);touched.current.stock=true;setQuantity(event.target.value);setSaved(false);setError('');}} className="input mt-1 min-h-11 w-full"/></label>
  <p className="text-xs text-mute">Enter the total number in stock.</p>
  {!busy&&touched.current.stock&&stockBaseline!==product.quantity&&<p role="alert" className="text-xs text-warn">Stock changed to {product.quantity} while you were editing. <button type="button" className="min-h-11 underline" onClick={()=>{touched.current.stock=false;setStockBaseline(product.quantity);setQuantity(String(product.quantity));setError('');}}>Use latest stock</button></p>}
  <p className="text-xs text-mute">Saves automatically when you move to another product.</p>
  <button type="submit" disabled={busy} className="btn btn-primary min-h-11 w-full">{busy?'Saving…':'Next product'}</button>
  {error||pending?.error?<p role="alert" className="text-xs text-bad">{error||pending?.error}</p>:pending?<p role="status" className="text-xs text-mute">Saved on device · {navigator.onLine?'syncing…':'waiting for internet'}</p>:saved?<p role="status" className="text-xs text-ok">Saved on this device</p>:null}
  {!error&&showCost&&sell.trim()&&Number(sell)<product.costPrice&&<p className="text-xs text-warn">Below recorded cost ({formatCurrency(product.costPrice)})</p>}
 </form>;
}
