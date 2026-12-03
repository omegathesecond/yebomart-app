import { useCallback, useEffect, useState } from 'react';
import type { Product } from '@/types';

export function useScanFeedback() {
  const [scan, setScan] = useState<{ product: Product; count: number; sequence: number } | null>(null);
  useEffect(() => {
    if (!scan) return;
    const timer = setTimeout(() => setScan(null), 1800);
    return () => clearTimeout(timer);
  }, [scan]);
  const confirmAdded = useCallback((product: Product, count: number) => setScan(previous => ({ product, count, sequence: (previous?.sequence ?? 0) + 1 })), []);
  return { scan, confirmAdded };
}

/** One reserved line: confirming a scan never moves the products or covers payment. */
export function ScanFeedback({ scan }: { scan: ReturnType<typeof useScanFeedback>['scan'] }) {
  return <div className="flex h-11 shrink-0 items-center border-b border-line px-1 text-sm text-body" role="status" aria-live="polite" aria-atomic="true">
    {scan ? <p key={scan.sequence} className="truncate">Added {scan.product.name} · {scan.count} in cart</p> : <p className="text-mute">Scan or tap a product to add it</p>}
  </div>;
}
