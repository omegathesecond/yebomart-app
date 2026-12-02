import { render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi, beforeEach } from 'vitest';
const mocks = vi.hoisted(() => ({ loadUser: vi.fn(), exchange: vi.fn(), handle: vi.fn(), clear: vi.fn(), reset: vi.fn() }));
vi.mock('@/stores/authStore', () => ({ useAuthStore: Object.assign(vi.fn(() => ({ loadUser: mocks.loadUser, exchangeYeboidToken: mocks.exchange, shop: null, isAuthenticated: false })), { getState: () => ({}) }) }));
vi.mock('@/lib/yeboid', () => ({ handleCallback: mocks.handle, consumeReturnTo: () => '/', consumeBootstrap: () => undefined }));
vi.mock('@/stores/inventoryStore', () => ({ useInventoryStore: (selector: any) => selector({ clearAll: mocks.clear }) }));
vi.mock('@/stores/cartStore', () => ({ useCartStore: (selector: any) => selector({ clear: mocks.clear }) }));
vi.mock('@/stores/syncStore', () => ({ useSyncStore: { getState: () => ({ refreshPending: vi.fn(), replay: vi.fn() }) } }));
vi.mock('@/stores/billingStore', () => ({ useBillingStore: { getState: () => ({ reset: mocks.reset }) } }));
vi.mock('@/components/layout/Layout', () => ({ Layout: () => null }));
vi.mock('@/components/InitialSync', () => ({ InitialSync: () => null }));
vi.mock('@/restaurant/Workspace', () => ({ WorkspaceMore: () => null, WorkspaceSettings: () => null }));
vi.mock('@/restaurant/Overview', () => ({ Overview: () => null }));
vi.mock('@/restaurant/Setup', () => ({ RestaurantSetup: () => null }));
vi.mock('@/restaurant/Kitchen', () => ({ RestaurantKitchen: () => null }));
vi.mock('@/restaurant/Reports', () => ({ RestaurantReports: () => null }));
vi.mock('@/restaurant/PublicMenu', () => ({ RestaurantWebsite: () => null, RestaurantOrderStatus: () => null }));
import App from '../App';
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  window.history.replaceState({}, '', '/auth/callback?code=qa-code&state=qa-state');
  localStorage.setItem('yebomart.codeVerifier', 'pending-verifier');
  localStorage.setItem('yebomart.oauthState', 'qa-state');
  mocks.loadUser.mockImplementation(() => { localStorage.removeItem('yebomart.codeVerifier'); localStorage.removeItem('yebomart.oauthState'); });
  mocks.handle.mockImplementation(async () => {
    if (!localStorage.getItem('yebomart.codeVerifier')) throw new Error('Sign-in session erased');
    return { access_token: 'qa-token' };
  });
  mocks.exchange.mockResolvedValue({ success: false, error: 'Stopped after the test exchange' });
});
it('preserves pending PKCE state while the owner callback exchanges its code', async () => {
  render(<App />);
  await screen.findByText('Stopped after the test exchange');
  expect(mocks.loadUser).not.toHaveBeenCalled();
  expect(mocks.handle).toHaveBeenCalledWith('qa-code', 'qa-state');
  expect(mocks.exchange).toHaveBeenCalledWith('qa-token', undefined);
});
it('keeps normal session hydration on the login route', async () => {
  window.history.replaceState({}, '', '/login');
  render(<App />);
  await waitFor(() => expect(mocks.loadUser).toHaveBeenCalledOnce());
});
