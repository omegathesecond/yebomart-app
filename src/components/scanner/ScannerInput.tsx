import {normalizeGtin} from '@/lib/barcode';
import { useEffect, useRef, useState, useCallback } from 'react';

interface Props {
  onScan: (code: string) => void;
  enabled?: boolean;
  captureKeys?: boolean;
  autoFocus?: boolean;
}

/** HID readers arrive as keyboard input, whether paired over Bluetooth or USB. */
export function ScannerInput({ onScan, enabled = true, captureKeys = true, autoFocus = false }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [lastCode, setLastCode] = useState('');
  const [help, setHelp] = useState(false);
  const [typing, setTyping] = useState(false);
  const callback = useRef(onScan);
  callback.current = onScan;

  const pendingScan=useRef<ReturnType<typeof setTimeout>|null>(null);
  const receive = useCallback((value: string) => {
    if(pendingScan.current)clearTimeout(pendingScan.current);pendingScan.current=null;
    const barcode = value.trim();
    if (!barcode) return;
    setLastCode(barcode);
    setCode('');
    callback.current(barcode);
  },[]);

  useEffect(()=>{if(enabled&&!typing&&code.trim().length>=3)pendingScan.current=setTimeout(()=>receive(code),150);return()=>{if(pendingScan.current)clearTimeout(pendingScan.current);pendingScan.current=null;};},[code,enabled,typing,receive]);

  useEffect(() => {
    if (!enabled || !captureKeys) return;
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
          setLastCode(scanned);
          callback.current(scanned);
        } else reset();
      } else if (event.key.length === 1) {
        buffer = (buffer + event.key).slice(-256);
        last = now;
        if(flush)clearTimeout(flush);flush=null;
        if(normalizeGtin(buffer))flush=setTimeout(()=>{const scanned=buffer;reset();suppressSuffixUntil=performance.now()+500;setLastCode(scanned);callback.current(scanned);},150);
      } else if (event.key !== 'Shift') reset();
    };
    window.addEventListener('keydown', listen, true);
    window.addEventListener('blur', reset);
    return () => {
      reset();
      window.removeEventListener('keydown', listen, true);
      window.removeEventListener('blur', reset);
    };
  }, [enabled, captureKeys]);

  return (
    <section className="border border-line bg-sand p-3 mb-3" aria-label="Bluetooth and USB scanner">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-sm font-medium">Bluetooth / USB scanner</p>
        <button type="button" className="text-xs underline min-h-11 px-2" disabled={!enabled} aria-pressed={typing} onClick={() => {
          const next = !typing;
          setTyping(next);
          // Refocus within the tap gesture so a browser can open its keyboard.
          if (input.current) {
            input.current.inputMode = next ? 'text' : 'none';
            input.current.blur();
            input.current.focus();
          }
        }}>{typing ? 'Use scanner' : 'Type barcode'}</button>
        <button type="button" className="text-xs underline min-h-11 px-2" onClick={() => setHelp(!help)} aria-expanded={help}>
          {help ? 'Hide setup' : 'Set up scanner'}
        </button>
      </div>
      {help && <div className="text-sm text-mute space-y-2 mb-3">
        <p>For your FUSSEN 1501, choose Bluetooth keyboard (HID) mode using its manual, then pair it in Android Settings → Bluetooth. For USB, connect its receiver or cable using your POS device’s supported USB adapter.</p>
        <p>Set the scanner to send Enter (CR) or Tab after each barcode. Tap the field below, then scan a product. The received code appears here; scanning at the till adds the matching product.</p>
        <p>If nothing appears, test in Android’s notes app. If it also receives nothing, check the scanner’s mode and pairing. YeboMart cannot confirm a Bluetooth connection until it receives input.</p>
      </div>}
      <div className="flex gap-2">
        <input ref={input} autoFocus={autoFocus} aria-label="Scanner barcode" type="text" inputMode={typing ? 'text' : 'none'} autoComplete="off" spellCheck={false}
          className="input min-w-0 flex-1" placeholder={typing ? 'Type the barcode' : 'Tap here, then scan'} value={code} disabled={!enabled}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || (e.key === 'Tab' && e.currentTarget.value.trim())) {
              e.preventDefault();
              e.stopPropagation();
              receive(e.currentTarget.value);
            }
          }} />
        <button type="button" className="btn btn-secondary min-h-11" disabled={!enabled} onClick={() => {
          if (code.trim()) receive(code);
          input.current?.focus();
        }}>{code.trim() ? 'Use code' : 'Ready to scan'}</button>
      </div>
      {typing && <p className="text-xs text-mute mt-2">If the keyboard stays hidden on Android, enable Show virtual keyboard in the device's Physical keyboard settings.</p>}
      <p className="text-xs text-mute mt-2" role="status">{lastCode ? `Received: ${lastCode}` : 'Waiting for a scan. Pair the reader in Android settings first.'}</p>
    </section>
  );
}
