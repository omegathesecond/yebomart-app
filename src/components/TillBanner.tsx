import {useSyncStore} from '@/stores/syncStore';
import {usingOfflineLease} from '@/lib/outboxContext';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BanknotesIcon, CalculatorIcon, LockOpenIcon } from '@heroicons/react/24/outline';
import api, { type CashSession } from '@/api/client';
import { formatCurrency } from '@/types';

/** Cash drawer status must remain unknown when its request fails. */
export function TillBanner() {
  const [session, setSession] = useState<CashSession | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error,setError]=useState('');const [attempt,setAttempt]=useState(0);
  const offline=!navigator.onLine||usingOfflineLease();
  const lastSyncedAt=useSyncStore(s=>s.lastSyncedAt);

  useEffect(() => {
    let active = true;
    setLoaded(false);setError('');
    if(!offline)void (async()=>{
      try{const response=await api.getCurrentCashSession();if(!active)return;if(response.error||response.data===undefined)throw new Error(response.error||'The cash drawer status was not confirmed.');setSession(response.data);}
      catch(error){if(active)setError(error instanceof Error?error.message:'Cash drawer status could not load.');}
      finally{if(active)setLoaded(true);}
    })();
    return () => {
      active = false;
    };
  }, [offline,attempt,lastSyncedAt]);

  if(offline)return <div role="status" className="mb-3 px-4 py-2.5 border border-line text-sm text-mute">Cash drawer totals will refresh when the connection returns. Sales can still be saved on this device.</div>;
  if(error)return <div role="alert" className="mb-3 px-4 py-2.5 border border-brick/30 text-sm text-brick">Cash drawer status could not load. {error} <button className="underline" onClick={()=>setAttempt(n=>n+1)}>Retry drawer status</button></div>;
  if (!loaded) return null;

  const isOpen = session?.status === 'OPEN';

  return (
    <Link
      to="/cash-up"
      className={`flex items-center justify-between gap-3 mb-3 px-4 py-2.5 rounded-sharp border transition-colors ${
        isOpen
          ? 'bg-ok/10 border-ok/30 hover:bg-ok/15'
          : 'bg-wash border-ink/30 hover:bg-brand/15'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {isOpen ? (
          <>
            <span className="w-2.5 h-2.5 rounded-full bg-ok animate-pulse shrink-0" />
            <BanknotesIcon className="w-5 h-5 text-ok shrink-0" />
            <span className="text-sm text-ok truncate">
              {Number.isFinite(session?.cashSalesTotal)&&Number.isFinite(session?.expectedCash)?<>Till open · cash {formatCurrency(session!.cashSalesTotal!)} · expected {formatCurrency(session!.expectedCash!)}</>:<>Till open · cash totals unavailable</>}
            </span>
          </>
        ) : (
          <>
            <LockOpenIcon className="w-5 h-5 text-brick shrink-0" />
            <span className="text-sm text-brick truncate">No till open — open one to track cash</span>
          </>
        )}
      </div>
      <span className="flex items-center gap-1 text-xs font-semibold shrink-0 text-ink/80">
        <CalculatorIcon className="w-4 h-4" />
        {isOpen ? 'Cash up' : 'Open till'}
      </span>
    </Link>
  );
}
