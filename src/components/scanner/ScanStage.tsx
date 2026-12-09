import {useEffect,useState} from 'react';
import {ProductPhoto} from '@/components/ProductPhoto';
import {formatCurrency} from '@/types';
import {ScanFeedback,type useScanFeedback} from './ScanFeedback';
type Scan=ReturnType<typeof useScanFeedback>['scan'];
export function ScanStage({scan}:{scan:Scan}){
 const [previous,setPrevious]=useState<Scan>(null);
 useEffect(()=>{if(!scan){setPrevious(null);return;}const timer=setTimeout(()=>setPrevious(scan),300);return()=>clearTimeout(timer);},[scan?.sequence,scan?.product.id]);
 return <section className="scan-stage" aria-label="Scanned product">
  <div className="scan-stage-photo">
   {previous&&scan&&previous.sequence!==scan.sequence&&<div key={'out-'+previous.sequence} aria-hidden="true" className="scan-photo-exit"><ProductPhoto product={previous.product}/></div>}
   {scan?<div key={'in-'+scan.sequence} className="scan-photo-enter"><ProductPhoto product={scan.product}/></div>:<div className="scan-stage-empty"><span className="text-4xl">▥</span><h2 className="mt-3 text-xl font-semibold">Ready to scan</h2><p className="mt-2 text-sm text-mute">Scan a product. Its picture appears here.</p></div>}
  </div>
  {scan&&<div className="scan-stage-caption"><h2 className="text-lg font-semibold">{scan.product.name}</h2><p className="mt-1 text-sm text-mute">{formatCurrency(scan.product.sellPrice)} each · {scan.count} in cart</p></div>}
  <ScanFeedback scan={scan}/>
 </section>;
}
