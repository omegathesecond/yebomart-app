import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function CartLink({ from = '/pos', children, className }: {
  from?: '/pos' | '/pos/mobile'; children: ReactNode; className?: string;
}) {
  return <Link to="/pos/cart" state={{ cartReturnTo: from }} className={className}
    onClick={() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); }}>
    {children}
  </Link>;
}
