import { savedSession, profileFromGrant, prepareDeviceSession } from '@/offline/session';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { User, Shop, Subscription } from '@/types';
import api, { NETWORK_ERROR } from '@/api/client';
import { useDeviceStore } from '@/offline/state';
import { credentialSnapshot, getSyncContext, usingOfflineLease, setSyncContext, verifiedOwnerId } from '@/lib/outboxContext';
import { useSyncStore, waitForSyncDrain } from '@/stores/syncStore';
import { clearDatabase } from '@/lib/db';
import { useLocaleStore } from '@/stores/localeStore';
import { setCurrencyConfig } from '@/types';
import * as yeboid from '@/lib/yeboid';
import type { ShopBootstrap } from '@/lib/yeboid';

// Sync currency/locale from shop's country
function syncShopLocale(shop: Shop | null) {
  if (shop?.countryCode) {
    useLocaleStore.getState().setCountry(shop.countryCode);
    setCurrencyConfig(shop.currencySymbol || 'E', 2);
  }
}

let storeInitialized = false;
let authRevision = 0;
let loggingOut: Promise<void> | null = null;
function currentAuthAttempt(revision: number) {
  const credentials = credentialSnapshot();
  return () => revision === authRevision && credentials === credentialSnapshot();
}
function resumeSync() {
  void useSyncStore.getState().refreshPending();
  void useSyncStore.getState().replay();
}

interface AuthState {
  user: User | null;
  shop: Shop | null;
  subscription: Subscription | null;
  isAuthenticated: boolean;
  isLoading: boolean;

  /** 'owner' when YeboID-authed, 'staff' when PIN-authed, null when signed out. */
  authMode: 'owner' | 'staff' | null;

  /** Owner sign-in: full-page redirect to YeboID. Optionally stashes bootstrap fields for a first-time signup. */
  signInWithYeboID: (bootstrap?: ShopBootstrap) => Promise<void>;

  /**
   * Owner callback handler: takes the YeboID access_token (already obtained
   * by the AuthCallback page via PKCE code → token exchange) and hands it to
   * yebomart-api which looks up / creates the Shop keyed on the YeboID `sub`.
   */
  exchangeYeboidToken: (
    accessToken: string,
    bootstrap?: ShopBootstrap,
  ) => Promise<{ success: boolean; isNewShop?: boolean; error?: string }>;

  /** Staff PIN login (cashier signing in on a shop's POS device). */
  staffLogin: (phone: string, pin: string) => Promise<boolean>;

