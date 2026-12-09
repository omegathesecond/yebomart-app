import type { SyncContext, SyncQueueItem } from '@/types';

// Memory only: persisted auth UI state is never proof of a verified session.
let session: SyncContext | null = null;
const contextListeners = new Set<()=>void>();
export function onSyncContextChange(listener:()=>void) {
  contextListeners.add(listener);
  return ()=>{contextListeners.delete(listener);};
}
let verifiedToken: string | null = null;
let offlineLease = false;
let leaseExpiresAt=0;
// Storage events are asynchronous. Check the credential snapshot on every
// access too, so a background tab cannot expose or replay a stale session in
// the interval between another tab signing in and this tab receiving its event.
export const credentialSnapshot = () => JSON.stringify([
  localStorage.getItem('yebomart_staff_token'),
  localStorage.getItem('yebomart.accessToken'),
]);
let credentials: string | null = null;
export function getSyncContext() {
  if (session && (credentials !== credentialSnapshot() || offlineLease&&Date.now()>=leaseExpiresAt)) {
    setSyncContext(null);
  }
  return session;
}
export const getSyncToken = () => getSyncContext() && !offlineLease ? verifiedToken : null;
export const usingOfflineLease = () => offlineLease && !!getSyncContext();
export function setSyncContext(context: SyncContext | null, token?: string, offline = false,expiresAt=0) {
  leaseExpiresAt=expiresAt;
  offlineLease = !!context && offline;
  if (context && (!context.principalId || !context.shopId ||
    !['owner', 'staff'].includes(context.mode))) {
    throw new Error('Missing verified identity or shop for saved sales');
  }
  credentials = context ? credentialSnapshot() : null;
  verifiedToken = context ? token ?? null : null;
  session = context ? Object.freeze(context) : null;
  contextListeners.forEach(listener=>listener());
}
export function belongsToContext(item: SyncQueueItem, context: SyncContext | null) {
  return !!context && item.context?.principalId === context.principalId &&
    item.context?.mode === context.mode && item.context?.shopId === context.shopId;
}

// Call ONLY after the API has accepted this exact owner's token.
export function verifiedOwnerId(token: string): string {
  const payload = token.split('.')[1];
  const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
  if (typeof claims.sub !== 'string' || !claims.sub) throw new Error('Missing verified owner identity');
  return claims.sub;
}
