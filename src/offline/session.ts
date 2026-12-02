import {normalizeProfile} from '@/lib/shopProfile';
import { db } from '@/lib/db';
import type { Shop, User, Subscription, SyncContext } from '@/types';
import type { Workspace } from '@/restaurant/api';
import { credentialSnapshot, getSyncContext, verifiedOwnerId } from '@/lib/outboxContext';
import api from '@/api/client';
import { useDeviceStore } from './state';
export interface DeviceGrant {
  iss:string; aud:string; exp:number; iat:number;
  profile:{shop:Shop;user?:User;role?:string;subscription?:Subscription};
  workspace:Workspace; principalId:string;shopId:string;mode:SyncContext['mode'];
}
async function fingerprint() {return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(credentialSnapshot())))].map(n=>n.toString(16).padStart(2,'0')).join('');}
function bytes(value:string) {return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}
export async function verifyGrant(grant:string,publicKey:JsonWebKey):Promise<DeviceGrant> {
  const [header,payload,signature,...rest]=grant.split('.');
  if(rest.length || !signature || JSON.parse(new TextDecoder().decode(bytes(header))).alg!=='ES256')throw new Error('This device’s saved session is invalid. Sign in online.');
  const key=await crypto.subtle.importKey('jwk',publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes(signature),new TextEncoder().encode(header+'.'+payload)))throw new Error('The saved session could not be verified. Sign in online.');
  const value=JSON.parse(new TextDecoder().decode(bytes(payload))) as DeviceGrant;
  const now=Date.now()/1000;
  if(value.iss!=='yebomart'||value.aud!=='yebomart-device'||!value.exp||value.exp<=now||value.iat>now+60||value.exp-value.iat>8*3600+5||value.profile?.shop?.id!==value.shopId||!['owner','staff'].includes(value.mode))
    throw new Error('The device session has expired. Connect and sign in again; saved work stays on this device.');
  return value;
}
export function profileFromGrant(value:DeviceGrant) {
  return normalizeProfile(value.profile);
}
export async function rememberSession(token:string) {
  const initial=await fingerprint();
  const result=await api.request<{grant:string;publicKey:JsonWebKey}>('/api/offline/session',{}, {token});
  if(!result.data)throw new Error(result.error || 'Could not prepare this device for offline work.');
  const value=await verifyGrant(result.data.grant,result.data.publicKey);
  const context=getSyncContext();
  if(initial!==await fingerprint()||!context||context.principalId!==value.principalId||context.shopId!==value.shopId)throw new Error('The signed-in shop changed. Offline preparation was cancelled.');
  await db.deviceSessions.put({fingerprint:initial,...result.data,savedAt:Date.now()});
  return value;
}
export async function savedSession() {
  const stored=await db.deviceSessions.get(await fingerprint());if(!stored)throw new Error('Connect once to prepare this POS device for offline use.');
  const value=await verifyGrant(stored.grant,stored.publicKey);
  const raw=JSON.parse(credentialSnapshot()) as [string|null,string|null];
  if(value.mode==='staff' ? !raw[0] || value.profile.user?.id!==value.principalId : !!raw[0] || !raw[1] || verifiedOwnerId(raw[1])!==value.principalId)
    throw new Error('The saved session belongs to a different sign-in.');
  return value;
}
export async function deviceWorkspace():Promise<Workspace> {return (await savedSession()).workspace;}
export async function prepareDeviceSession(token:string) {
  try { await rememberSession(token); }
  catch(error){ useDeviceStore.setState({connectionError:error instanceof Error?error.message:'Offline setup failed.'}); }
}
