import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Modal } from './Modal';
it('keeps the body locked while typing and while another closed modal renders', () => {
  document.body.style.overflow = 'auto';
  const { rerender, unmount } = render(<><Modal isOpen onClose={() => {}}>Cash</Modal><Modal isOpen={false} onClose={() => {}}>Other</Modal></>);
  expect(document.body.style.overflow).toBe('hidden');
  rerender(<><Modal isOpen onClose={() => {}}>Cash changed</Modal><Modal isOpen={false} onClose={() => {}}>Other changed</Modal></>);
  expect(document.body.style.overflow).toBe('hidden');
  unmount();
  expect(document.body.style.overflow).toBe('auto');
  document.body.style.overflow = '';
});
it('keeps nested dialogs locked until both have closed and separates confirmation from scrolling content', () => {
  const { rerender, unmount } = render(<><Modal isOpen onClose={vi.fn()} footer={<button>Confirm</button>}>Body</Modal><Modal isOpen onClose={vi.fn()}>Nested</Modal></>);
  expect(screen.getByText('Confirm').parentElement).not.toBe(screen.getByText('Body').parentElement);
  rerender(<><Modal isOpen onClose={vi.fn()}>Body</Modal><Modal isOpen={false} onClose={vi.fn()}>Nested</Modal></>);
  expect(document.body.style.overflow).toBe('hidden');
  unmount();
  expect(document.body.style.overflow).toBe('');
});
it('Escape closes only the top dialog', () => {
  const closeOuter = vi.fn(), closeInner = vi.fn();
  render(<><Modal isOpen onClose={closeOuter}>Outer</Modal><Modal isOpen onClose={closeInner}>Inner</Modal></>);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(closeInner).toHaveBeenCalledOnce();
  expect(closeOuter).not.toHaveBeenCalled();
});
