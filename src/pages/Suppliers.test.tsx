import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('@/api/client', () => ({ api: { getSuppliers: vi.fn(), getSupplier: vi.fn(), setSupplierProducts: vi.fn() } }));
vi.mock('@/stores/inventoryStore', () => ({ useInventoryStore: () => ({ products: [{ id: 'p1', name: 'Tea' }, { id: 'p2', name: 'Coffee' }] }) }));
import { api } from '@/api/client';
import { Suppliers } from './Suppliers';

const getSupplier = vi.mocked(api.getSupplier);
const setProducts = vi.mocked(api.setSupplierProducts);
const suppliers = [{ id: 's1', name: 'First' }, { id: 's2', name: 'Second' }];
const loaded = (ids: string[]) => ({ data: { products: ids.map(productId => ({ productId })) } }) as Awaited<ReturnType<typeof api.getSupplier>>;

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.getSuppliers).mockResolvedValue({ data: suppliers } as Awaited<ReturnType<typeof api.getSuppliers>>);
});

async function open(index = 0) {
  render(<Suppliers />);
  const buttons = await screen.findAllByTitle('Manage Products');
  fireEvent.click(buttons[index]);
}

describe('supplier product assignments', () => {
  it('blocks saving after a failed load and retries with existing assignments intact', async () => {
    getSupplier.mockResolvedValueOnce({ error: 'Network failed' }).mockResolvedValueOnce(loaded(['p1']));
    setProducts.mockResolvedValue({ data: {} } as Awaited<ReturnType<typeof api.setSupplierProducts>>);
    await open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Network failed');
    expect(screen.getByRole('button', { name: 'Save Products' })).toBeDisabled();
    expect(setProducts).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('1 product selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save Products' }));
    await waitFor(() => expect(setProducts).toHaveBeenCalledWith('s1', ['p1']));
  });

  it('does not replace assignments when the response omits the products list', async () => {
    getSupplier.mockResolvedValueOnce({ data: {} } as Awaited<ReturnType<typeof api.getSupplier>>);
    await open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Supplier products were missing from the response.');
    expect(screen.getByRole('button', { name: 'Save Products' })).toBeDisabled();
    expect(setProducts).not.toHaveBeenCalled();
  });

  it('ignores a late response from a previously opened supplier', async () => {
    let resolveFirst!: (value: Awaited<ReturnType<typeof api.getSupplier>>) => void;
    getSupplier.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; })).mockResolvedValueOnce(loaded(['p2']));
    setProducts.mockResolvedValue({ data: {} } as Awaited<ReturnType<typeof api.setSupplierProducts>>);
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getAllByTitle('Manage Products')[1]);
    expect(await screen.findByText('1 product selected')).toBeInTheDocument();
    resolveFirst(loaded(['p1']));
    await waitFor(() => expect(within(screen.getByRole('dialog')).getByText('Products from Second')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Save Products' }));
    await waitFor(() => expect(setProducts).toHaveBeenCalledWith('s2', ['p2']));
  });

  it('shows a save error and keeps the loaded selection available', async () => {
    getSupplier.mockResolvedValue(loaded(['p1']));
    setProducts.mockResolvedValue({ error: 'Save failed' });
    await open();
    await screen.findByText('1 product selected');
    fireEvent.click(screen.getByRole('button', { name: 'Save Products' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Save failed');
    expect(screen.getByText('1 product selected')).toBeInTheDocument();
  });
});
