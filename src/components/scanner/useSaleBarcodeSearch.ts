import {useEffect,useRef,type KeyboardEvent} from 'react';
import {normalizeGtin} from '@/lib/barcode';
/** A complete barcode in the till search is a scan, not a request to tap a search result. */
export function useSaleBarcodeSearch(query:string,setQuery:(value:string)=>void,lookup:(code:string)=>unknown,onScan:(code:string)=>void,enabled=true){
 const callback=useRef(onScan);callback.current=onScan;
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const cancel=()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;};
 const commit=()=>{cancel();const code=query.trim();if(!code||!enabled||document.querySelector('.modal-backdrop,[role="dialog"]'))return;setQuery('');callback.current(code);};
 useEffect(()=>{
  if(enabled&&query.trim()&&lookup(query.trim()))timer.current=setTimeout(()=>{if(!document.querySelector('.modal-backdrop,[role="dialog"]')){setQuery('');callback.current(query.trim());}},150);
  return()=>{if(timer.current)clearTimeout(timer.current);timer.current=null;};
 },[query,setQuery,lookup,enabled]);
 return (event:KeyboardEvent<HTMLInputElement>)=>{
  if(!enabled||event.nativeEvent.isComposing||!['Enter','Tab'].includes(event.key))return;
  if(lookup(query.trim())||normalizeGtin(query.trim())){event.preventDefault();event.stopPropagation();commit();}
 };
}
