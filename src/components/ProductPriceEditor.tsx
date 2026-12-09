import {useEffect,useRef,useState,type RefCallback} from 'react';
import type {Product} from '@/types';
import {formatCurrency} from '@/types';
import {needsCataloguePrice} from '@/lib/catalogueProduct';
interface Props {
 product:Product;showCost:boolean;pending?:{error?:string};
 onSave:(id:string,prices:Pick<Partial<Product>,'sellPrice'|'costPrice'>)=>Promise<void>;
 onNext:()=>void;inputRef?:RefCallback<HTMLInputElement>;
}
function priceValue(value:string,label:string){
 const clean=value.trim().replace(',','.');
 if(!/^\d+(?:\.\d{1,2})?$/.test(clean)||!Number.isFinite(Number(clean)))throw new Error(`Enter a valid ${label}, for example 12.50.`);
 return Number(clean);
}
export function ProductPriceEditor({product,showCost,pending,onSave,onNext,inputRef}:Props){
 const [sell,setSell]=useState(needsCataloguePrice(product)?'':String(product.sellPrice)),[cost,setCost]=useState(String(product.costPrice)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 const touched=useRef({sell:false,cost:false}),lock=useRef(false),sellingInput=useRef<HTMLInputElement|null>(null);
 useEffect(()=>{if(!touched.current.sell)setSell(needsCataloguePrice(product)?'':String(product.sellPrice));if(!touched.current.cost)setCost(String(product.costPrice));},[product.sellPrice,product.costPrice,product.attributes]);
 async function save(){
  if(lock.current)return;setError('');
  try{
   const selling=priceValue(sell,'selling price');
   if(product.attributes?.catalogueGtin&&selling<=0)throw new Error('Set a selling price above 0 for this synced product.');
   const prices:Pick<Partial<Product>,'sellPrice'|'costPrice'>={};
   if(selling!==product.sellPrice)prices.sellPrice=selling;
   if(showCost&&touched.current.cost&&cost.trim()){const value=priceValue(cost,'cost price');if(value!==product.costPrice)prices.costPrice=value;}
   lock.current=true;setBusy(true);
   if(Object.keys(prices).length)await onSave(product.id,prices);
   touched.current={sell:false,cost:false};setSaved(true);onNext();
  }catch(error){setError(error instanceof Error?error.message:'Price could not be saved.');sellingInput.current?.focus();}
  finally{lock.current=false;setBusy(false);}
 }
 return <form aria-label={'Prices for '+product.name} className="min-w-0 space-y-2" onSubmit={event=>{event.preventDefault();void save();}}>
  <label className="block text-xs font-semibold text-body">Selling price<input ref={node=>{sellingInput.current=node;inputRef?.(node);}} aria-label={'Selling price for '+product.name} inputMode="decimal" autoComplete="off" enterKeyHint="next" value={sell} placeholder="Set price" disabled={busy} onChange={event=>{touched.current.sell=true;setSell(event.target.value);setSaved(false);setError('');}} className="input mt-1 min-h-12 w-full text-xl font-semibold"/></label>
  {showCost&&<label className="block text-xs text-mute">Cost price (optional)<input aria-label={'Cost price for '+product.name} inputMode="decimal" autoComplete="off" value={cost} placeholder="Optional" disabled={busy} onChange={event=>{touched.current.cost=true;setCost(event.target.value);setSaved(false);setError('');}} className="input mt-1 min-h-11 w-full"/></label>}
  <button type="submit" disabled={busy} className="btn btn-primary min-h-11 w-full">{busy?'Saving…':'Save & next'}</button>
  {error||pending?.error?<p role="alert" className="text-xs text-bad">{error||pending?.error}</p>:pending?<p role="status" className="text-xs text-mute">Saved on device · {navigator.onLine?'syncing…':'waiting for internet'}</p>:saved?<p role="status" className="text-xs text-ok">Saved on this device</p>:null}
  {!error&&showCost&&sell.trim()&&Number(sell)<product.costPrice&&<p className="text-xs text-warn">Below recorded cost ({formatCurrency(product.costPrice)})</p>}
 </form>;
}
