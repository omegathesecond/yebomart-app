import { useState } from 'react';
import {
  CheckCircleIcon,
  PrinterIcon,
  EnvelopeIcon,
  ChatBubbleLeftRightIcon,
} from '@heroicons/react/24/outline';
import api from '@/api/client';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Toast } from '@/components/ui/Toast';
import { useToast } from '@/components/ui/useToast';
import { formatCurrency, type Shop, type SaleItem } from '@/types';
import { useInventoryStore } from '@/stores/inventoryStore';
import {
  isBluetoothPrintingSupported,
  printReceiptViaBluetooth,
  ThermalPrintError,
} from '@/lib/thermalPrinter';

/**
 * The completed-sale data a receipt is rendered from. Mirrors the shape the
 * cart store's `checkout()` returns, flattened for display (the totals are
 * already computed and the items already carry `productName`/`totalPrice`).
 */
export interface ReceiptSale {
  total: number;
  subtotal: number;
  discount: number;
  tax: number;
  items: Pick<SaleItem, 'productName' | 'quantity' | 'totalPrice'>[];
  id: string;
  receiptNumber?: string;
  date: Date;
  paymentMethod?: string;
  cashReceived?: number;
  changeGiven?: number;
  pendingSync?: boolean;
  /**
   * CREDIT ("on the book" / pay-later) sales only. The customer the sale was
   * booked to, and their outstanding balance AFTER this sale was added to their
   * ledger — the whole point of the slip is that the customer walks away with a
   * record of what they now owe.
   */
  customerName?: string;
  customerBalance?: number;
  /** Retained before checkout clears the attached customer. */
  customerPhone?: string;
}

interface ReceiptModalProps {
  isOpen: boolean;
  onClose: () => void;
  sale: ReceiptSale | null;
  shop: Shop | null;
  /** The attached customer's phone, if any — pre-fills the SMS recipient. */
  customerPhone?: string;
}

/**
 * Sale-complete receipt modal shared by the desktop POS and the mobile,
 * scan-centric POS. Renders the printable receipt (`id="receipt"`, isolated by
 * the global `@media print` rules in index.css), plus print, email, and SMS
 * share actions. The email/SMS sub-modals and their send logic live here so any
 * screen that completes a sale gets receipt sharing for free — no per-page
 * wiring. Email + SMS both need the network, so both are disabled while offline.
 */
