import { useEffect, useState } from "react";
import {useDeviceStore} from '@/offline/state';
import {useSyncStore} from '@/stores/syncStore';
import {syncCaptures} from '@/offline/captures';
import {usingOfflineLease,getSyncContext} from '@/lib/outboxContext';
import { useAuthStore } from "@/stores/authStore";
import { useInventoryStore } from "@/stores/inventoryStore";
import { useWorkspace, ErrorMessage, Loading } from "@/restaurant/shared";
interface Props {
  children: React.ReactNode;
}
export function InitialSync({ children }: Props) {
  const { shop, user } = useAuthStore();
  return <ShopSync key={shop?.id + ":" + user?.id}>{children}</ShopSync>;
}
function ShopSync({ children }: Props) {
  const w = useWorkspace();
  const device=useDeviceStore();
  const pending=useSyncStore(s=>s.pendingCount);
  const syncError=useSyncStore(s=>s.lastError);
  useEffect(()=>{
    let active=true;
    const run=async()=>{if(!active)return;try{if(!getSyncContext()||navigator.onLine&&usingOfflineLease())await useAuthStore.getState().loadUser(true);await useSyncStore.getState().replay();await syncCaptures();}catch(e){useDeviceStore.setState({connectionError:e instanceof Error?e.message:'Device sync failed.'});}};
    const timer=window.setInterval(()=>void run(),10000);window.addEventListener('online',run);
    return()=>{active=false;clearInterval(timer);window.removeEventListener('online',run);};
  },[]);
  const shop = useAuthStore((s) => s.shop);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<unknown>();
  const [attempt, setAttempt] = useState(0);
  const signature = w.data
    ? JSON.stringify([w.data.kitchen, w.data.modules, w.data.role])
    : "";
  useEffect(() => {
    if (!w.data || !shop) return;
    let current = true;
    setDone(false);
    setError(null);
    if (w.data.kitchen) {
      useInventoryStore.getState().clearAll();
      setDone(true);
      return;
    }
    useInventoryStore
      .getState()
      .loadAll(shop.id)
      .then(() => {
        if (current) setDone(true);
      })
      .catch((e) => {
        if (current) setError(e);
      });
    return () => {
      current = false;
    };
  }, [signature, shop?.id, attempt]);
  if (error || w.error&&!w.data)
    return (
      <div className="max-w-lg mx-auto p-6 space-y-5">
        <ErrorMessage error={error || w.error} />
        <button
          className="btn btn-primary"
          onClick={() => {
            w.refetch();
            setAttempt((a) => a + 1);
          }}
        >
          Try connecting again
        </button>
      </div>
    );
  if (w.isPending || !done) return <Loading />;
  return <>{(pending>0||device.connectionError||device.photoError||device.photosPending>0||usingOfflineLease()||!navigator.onLine)&&<div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-950" role="status">
    <strong>{!navigator.onLine||usingOfflineLease()?'Using this device’s saved catalogue. ':''}</strong>
    {pending>0?`${pending} saved change${pending===1?'':'s'} waiting to sync. `:''}
    {device.photosPending>0?`Saving ${device.photosPending} photos for offline use. `:''}
    {syncError||device.connectionError||device.photoError}
    {device.lastSyncedAt&&<span> Last catalogue sync: {new Date(device.lastSyncedAt).toLocaleTimeString()}.</span>}
    {navigator.onLine&&<button className="underline ml-2" onClick={()=>{void useSyncStore.getState().replay(true);void syncCaptures();}}>Retry sync</button>}
  </div>}{children}</>;
}
