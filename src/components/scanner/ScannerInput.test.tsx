import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { ScannerInput } from './ScannerInput';

it('keeps leading zeros and counts repeated physical triggers separately', () => {
  const scan = vi.fn(); render(<ScannerInput onScan={scan} />);
  const field = screen.getByLabelText('Scanner barcode');
  for (const suffix of ['Enter', 'Tab']) {
    fireEvent.change(field, { target: { value: '001234567890' } });
    fireEvent.keyDown(field, { key: suffix });
  }
  expect(scan.mock.calls).toEqual([['001234567890'], ['001234567890']]);
  expect(field).toHaveValue('');
  expect(screen.getByRole('status')).toHaveTextContent('Received: 001234567890');
});
it('receives a rapid keyboard burst while a till button has focus and consumes its suffix', () => {
  const scan = vi.fn(); render(<><ScannerInput onScan={scan} /><button>Cash</button></>);
  const cash = screen.getByText('Cash'); cash.focus();
  for (const key of '6001234') fireEvent.keyDown(cash, { key });
  expect(fireEvent.keyDown(cash, { key: 'Enter' })).toBe(false);
  expect(scan).toHaveBeenCalledWith('6001234');
});
it('does not intercept cash, customer or product inputs', () => {
  const scan = vi.fn(); render(<><ScannerInput onScan={scan} /><input aria-label="Cash amount" /></>);
  const amount = screen.getByLabelText('Cash amount');
  for (const key of '12345') fireEvent.keyDown(amount, { key });
  fireEvent.keyDown(amount, { key: 'Enter' }); expect(scan).not.toHaveBeenCalled();
});
it('stops scanning during payment/receipt dialogs and when disabled', () => {
  const scan = vi.fn(); const { rerender } = render(<><ScannerInput onScan={scan} /><div className="modal-backdrop" /></>);
  for (const key of '12345') fireEvent.keyDown(document.body, { key }); fireEvent.keyDown(document.body, { key: 'Enter' });
  expect(scan).not.toHaveBeenCalled();
  rerender(<ScannerInput onScan={scan} enabled={false} />);
  expect(screen.getByLabelText('Scanner barcode')).toBeDisabled();
});
it('drops stale partial scans and never submits a wrapping product form', () => {
  const scan = vi.fn(), submit = vi.fn();
  render(<form onSubmit={submit}><ScannerInput onScan={scan} /></form>);
  const field = screen.getByLabelText('Scanner barcode');
  fireEvent.change(field, { target: { value: 'ABC-001' } }); fireEvent.keyDown(field, { key: 'Enter' });
  expect(submit).not.toHaveBeenCalled(); expect(scan).toHaveBeenCalledWith('ABC-001');
});

it('can type a barcode without losing its value or submitting the product form', () => {
  const scan = vi.fn(), submit = vi.fn();
  render(<form onSubmit={submit}><ScannerInput onScan={scan} /><input aria-label="Product name" /></form>);
  const barcode = screen.getByLabelText('Scanner barcode');
  fireEvent.change(barcode, { target: { value: '001ABC' } });
  fireEvent.click(screen.getByRole('button', { name: 'Type barcode' }));
  expect(barcode).toHaveAttribute('inputmode', 'text');
  expect(barcode).toHaveFocus();
  expect(barcode).toHaveValue('001ABC');
  fireEvent.keyDown(barcode, { key: 'Enter' });
  expect(scan).toHaveBeenCalledWith('001ABC');
  expect(submit).not.toHaveBeenCalled();
  const name = screen.getByLabelText('Product name');
  name.focus();
  fireEvent.keyDown(name, { key: 'x' });
  expect(name).toHaveFocus();
  expect(scan).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Use scanner' }));
  expect(barcode).toHaveAttribute('inputmode', 'none');
});

it('does not allow the keyboard mode control to focus a disabled scanner', () => {
  render(<ScannerInput onScan={vi.fn()} enabled={false} />);
  expect(screen.getByRole('button', { name: 'Type barcode' })).toBeDisabled();
});
it('automatically accepts scanner-field input without requiring a suffix or Use code tap',async()=>{
 const scan=vi.fn();render(<ScannerInput onScan={scan}/>);fireEvent.change(screen.getByLabelText('Scanner barcode'),{target:{value:'036000291452'}});await new Promise(resolve=>setTimeout(resolve,180));expect(scan).toHaveBeenCalledExactlyOnceWith('036000291452');expect(screen.getByLabelText('Scanner barcode')).toHaveValue('');
});
it('does not automatically submit manually typed barcode text',async()=>{
 const scan=vi.fn();render(<ScannerInput onScan={scan}/>);fireEvent.click(screen.getByRole('button',{name:'Type barcode'}));fireEvent.change(screen.getByLabelText('Scanner barcode'),{target:{value:'036000291452'}});await new Promise(resolve=>setTimeout(resolve,180));expect(scan).not.toHaveBeenCalled();fireEvent.keyDown(screen.getByLabelText('Scanner barcode'),{key:'Enter'});expect(scan).toHaveBeenCalledOnce();
});
it('accepts a complete GTIN keyboard burst without a suffix while a till button is focused',async()=>{
 const scan=vi.fn();render(<><ScannerInput onScan={scan}/><button>Cash</button></>);const cash=screen.getByRole('button',{name:'Cash'});cash.focus();for(const key of '036000291452')fireEvent.keyDown(cash,{key});await new Promise(resolve=>setTimeout(resolve,180));expect(scan).toHaveBeenCalledExactlyOnceWith('036000291452');expect(fireEvent.keyDown(cash,{key:'Enter'})).toBe(false);expect(scan).toHaveBeenCalledOnce();
});
