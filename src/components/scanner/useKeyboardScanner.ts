import {useEffect,useRef} from 'react';
import {normalizeGtin} from '@/lib/barcode';
export function useKeyboardScanner(onScan:(code:string)=>void,enabled=true){
 const callback=useRef(onScan);callback.current=onScan;
  useEffect(() => {
    if (!enabled) return;
    let buffer = '';
    let last = 0;
    let suppressSuffixUntil=0;
    let flush:ReturnType<typeof setTimeout>|null=null;
    const reset = () => { if(flush)clearTimeout(flush);flush=null;buffer = ''; last = 0;suppressSuffixUntil=0; };
    const listen = (event: KeyboardEvent) => {
      // Never capture cash amounts, customer details, chat, or product fields.
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], .modal-backdrop') ||
          document.querySelector('.modal-backdrop, [role="dialog"]') ||
          event.ctrlKey || event.altKey || event.metaKey || event.isComposing || event.repeat) {
        reset();
        return;
      }
      const now = performance.now();
      if (now - last > 150) buffer = '';
      if (event.key === 'Enter' || event.key === 'Tab') {
        if(!buffer&&now<suppressSuffixUntil){event.preventDefault();event.stopPropagation();reset();return;}
        if (buffer.length >= 3) {
          event.preventDefault();
          event.stopPropagation();
          const scanned = buffer;
          reset();
          callback.current(scanned);
        } else reset();
      } else if (event.key.length === 1) {
        buffer = (buffer + event.key).slice(-256);
        last = now;
        if(flush)clearTimeout(flush);flush=null;
        if(normalizeGtin(buffer))flush=setTimeout(()=>{const scanned=buffer;reset();suppressSuffixUntil=performance.now()+500;callback.current(scanned);},150);
      } else if (event.key !== 'Shift') reset();
    };
    window.addEventListener('keydown', listen, true);
    window.addEventListener('blur', reset);
    return () => {
      reset();
      window.removeEventListener('keydown', listen, true);
      window.removeEventListener('blur', reset);
    };
  }, [enabled]);

}
