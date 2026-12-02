import {useEffect,useRef,useState} from 'react';
import type {Product} from '@/types';
import {formatCurrency} from '@/types';
import {ProductPhoto} from '@/components/ProductPhoto';
export function useScanCelebration(){
 const [scan,setScan]=useState<{product:Product;count:number;sequence:number}|null>(null);const sequence=useRef(0);
 useEffect(()=>{if(!scan)return;const timer=setTimeout(()=>setScan(null),1300);return()=>clearTimeout(timer);},[scan]);
 return {scan,celebrate:(product:Product,count:number)=>setScan({product,count,sequence:++sequence.current})};
}
export function ScanCelebration({scan}:{scan:ReturnType<typeof useScanCelebration>['scan']}){
 if(!scan)return null;
 return <div key={scan.sequence} className="scan-celebration pointer-events-none fixed z-40 bottom-24 left-1/2 -translate-x-1/2 w-[min(23rem,90vw)]" role="status" aria-live="polite"><div className="relative flex items-center gap-4 rounded-3xl bg-white/95 border border-orange-200 shadow-2xl p-4 overflow-hidden"><div className="scan-glow absolute inset-0"/><div className="scan-product relative w-24 h-28 shrink-0"><ProductPhoto product={scan.product}/></div><div className="relative min-w-0"><p className="text-xs font-semibold text-orange-700 uppercase tracking-widest">Added to sale</p><p className="font-bold text-lg truncate mt-1">{scan.product.name}</p><p className="text-sm mt-1">{formatCurrency(scan.product.sellPrice)} <span className="inline-flex rounded-full bg-orange-100 px-2 ml-1 font-bold">× {scan.count}</span></p></div><span className="absolute right-3 top-3 rounded-full bg-green-600 text-white w-6 h-6 text-center">✓</span></div></div>;
}
