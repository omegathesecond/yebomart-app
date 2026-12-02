import { acknowledge, pendingFor } from '@/offline/products';
import { refreshProducts } from '@/offline/refresh';
import type { Product } from '@/types';
import { getErrorMessage } from '@/utils/errorMessages';
import { create } from 'zustand';
import api, { NETWORK_ERROR } from '@/api/client';
import {
  db,
  updateSyncAttempt,
} from '@/lib/db';
import { getSyncContext, getSyncToken, belongsToContext } from '@/lib/outboxContext';
import type { SyncQueueItem } from '@/types';

// Max attempts before an item is parked (mirrors getPendingSyncItems' filter).
const MAX_ATTEMPTS = 5;

/**
 * Single-flight guard. The drain can be triggered from several places at once
 * (app start, the `online` event, a manual retry tap). Without this, two
 * concurrent drains could each POST the same queued item before either removed
 * it — the server-side localId dedup would still prevent duplicate sales, but
 * we'd waste requests and race the attempt counter. One drain at a time.
 */
let draining = false;
let finished: Promise<void> = Promise.resolve();
export function waitForSyncDrain() { return finished; }

/** Outcome of pushing one queued item to the API. */
type PushResult =
  | 'success' // committed server-side (or deduped) — remove from queue
  | 'retry'   // transport failure — still offline, keep item, DON'T burn an attempt
  | { error: string }; // server rejected (4xx) — burn an attempt, park after MAX_ATTEMPTS

interface SyncState {
  pendingCount: number;
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  lastError: string | null;

  /** Recount the outbox and publish the badge number. */
  refreshPending: () => Promise<void>;

  /**
   * Drain the outbox: POST each pending item, remove on success. Safe to call
   * anytime — no-ops if offline or already draining. Returns a summary.
   */
  replay: (retryParked?: boolean) => Promise<{ synced: number; failed: number }>;
}

export const useSyncStore = create<SyncState>((set, get) => ({
  pendingCount: 0,
  isSyncing: false,
  lastSyncedAt: null,
  lastError: null,

  refreshPending: async () => {
    const context = getSyncContext();
    const items = await db.syncQueue.toArray();
    if (getSyncContext() === context) {
      const pending = items.filter(item => belongsToContext(item, context));
      set({ pendingCount: pending.length, lastError: pending.find(item => item.error)?.error ?? null });
    }
  },

  replay: async (retryParked = false) => {
    const context = getSyncContext();
    // Don't even try when the browser knows it's offline, or when a drain is
    // already in flight.
    if (!context || draining || !navigator.onLine) return { synced: 0, failed: 0 };

    draining = true;
    let finish!: () => void;
    finished = new Promise<void>(resolve => { finish = resolve; });
    set({ isSyncing: true, lastError: null });

    let synced = 0;
    let failed = 0;

    try {
      if (retryParked) {
        await db.syncQueue.filter(item => belongsToContext(item, context)).modify({ attempts: 0 });
      }
      const items = await pendingFor(context);

      for (const item of items) {
        if (getSyncContext() !== context || item.attempts>=MAX_ATTEMPTS) break;
        let result: PushResult;
        try {
          result = await pushItem(item, () => getSyncContext() === context);
        } catch (err: unknown) {
          // Unexpected client-side error while building/sending — treat as a
          // server-style failure so it eventually parks rather than looping.
          const message = getErrorMessage(err) || 'Replay error';
          await updateSyncAttempt(item.id, message);
          set({ lastError: message });
          failed++;
          break;
        }

        if (result === 'success') {
          synced++;
        } else if (result === 'retry' || getSyncContext() !== context) {
          // Offline or signed out mid-drain: leave the rest saved without
          // burning attempts. Reconnect or verified sign-in resumes replay.
          break;
        } else {
          await updateSyncAttempt(item.id, result.error);
          set({ lastError: result.error });
          failed++;
          break; // Later operations may depend on this product or stock move.
        }
      }
    } finally {
      try {
        await get().refreshPending();
        set((s) => ({
          isSyncing: false,
          lastSyncedAt: synced > 0 ? new Date() : s.lastSyncedAt,
        }));
      } finally {
        draining = false;
        finish();
      }
    }

    if (getSyncContext() === context && getSyncToken() && !(await pendingFor(context)).length) {
      try { await refreshProducts(context,synced>0||retryParked); } catch (error) { set({lastError:error instanceof Error?error.message:'Device refresh failed'}); }
    }
    return { synced, failed };
  },
}));

/**
 * Dispatch a single queued item to the right API call.
 *
 * NETWORK_ERROR → 'retry' (we're offline again; never burn an attempt for a
 * transport failure, or a few reconnect blips could permanently lose a sale).
 * Any other error → 'failed' (a genuine server rejection that won't fix itself
 * on retry — e.g. a deleted product). Success → 'success'.
 */
async function pushItem(item: SyncQueueItem, isCurrent: () => boolean): Promise<PushResult> {
  const token=getSyncToken(),context=getSyncContext();if(!token||!context||!belongsToContext(item,context)||!item.context)return 'retry';
  const data=item.data as any;
  const options={token,isCurrent};
  const headers={'X-Shop-Id':item.context.shopId};
  let result: {data?:any;error?:string;status?:number};
  if(item.table==='sales' && item.action==='create') {
    result=await api.createSale(data,{shopId:item.context.shopId,...options});
    if(result.data?.id) {
      if(!Array.isArray(result.data.stockUpdates))throw new Error('The server did not confirm updated stock. Keep this sale saved and retry.');
      await acknowledge(item.id,result.data,result.data.stockUpdates);return 'success';
    }
  } else if(item.table==='products' && item.action==='create') {
    if(data.captureId){const {ensureCapture}=await import('@/offline/captures');await ensureCapture(data.captureId,context);}
    result=await api.request('/api/products',{method:'POST',headers,body:JSON.stringify(data)},options);
    if(result.data?.id){await acknowledge(item.id,result.data,[result.data]);return 'success';}
  } else if(item.table==='products' && item.action==='update') {
    if(data.updates.captureId){const {ensureCapture}=await import('@/offline/captures');await ensureCapture(data.updates.captureId,context);}
    const {id,...payload}=data;
    result=await api.request('/api/offline/products/'+encodeURIComponent(id),{method:'PATCH',headers,body:JSON.stringify(payload)},options);
    if(result.data?.id){await acknowledge(item.id,result.data,[result.data]);return 'success';}
  } else if(item.table==='stock' && item.action==='create') {
    const {kind,...payload}=data;
    result=await api.request('/api/stock/'+kind,{method:'POST',headers,body:JSON.stringify(payload)},options);
    if(result.data){const products:Product[]=Array.isArray(result.data)?result.data.map((r:any)=>r.product):[result.data.product];if(products.some(p=>!p?.id))throw new Error('The server did not confirm this stock change.');await acknowledge(item.id,result.data,products);return 'success';}
  } else {return {error:`No sync handler for ${item.table}/${item.action}`};}
  if(result.error===NETWORK_ERROR || (result.status && result.status>=500)){await db.syncQueue.update(item.id,{error:result.error||'The server is unavailable. This change remains saved on the device.'});return 'retry';}
  if(result.status===401){void import('@/stores/authStore').then(({useAuthStore})=>waitForSyncDrain().then(()=>useAuthStore.getState().loadUser()));return 'retry';}
  if(result.status)await db.syncQueue.update(item.id,{errorStatus:result.status});
  return {error:result.error || 'The server could not confirm this saved change'};
}

/** Re-export so callers don't reach past the store. */
export { MAX_ATTEMPTS };
