import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, it, expect, vi } from 'vitest';
const m = vi.hoisted(() => ({ load: vi.fn(), receive: vi.fn(), reorder: vi.fn(), adjust: vi.fn(), history: vi.fn() }));
const secondProduct = { id: 'p2', name: 'Bread', quantity: 8, reorderAt: 2, costPrice: 3, sellPrice: 7, unit: 'each', trackStock: true };
const shop = { id: 's1', currency: 'SZL' };
const product = { id: 'p1', name: 'Milk', quantity: 10, reorderAt: 5, costPrice: 5, sellPrice: 15, unit: 'each', trackStock: true };
vi.mock('@/stores/authStore', () => ({ useAuthStore: () => ({ shop }) }));
vi.mock('@/stores/inventoryStore', () => ({ useInventoryStore: () => ({ products: [product, secondProduct], stockLogs: [{ id: 'cached', productId: 'p1', note: 'Cached movement', type: 'receive', quantity: 1, previousQty: 0, newQty: 1, createdAt: new Date().toISOString() }], loadAll: m.load, receiveStock: m.receive }) }));
vi.mock('@/api/client', () => ({ default: { getReorderSuggestions: m.reorder, adjustStock: m.adjust, getStockLogs: m.history } }));
import { Stock } from './Stock';
beforeEach(() => { vi.clearAllMocks(); m.reorder.mockResolvedValue({ data: { items: [] } }); m.receive.mockResolvedValue(undefined); m.load.mockResolvedValue(undefined); });
const renderDraft = (mode: 'receive' | 'adjust') => render(<MemoryRouter initialEntries={[{ pathname: '/stock', state: { [mode === 'receive' ? 'openReceive' : 'openAdjust']: true, stockDraft: { productId: 'p1', quantity: 5, costPrice: 6, direction: 'remove', note: 'QA count' } } }]}><Stock /></MemoryRouter>);
it('keeps a rejected AI-prepared adjustment in review and shows the actual error', async () => {
  m.adjust.mockResolvedValue({ error: 'Stock changed; count again.' });
  renderDraft('adjust');
  const actions = await screen.findAllByRole('button', { name: 'Remove Stock', exact: true });
  fireEvent.click(actions[actions.length - 1]);
  expect(await screen.findByText('Stock changed; count again.')).toBeInTheDocument();
  expect(screen.queryByText('Stock received successfully!')).toBeNull();
  expect(screen.getAllByRole('button', { name: 'Remove Stock', exact: true }).length).toBeGreaterThan(0);
});
it('does not apply a receipt until review is confirmed and refreshes reorder evidence afterward', async () => {
  renderDraft('receive');
  await waitFor(() => expect(m.reorder).toHaveBeenCalledOnce());
  expect(m.receive).not.toHaveBeenCalled();
  const buttons = screen.getAllByRole('button', { name: 'Receive Stock', exact: true });
  fireEvent.click(buttons[buttons.length - 1]);
  await waitFor(() => expect(m.receive).toHaveBeenCalledWith('p1', 5, 'QA count', 6));
  await waitFor(() => expect(m.reorder).toHaveBeenCalledTimes(2));
});

const renderStock = () => render(<MemoryRouter><Stock /></MemoryRouter>);
const openProduct = (name: string) => fireEvent.click(within(screen.getByRole('table')).getByText(name));
const log = (productId: string, note: string) => ({ id: note, productId, note, type: 'receive', quantity: 1, previousQty: 0, newQty: 1, createdAt: new Date().toISOString() });

it.each(['Network unavailable', 'Server error'])('shows %s and retries without showing cached or empty history', async (error) => {
  m.history.mockResolvedValueOnce({ error }).mockResolvedValueOnce({ data: [log('p1', 'Fresh movement')] });
  renderStock();
  openProduct('Milk');
  const dialog = screen.getByRole('dialog');
  expect(await within(dialog).findByRole('alert')).toHaveTextContent(error);
  expect(within(dialog).queryByText('No history yet')).toBeNull();
  expect(within(dialog).queryByText('Cached movement')).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Retry' }));
  expect(await within(dialog).findByText('Fresh movement')).toBeInTheDocument();
  expect(m.history).toHaveBeenCalledTimes(2);
});

it('distinguishes a successful empty history from failure', async () => {
  m.history.mockResolvedValueOnce({ data: [] });
  renderStock();
  openProduct('Milk');
  expect(await within(screen.getByRole('dialog')).findByText('No history yet')).toBeInTheDocument();
});

it('ignores late responses after changing products or closing the modal', async () => {
  let resolveFirst!: (value: unknown) => void;
  let resolveSecond!: (value: unknown) => void;
  m.history.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve; }))
    .mockResolvedValueOnce({ data: [] });
  renderStock();
  openProduct('Milk');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  openProduct('Bread');
  await act(async () => { resolveSecond({ data: [log('p2', 'Bread movement')] }); });
  expect(within(screen.getByRole('dialog')).getByText('Bread movement')).toBeInTheDocument();
  await act(async () => { resolveFirst({ data: [log('p1', 'Late milk movement')] }); });
  expect(within(screen.getByRole('dialog')).queryByText('Late milk movement')).toBeNull();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Close' }));
  openProduct('Milk');
  expect(await within(screen.getByRole('dialog')).findByText('No history yet')).toBeInTheDocument();
  expect(within(screen.getByRole('dialog')).queryByText('Bread movement')).toBeNull();
});

it('surfaces a thrown request failure', async () => {
  m.history.mockRejectedValueOnce(new Error('Connection lost'));
  renderStock();
  openProduct('Milk');
  expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('Connection lost');
});