export function ReceiptModal({ isOpen, onClose, sale, shop, customerPhone }: ReceiptModalProps) {
  // Self-contained feedback channel for the share actions so neither POS screen
  // has to thread a toast handler in.
  const { toast, showToast, dismissToast } = useToast();
  const isOnline = useInventoryStore((s) => s.isOnline);

  const [showEmailModal, setShowEmailModal] = useState(false);
  const [customerEmail, setCustomerEmail] = useState('');
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [emailSentFor, setEmailSentFor] = useState<string | null>(null);
  const emailSent = !!sale && emailSentFor === sale.id;

  const [showSmsModal, setShowSmsModal] = useState(false);
  const [smsPhone, setSmsPhone] = useState('');
  const [isSendingSms, setIsSendingSms] = useState(false);
  const [smsSentFor, setSmsSentFor] = useState<string | null>(null);
  const smsSent = !!sale && smsSentFor === sale.id;

  const [isPrintingThermal, setIsPrintingThermal] = useState(false);
  // Web Bluetooth is Chromium-only and needs a secure context; on unsupported
  // browsers we hide the thermal button entirely rather than offer a dead one.
  const thermalSupported = isBluetoothPrintingSupported();

  const handlePrint = () => {
    window.print();
  };

  // Print to a paired Bluetooth ESC/POS thermal printer. Failures surface as a
  // toast (no silent fallback); a user-cancelled device chooser stays quiet.
  const handleThermalPrint = async () => {
    if (!sale) return;
    setIsPrintingThermal(true);
    try {
      await printReceiptViaBluetooth(sale, shop);
      showToast('Receipt sent to printer', 'success');
    } catch (err: unknown) {
      if (err instanceof ThermalPrintError && err.cancelled) {
        // User dismissed the printer chooser — nothing to report.
      } else {
        const message =
          err instanceof ThermalPrintError ? err.message : 'Could not print to the Bluetooth printer.';
        showToast(message, 'error');
      }
    }
    setIsPrintingThermal(false);
  };

  const handleSendSms = async () => {
    if (!smsPhone || !sale) return;

    // Light client-side check; the server normalizes + validates authoritatively.
    const cleaned = smsPhone.replace(/[\s\-()]/g, '');
    if (!/^\+?[1-9]\d{6,14}$/.test(cleaned)) {
      showToast('Please enter a valid phone number', 'error');
      return;
    }

    setIsSendingSms(true);
    try {
      await api.sendReceiptSMS({ saleId: sale.id, phone: cleaned });
      setSmsSentFor(sale.id);
      setShowSmsModal(false);
      setSmsPhone('');
      showToast('Receipt sent via SMS', 'success');
    } catch {
      showToast('Failed to send SMS. Please try again.', 'error');
    }
    setIsSendingSms(false);
  };

  const handleSendEmail = async () => {
    if (!customerEmail || !sale) return;

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(customerEmail)) {
      showToast('Please enter a valid email address', 'error');
      return;
    }

    setIsSendingEmail(true);
    try {
      const response = await api.sendReceiptEmail({
        saleId: sale.id,
        email: customerEmail,
        shopName: shop?.name || 'YeboMart',
        receiptNumber: sale.receiptNumber || sale.id.slice(-8).toUpperCase(),
        items: sale.items,
        subtotal: sale.subtotal,
        discount: sale.discount,
        total: sale.total,
        date: sale.date.toISOString(),
      });
      if (response.error || response.data?.success !== true) {
        throw new Error(response.error || 'Receipt delivery was not confirmed. Please try again.');
      }
      setEmailSentFor(sale.id);
      setShowEmailModal(false);
      setCustomerEmail('');
      showToast('Receipt emailed successfully', 'success');
    } catch (error: unknown) {
      showToast(error instanceof Error ? error.message : 'Failed to send email. Please try again.', 'error');
    } finally {
      setIsSendingEmail(false);
    }
  };

  return (
    <>
      {/* Receipt Modal */}
      <Modal isOpen={isOpen} onClose={onClose} title="Sale Complete!" size="md"
        footer={<div className="grid grid-cols-2 gap-3"><Button variant="secondary" size="lg" onClick={handlePrint}><PrinterIcon className="h-5 w-5" />Print</Button><Button size="lg" onClick={onClose}>New sale</Button></div>}
      >
        <div className="space-y-6">
          {/* Receipt Preview */}
          {sale && (
            <div className="bg-cream text-black p-4 rounded-sharp font-mono text-sm print:shadow-none" id="receipt">
              <div className="text-center border-b border-dashed border-line-strong pb-3 mb-3">
                <h3 className="font-bold text-lg">{shop?.name || 'YeboMart'}</h3>
                <p className="text-xs text-mist">{shop?.address || ''}</p>
                <p className="text-xs text-mist">Tel: {shop?.ownerPhone || ''}</p>
              </div>

              <div className="text-xs text-mist mb-3">
                <p>Date: {sale.date.toLocaleDateString()} {sale.date.toLocaleTimeString()}</p>
                <p className="font-bold text-black">Receipt #: {sale.receiptNumber || sale.id.slice(-8).toUpperCase()}</p>
              </div>

              {sale.pendingSync && (
                <div className="mb-3 rounded-sharp bg-brand border border-ink px-2 py-1.5 text-xs text-brick">
                  Saved offline — this sale will sync automatically when you're back online.
                </div>
              )}

              <div className="border-b border-dashed border-line-strong pb-3 mb-3">
                {sale.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between py-1">
                    <span className="flex-1">{item.productName}</span>
                    <span className="w-8 text-center">x{item.quantity}</span>
                    <span className="m w-20 text-right">{formatCurrency(item.totalPrice)}</span>
                  </div>
                ))}
              </div>

              <div className="space-y-1 mb-2">
                <div className="flex justify-between text-sm">
                  <span>Subtotal</span>
                  <span className="m">{formatCurrency(sale.subtotal || sale.total)}</span>
                </div>
                {sale.discount > 0 && (
                  <div className="flex justify-between text-sm text-ok">
                    <span>Discount</span>
                    <span>-{formatCurrency(sale.discount)}</span>
                  </div>
                )}
                {sale.tax > 0 && (
                  <>
                    {/* Net (VAT-exclusive) amount so Net + VAT = TOTAL reconciles
                        on the receipt — required for a compliant VAT receipt,
                        and the only line that differs from the gross subtotal
                        when prices are tax-inclusive. */}
                    <div className="flex justify-between text-sm">
                      <span>Net (excl. VAT)</span>
                      <span className="m">{formatCurrency(sale.total - sale.tax)}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span>VAT ({shop?.taxRate}%{shop?.taxInclusive ? ' incl.' : ''})</span>
                      <span className="m">{formatCurrency(sale.tax)}</span>
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-between font-bold text-lg border-t border-line-strong pt-2">
                <span>TOTAL</span>
                <span className="m">{formatCurrency(sale.total)}</span>
              </div>

              {shop?.taxNumber && (
                <p className="text-xs text-mist mt-2">VAT No: {shop.taxNumber}</p>
              )}

              {/* Cash Payment Details */}
              {sale.paymentMethod === 'cash' && sale.cashReceived && (
                <div className="mt-3 pt-3 border-t border-dashed border-line-strong space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>Cash Received</span>
                    <span className="m">{formatCurrency(sale.cashReceived)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-lg text-ok">
                    <span>CHANGE</span>
                    <span className="m">{formatCurrency(sale.changeGiven || 0)}</span>
                  </div>
                </div>
              )}

              {/* Credit ("on the book") sale: nothing was tendered — the slip is
                  the customer's record of what they now owe. */}
              {sale.paymentMethod === 'credit' && (
                <div className="mt-3 pt-3 border-t border-dashed border-line-strong space-y-1">
                  <div className="text-sm font-bold text-brick">SOLD ON CREDIT (PAY LATER)</div>
                  {sale.customerName && (
                    <div className="flex justify-between text-sm">
                      <span>Customer</span>
                      <span>{sale.customerName}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm">
                    <span>Paid Now</span>
                    <span className="m">{formatCurrency(0)}</span>
                  </div>
                  {typeof sale.customerBalance === 'number' && (
                    <div className="flex justify-between font-bold text-lg text-bad">
                      <span>BALANCE OWING</span>
                      <span className="m">{formatCurrency(sale.customerBalance)}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="text-center mt-4 pt-3 border-t border-dashed border-line-strong">
                <p className="text-xs text-mist">Thank you for shopping with us!</p>
                <p className="text-xs text-mute">Powered by YeboMart</p>
              </div>
            </div>
          )}

          {/* Email / SMS Sent Confirmation */}
          {(emailSent || smsSent) && (
            <div className="flex items-center gap-2 text-ok text-sm bg-ok/10 rounded-sharp px-4 py-2">
              <CheckCircleIcon className="w-5 h-5" />
              {emailSent && smsSent
                ? 'Receipt sent by email and SMS!'
                : emailSent
                  ? 'Receipt emailed successfully!'
                  : 'Receipt sent via SMS!'}
            </div>
          )}

          <details className="border-t border-line pt-3">
            <summary className="cursor-pointer py-3 text-sm font-medium">Receipt options</summary>
          <div className={`grid grid-cols-2 ${thermalSupported ? 'sm:grid-cols-3' : ''} gap-3`}>
            <Button
              variant="secondary"
              size="lg"
              className="w-full"
              onClick={() => {
                setSmsPhone(customerPhone ?? '');
                setShowSmsModal(true);
              }}
              disabled={smsSent || !isOnline}
              title={isOnline ? undefined : 'You need to be online to text a receipt'}
            >
              <ChatBubbleLeftRightIcon className="w-5 h-5" />
              SMS
            </Button>
            <Button
              variant="secondary"
              size="lg"
              className="w-full"
              onClick={() => setShowEmailModal(true)}
              disabled={emailSent || !isOnline}
              title={isOnline ? undefined : 'You need to be online to email a receipt'}
            >
              <EnvelopeIcon className="w-5 h-5" />
              Email
            </Button>
            {/* Bluetooth thermal printing — only shown where Web Bluetooth works. */}
            {thermalSupported && (
              <Button
                variant="secondary"
                size="lg"
                className="w-full"
                onClick={handleThermalPrint}
                isLoading={isPrintingThermal}
                disabled={isPrintingThermal}
                title="Print to a Bluetooth thermal receipt printer"
              >
                <PrinterIcon className="w-5 h-5" />
                Thermal
              </Button>
            )}
          </div>
          </details>
        </div>
      </Modal>

      {/* Email Receipt Modal */}
      <Modal
        isOpen={showEmailModal}
        onClose={() => {
          setShowEmailModal(false);
          setCustomerEmail('');
        }}
        title="Email Receipt"
        size="sm"
        footer={<>
          <div className="flex gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                setShowEmailModal(false);
                setCustomerEmail('');
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={handleSendEmail}
              disabled={!customerEmail || isSendingEmail}
              isLoading={isSendingEmail}
            >
              <EnvelopeIcon className="w-5 h-5" />
              Send Receipt
            </Button>
          </div>
        </>}
      >
        <div className="space-y-4">
          <p className="text-mute text-sm">
            Send a copy of the receipt to the customer's email address.
          </p>

          <div>
            <label htmlFor="receipt-email" className="block text-sm font-medium text-body mb-2">
              Customer Email
            </label>
            <input
              id="receipt-email"
              type="email"
              value={customerEmail}
              onChange={(e) => setCustomerEmail(e.target.value)}
              placeholder="customer@example.com"
              className="w-full px-4 py-3 bg-shade border border-line-strong rounded-sharp text-ink placeholder-mist focus:outline-none focus:ring-2 focus:ring-ink"
            />
          </div>

        </div>
      </Modal>

      {/* SMS Receipt Modal */}
      <Modal
        isOpen={showSmsModal}
        onClose={() => {
          setShowSmsModal(false);
          setSmsPhone('');
        }}
        title="Text Receipt"
        size="sm"
        footer={<>
          <div className="flex gap-3">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                setShowSmsModal(false);
                setSmsPhone('');
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={handleSendSms}
              disabled={!smsPhone || isSendingSms}
              isLoading={isSendingSms}
            >
              <ChatBubbleLeftRightIcon className="w-5 h-5" />
              Send Receipt
            </Button>
          </div>
        </>}
      >
        <div className="space-y-4">
          <p className="text-mute text-sm">
            Send a short receipt to the customer by SMS.
          </p>

          <div>
            <label htmlFor="receipt-phone" className="block text-sm font-medium text-body mb-2">
              Customer Phone
            </label>
            <input
              id="receipt-phone"
              type="tel"
              value={smsPhone}
              onChange={(e) => setSmsPhone(e.target.value)}
              placeholder="+268 7842 2613"
              className="w-full px-4 py-3 bg-shade border border-line-strong rounded-sharp text-ink placeholder-mist focus:outline-none focus:ring-2 focus:ring-ink"
            />
          </div>

        </div>
      </Modal>

      {/* Non-blocking feedback — rendered last so it paints above any open modal */}
      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}

export default ReceiptModal;
