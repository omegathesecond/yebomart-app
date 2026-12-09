import {useEffect,useId,useRef,useState} from 'react';
import {Html5Qrcode,Html5QrcodeScannerState} from 'html5-qrcode';
/** One presentation adds once; move it out of view before scanning the same item again. */
export class CameraScanLatch{
 private code='';private lastSeen=0;
 accept(code:string,now=Date.now()){const fresh=this.code!==code;this.code=code;this.lastSeen=now;return fresh;}
 resume(now=Date.now()){this.lastSeen=now;}
 missed(now=Date.now()){if(now-this.lastSeen>700)this.code='';}
}
export function ContinuousBarcodeCamera({active,onScan}:{active:boolean;onScan:(code:string)=>void}){
 const id='sale-camera-'+useId().replace(/:/g,''),callback=useRef(onScan);callback.current=onScan;
 const latch=useRef(new CameraScanLatch());
 const [error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!active)return;let live=true,scanner:Html5Qrcode|null=null;latch.current.resume();setError('');
  const start=async()=>{try{scanner=new Html5Qrcode(id);await scanner.start({facingMode:'environment'},{fps:10,qrbox:(width:number,height:number)=>({width:Math.min(240,Math.floor(width*.8)),height:Math.min(110,Math.floor(height*.7))})},code=>{const value=code.trim();if(live&&value&&latch.current.accept(value))callback.current(value);},()=>latch.current.missed());if(!live&&scanner.getState()===Html5QrcodeScannerState.SCANNING)await scanner.stop();}catch(error){if(live)setError(error instanceof Error?error.message:'Camera could not start. Allow camera access or use your paired scanner.');}};
  const timer=setTimeout(()=>void start(),0);
  return()=>{live=false;clearTimeout(timer);if(scanner&&scanner.getState()===Html5QrcodeScannerState.SCANNING)void scanner.stop().catch(error=>console.error('Sale camera could not stop',error));};
 },[active,id,attempt]);
 return <section className={'continuous-camera'+(!active?' hidden':'')} aria-label="Continuous barcode camera"><div id={id}/>{error&&<div role="alert" className="bg-sand p-3 text-sm text-bad">Camera could not start. {error}<button type="button" className="btn btn-secondary mt-2" onClick={()=>setAttempt(value=>value+1)}>Retry camera</button></div>}<p className="p-2 text-xs text-mute">Keep scanning. Move a product out of view before scanning it again.</p></section>;
}