  logout: () => Promise<void>;
  loadUser: (background?: boolean) => Promise<void>;
  updateShop: (updates: Partial<Shop>) => Promise<{ success: boolean; error?: string }>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => {
      if (!storeInitialized) {
        storeInitialized = true;
        api.setSessionExpiredCallback(() => {
          console.log('[AuthStore] Session expired callback triggered');
          get().logout();
        });
      }

      return {
        user: null,
        shop: null,
        subscription: null,
        isAuthenticated: false,
        isLoading: true,
        authMode: null,

        signInWithYeboID: async (bootstrap) => {
          await yeboid.initiateLogin({ bootstrap });
        },

        exchangeYeboidToken: async (accessToken, bootstrap) => {
          await loggingOut;
          // The callback stored this token before handing it to us. A newer
          // sign-in in another tab must not be paired with this old identity.
          if (localStorage.getItem('yebomart_staff_token') ||
            localStorage.getItem('yebomart.accessToken') !== accessToken) {
            return { success: false, error: 'Sign-in was cancelled' };
          }
          const revision = ++authRevision;
          const isCurrent = currentAuthAttempt(revision);
          setSyncContext(null);
          const { data, error } = await api.exchangeYeboid(accessToken, bootstrap);
          if (!isCurrent()) return { success: false, error: 'Sign-in was cancelled' };
          if (error || !data) {
            return { success: false, error: error ?? 'Sign-in failed' };
          }
          // Hydrate the same authoritative profile used on reload, including
          // owner identity, currency and VAT before the till becomes usable.
          const profile = await api.getMe(accessToken);
          if (!isCurrent()) return { success: false, error: 'Sign-in was cancelled' };
          if (profile.error || !profile.data || profile.data.shop.id !== data.shop.id) {
            return { success: false, error: profile.error || 'Could not load your business profile. Please sign in again.' };
          }
          setSyncContext({ principalId: verifiedOwnerId(accessToken), mode: 'owner', shopId: profile.data.shop.id }, accessToken);
          set({ user: profile.data.user, shop: profile.data.shop, subscription: profile.data.subscription,
            isAuthenticated: true, isLoading: false, authMode: 'owner' });
          syncShopLocale(profile.data.shop);
          await prepareDeviceSession(accessToken);
          resumeSync();
          return { success: true, isNewShop: data.isNewShop };
        },

        staffLogin: async (phone, pin) => {
          try {
            await loggingOut;
            const revision = ++authRevision;
            const isCurrent = currentAuthAttempt(revision);
            setSyncContext(null);
            const { data, error } = await api.staffLogin(phone, pin, isCurrent);
            if (revision !== authRevision || (error && !isCurrent())) return false;
            if (error || !data) throw new Error(error || 'Sign-in returned no account.');
            if (localStorage.getItem('yebomart_staff_token') !== data.token ||
              localStorage.getItem('yebomart.accessToken')) return false;

            setSyncContext({ principalId: data.user.id, mode: 'staff', shopId: data.shop.id }, data.token);
            set({
              user: data.user,
              shop: data.shop,
              isAuthenticated: true,
              isLoading: false,
              authMode: 'staff',
            });
            syncShopLocale(data.shop);
            await prepareDeviceSession(data.token);
            resumeSync();
            return true;
          } catch (err) {
            console.error('Staff login failed:', err);
            throw err;
          }
        },

        logout: async () => {
          if (loggingOut) return loggingOut;
          // Close the gate synchronously before clearing credentials. Already
          // sent requests may acknowledge; no further queued request may start.
          ++authRevision;
          setSyncContext(null);
          api.clearAllTokens();
          useSyncStore.setState({ pendingCount: 0, lastSyncedAt: null });
          set({ user: null, shop: null, subscription: null,
            isAuthenticated: false, authMode: null, isLoading: false });
          loggingOut = (async () => {
            const [{useCartStore},{useInventoryStore}]=await Promise.all([import('./cartStore'),import('./inventoryStore')]);
            useCartStore.getState().clear();useInventoryStore.getState().clearAll();
            useDeviceStore.setState({ready:false,lastSyncedAt:null,connectionError:null,photoError:null,photosPending:0});
            await waitForSyncDrain();
            await clearDatabase();
          })();
          try { await loggingOut; } finally { loggingOut = null; }
        },

        loadUser: async (background = false) => {
          await loggingOut;
          const revision = ++authRevision;
          let isCurrent = () => revision === authRevision;
          try {
            const keepScreen=background&&get().isAuthenticated&&!!getSyncContext();
            if(!keepScreen){setSyncContext(null);useSyncStore.setState({pendingCount:0});set({isLoading:true});}

            if (!navigator.onLine) {
              const grant = await savedSession();
              if (revision !== authRevision) return;
              const profile = profileFromGrant(grant);
              setSyncContext({ principalId:grant.principalId,shopId:grant.shopId,mode:grant.mode },undefined,true,grant.exp*1000);
              set({ ...profile, isAuthenticated:true,isLoading:false,authMode:grant.mode });
              syncShopLocale(profile.shop);resumeSync();
              return;
            }
            const staffToken = localStorage.getItem('yebomart_staff_token');
            const yeboidToken = staffToken ? null : localStorage.getItem('yebomart.accessToken') || await yeboid.getAccessToken();
            if (revision !== authRevision) return;
            if (localStorage.getItem('yebomart_staff_token') !== staffToken ||
              (!staffToken && localStorage.getItem('yebomart.accessToken') !== yeboidToken)) {
              set({ user: null, shop: null, subscription: null,
                isAuthenticated: false, authMode: null, isLoading: false });
              return;
            }
            isCurrent = currentAuthAttempt(revision);
            const hasToken = !!staffToken || !!yeboidToken;

            if (!hasToken) {
              await get().logout();
              return;
            }

            let response = await api.getMe(staffToken || yeboidToken!);
            if(response.status===401&&!staffToken&&revision===authRevision){
              const fresh=await yeboid.getAccessToken();
              if(fresh&&fresh!==yeboidToken){await get().loadUser(background);return;}
            }
            const {data,error}=response;
            if (revision !== authRevision) return;
            if (!isCurrent()) {
              // Another tab installed credentials while /me was in flight.
              // Do not attribute its credentials to this response's identity,
              // or log out and erase that tab's new session.
              set({ user: null, shop: null, subscription: null,
                isAuthenticated: false, authMode: null, isLoading: false });
              return;
            }
            if (error || !data) {
              if (error === NETWORK_ERROR || response.status!==undefined&&response.status>=500) {
                if(background&&getSyncContext()&&usingOfflineLease()){useDeviceStore.setState({connectionError:'Connection unavailable. Working from this device’s saved data.'});return;}
                const grant = await savedSession();
                if (!isCurrent()) return;
                const profile=profileFromGrant(grant);
                setSyncContext({principalId:grant.principalId,shopId:grant.shopId,mode:grant.mode},undefined,true,grant.exp*1000);
                set({...profile,isAuthenticated:true,isLoading:false,authMode:grant.mode});
                syncShopLocale(profile.shop);
                useDeviceStore.setState({connectionError:'Connection unavailable. Working from this device’s saved data.'});resumeSync();
                return;
              }
              await get().logout(); return;
            }

            setSyncContext({ principalId: staffToken ? data.user.id : verifiedOwnerId(yeboidToken!),
              mode: staffToken ? 'staff' : 'owner', shopId: data.shop.id }, staffToken || yeboidToken!);
            set({
              user: data.user,
              shop: data.shop,
              subscription: data.subscription,
              isAuthenticated: true,
              isLoading: false,
              authMode: staffToken ? 'staff' : 'owner',
            });
            syncShopLocale(data.shop);
            await prepareDeviceSession(staffToken || yeboidToken!);
            resumeSync();
          } catch (err) {
            console.error('Failed to load user:', err);
            if (isCurrent()) await get().logout();
          }
        },

        updateShop: async (updates: Partial<Shop>) => {
          const { shop } = get();
          if (!shop) return { success: false, error: 'No active shop' };

          // Persist to the API. Only on a real 2xx do we mutate local state —
          // never show success for a write that didn't reach the server.
          const { data, error } = await api.updateShop(shop.id, {
            name: updates.name,
            ownerName: updates.ownerName,
            assistantName: updates.assistantName,
            address: updates.address,
          });
          if (error || !data) {
            return { success: false, error: error ?? 'Failed to save shop settings' };
          }

          // Replace with the authoritative server record (it may derive fields
          // like currency from businessType/country).
          set({ shop: { ...shop, ...data } as Shop });
          syncShopLocale(get().shop);
          return { success: true };
        },
      };
    },
    {
      name: 'yebomart-auth',
      partialize: (state) => ({
        isAuthenticated: state.isAuthenticated,
        shop: state.shop,
        authMode: state.authMode,
      }),
    },
  ),
);

// Other tabs share credentials, but cannot update this tab's verified identity.
// Invalidate locally without clearing the other tab's newly installed tokens.
window.addEventListener('storage', (event) => {
  if (event.key === null || ['yebomart_staff_token', 'yebomart.accessToken'].includes(event.key)) {
    ++authRevision;
    setSyncContext(null);
    useSyncStore.setState({ pendingCount: 0 });
    useAuthStore.setState({
      user: null, shop: null, subscription: null,
      isAuthenticated: false, authMode: null, isLoading: false,
    });
  }
});
