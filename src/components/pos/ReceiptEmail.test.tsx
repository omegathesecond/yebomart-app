import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReceiptModal, type ReceiptSale } from './ReceiptModal';
import { Sales } from '@/pages/Sales';

const mocks = vi.hoisted(() => ({ sendReceiptEmail: vi.fn(), loadAll: vi.fn() }));
vi.mock('@/api/client', () => ({ default: { sendReceiptEmail: mocks.sendReceiptEmail } }));
vi.mock('@/stores/authStore', () => ({ useAuthStore: () => ({ shop: { id: 'shop', name: 'Shop' } }) }));
vi.mock('@/stores/inventoryStore', () => ({
  useInventoryStore: (selector?: (state: unknown) => unknown) => {
    const state = { isOnline: true, sales: [historySale], loadAll: mocks.loadAll };
    return selector ? selector(state) : state;
  },
}));

const items = [{ productName: 'Bread', quantity: 1, totalPrice: 10 }];
const receipt: ReceiptSale = { id: 'sale-1', items, subtotal: 10, discount: 0, tax: 0, total: 10, date: new Date(), receiptNumber: 'R-1' };
const historySale = { id: 'sale-1', items, subtotal: 10, discount: 0, tax: 0, totalAmount: 10, createdAt: new Date(), receiptNumber: 'R-1', paymentMethod: 'CASH' };

beforeEach(() => vi.clearAllMocks());

describe.each(['checkout', 'sales history'] as const)('%s receipt email', (entry) => {
  function openForm() {
    if (entry === 'checkout') {
      render(<ReceiptModal isOpen onClose={vi.fn()} sale={receipt} shop={null} />);
      fireEvent.click(screen.getByText('Receipt options'));
    } else {
      render(<MemoryRouter><Sales /></MemoryRouter>);
      fireEvent.click(screen.getByRole('button', { name: /1 item.*R-1/i }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    const input = screen.getByPlaceholderText('customer@example.com');
    fireEvent.change(input, { target: { value: 'buyer@example.com' } });
    return input;
  }

  it('closes the form and reports success only after acceptance', async () => {
    mocks.sendReceiptEmail.mockResolvedValue({ data: { success: true } });
    openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Send Receipt' }));
    await waitFor(() => expect(screen.queryByPlaceholderText('customer@example.com')).not.toBeInTheDocument());
    expect(screen.getAllByText(/Receipt emailed successfully/).length).toBeGreaterThan(0);
    expect(mocks.sendReceiptEmail).toHaveBeenCalledWith(expect.objectContaining({ saleId: 'sale-1', email: 'buyer@example.com' }));
  });

  it.each([
    ['server rejection', 'Delivery provider rejected the receipt'],
    ['network error', 'Network unavailable'],
  ])('preserves the form and reports a %s', async (_case, message) => {
    mocks.sendReceiptEmail.mockResolvedValue({ error: message });
    const input = openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Send Receipt' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(input).toHaveValue('buyer@example.com');
    expect(screen.getByRole('button', { name: 'Send Receipt' })).toBeEnabled();
    expect(screen.queryByText(/Receipt emailed successfully/)).not.toBeInTheDocument();
  });

  it('does not report success when acceptance is missing', async () => {
    mocks.sendReceiptEmail.mockResolvedValue({ data: {} });
    const input = openForm();
    fireEvent.click(screen.getByRole('button', { name: 'Send Receipt' }));
    expect(await screen.findByText('Receipt delivery was not confirmed. Please try again.')).toBeInTheDocument();
    expect(input).toHaveValue('buyer@example.com');
    expect(screen.queryByText(/Receipt emailed successfully/)).not.toBeInTheDocument();
  });
});
