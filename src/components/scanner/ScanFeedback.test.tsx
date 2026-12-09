import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ScanFeedback, useScanFeedback } from './ScanFeedback';
import type { Product } from '@/types';
afterEach(() => vi.useRealTimers());
it('confirms rapid scans and keeps the last product ready for the continuous photo stage', () => {
  vi.useFakeTimers();
  let confirm!: ReturnType<typeof useScanFeedback>['confirmAdded'];
  function Harness() { const state = useScanFeedback(); confirm = state.confirmAdded; return <ScanFeedback scan={state.scan} />; }
  render(<Harness />);
  const status = screen.getByRole('status');
  act(() => { for (let count = 1; count <= 6; count++) confirm({ name: 'QA beverage' } as Product, count); });
  expect(status).toHaveTextContent('Added QA beverage · 6 in cart');
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  act(() => vi.advanceTimersByTime(1801));
  expect(screen.getByRole('status')).toBe(status);
  expect(status).toHaveTextContent('Added QA beverage · 6 in cart');
});
