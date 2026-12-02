import { afterEach, it, expect, vi } from 'vitest';
vi.mock('@/lib/yeboid', () => ({ getAccessToken: vi.fn().mockResolvedValue(null) }));
import api from './client';
afterEach(() => vi.unstubAllGlobals());
const shop = { id: 'shop-1', ownerName: 'Owner', ownerPhone: '+26878422613', countryCode: 'SZ', currency: 'SZL', taxRate: 15 };
function reply(data: unknown) { vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ success: true, data }), { status: 200 }))); }
it('hydrates a usable owner identity and actual tax settings from the API owner profile', async () => {
  reply({ shop, role: 'OWNER' });
  const r = await api.getMe('test-token');
  expect(r.data?.user).toMatchObject({ id: 'shop-1', role: 'owner', name: 'Owner' });
  expect(r.data?.shop.taxRate).toBe(15);
});
it('keeps staff identity and permissions while normalizing the server role', async () => {
  reply({ shop, user: { id: 'staff-1', name: 'Manager', role: 'MANAGER', canDiscount: true } });
  const r = await api.getMe('test-token');
  expect(r.data?.user).toMatchObject({ id: 'staff-1', role: 'manager', canDiscount: true, shopId: 'shop-1' });
});
it('fails explicitly on a successful response without an authenticated actor', async () => {
  reply({ shop });
  expect((await api.getMe('test-token')).error).toMatch(/incomplete/);
});
