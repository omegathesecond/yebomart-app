import {useEffect,useRef,useState} from 'react';
import {useSaleBarcodeSearch} from './useSaleBarcodeSearch';
import {useKeyboardScanner} from './useKeyboardScanner';
export function SaleScanInput({value,onChange,onScan,lookup,enabled,onStart,onCamera,cameraOn,focusKey}:{value:string;onChange:(value:string)=>void;onScan:(code:string)=>void;lookup:(code:string)=>unknown;enabled:boolean;onStart:()=>void;onCamera:()=>void;cameraOn:boolean;focusKey:number}){
 const [manual,setManual]=useState(false),input=useRef<HTMLInputElement>(null),callback=useRef(onScan);callback.current=onScan;
 const searchKey=useSaleBarcodeSearch(value,onChange,lookup,onScan,enabled&&manual);
 useKeyboardScanner(onScan,enabled);
 useEffect(()=>{if(!enabled||manual||value.trim().length<3)return;const timer=setTimeout(()=>callback.current(value.trim()),150);return()=>clearTimeout(timer);},[value,enabled,manual]);
 useEffect(()=>{if(enabled){setManual(false);if(!document.querySelector('.modal-backdrop,[role="dialog"]'))input.current?.focus();}},[enabled,focusKey]);
 return <div className="sale-scan-input flex shrink-0 flex-wrap items-center gap-2">
  <input ref={input} aria-label="Scan or find a product" type="text" inputMode={manual?'text':'none'} autoComplete="off" spellCheck={false} value={value} disabled={!enabled} placeholder={manual?'Product name or barcode':'Ready for your next scan'} className="input min-w-0 flex-1 basis-40" onChange={event=>onChange(event.target.value)} onKeyDown={event=>{if(manual){searchKey(event);return;}if(['Enter','Tab'].includes(event.key)&&value.trim()){event.preventDefault();event.stopPropagation();callback.current(value.trim());}}}/>
  <button type="button" className="btn btn-primary min-h-12" disabled={!enabled} onClick={()=>{setManual(false);onChange('');onStart();input.current?.focus();}}>Start scanning</button>
  <button type="button" className="btn btn-secondary min-h-12" disabled={!enabled} onClick={onCamera}>{cameraOn?'Stop camera':'Camera'}</button>
  <button type="button" className="btn btn-secondary min-h-12" disabled={!enabled} onClick={()=>{setManual(previous=>!previous);if(input.current){input.current.inputMode=manual?'none':'text';input.current.blur();input.current.focus();}}}>{manual?'Use scanner':'Type'}</button>
 </div>;
}
