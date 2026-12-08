import { useEffect, useId, useRef } from 'react';
import type { ReactNode } from 'react';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { clsx } from 'clsx';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  showClose?: boolean;
  footer?: ReactNode;
  placement?: 'center' | 'right';
}

let scrollLocks = 0;
let originalOverflow = '';
const openDialogs: symbol[] = [];
function lockScrolling() {
  if (scrollLocks++ === 0) {
    originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  return () => { if (--scrollLocks === 0) document.body.style.overflow = originalOverflow; };
}

export function Modal({ 
  isOpen, 
  onClose, 
  title, 
  children, 
  size = 'md',
  showClose = true,
  footer,
  placement = 'center'
}: ModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const sizes = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    full: 'max-w-full mx-4'
  };

  // Handle escape key
  useEffect(() => {
    if (!isOpen) return;
    const token = Symbol();
    openDialogs.push(token);
    const previousFocus = document.activeElement;
    if (!dialogRef.current?.contains(previousFocus)) dialogRef.current?.focus({ preventScroll: true });
    const handleEscape = (e: KeyboardEvent) => {
      if (openDialogs.at(-1) !== token) return;
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab' && dialogRef.current) {
        const controls = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]')).filter(element => element.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        if (!first) { e.preventDefault(); dialogRef.current.focus(); }
        else if (e.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || document.activeElement === dialogRef.current)) { e.preventDefault(); first.focus(); }
      }
    };
    const unlock = lockScrolling();
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('keydown', handleEscape);
      openDialogs.splice(openDialogs.indexOf(token), 1);
      unlock();
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div className={clsx("modal-backdrop app-dialog flex",placement==='right'?'items-stretch justify-end':'items-center justify-center p-3')}>
      {/* Backdrop click */}
      <div 
        className="absolute inset-0" 
        onClick={onClose}
      />

      {/* Modal content */}
      <div 
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        className={clsx(
          'app-dialog-card relative flex w-full flex-col bg-sand rounded-sharp shadow-2xl border border-line',
          sizes[size],
          placement === 'right' && 'app-side-panel'
        )}
      >
        {/* Header */}
        {(title || showClose) && (
          <div className="flex shrink-0 items-center justify-between px-4 py-2 border-b border-line">
            {title && (
              <h2 id={titleId} className="text-lg font-semibold text-ink">{title}</h2>
            )}
            {showClose && (
              <button
                onClick={onClose}
                aria-label="Close dialog"
                className="grid h-12 w-12 place-items-center hover:bg-shade rounded-sharp transition-colors ml-auto"
              >
                <XMarkIcon className="w-5 h-5 text-mute" />
              </button>
            )}
          </div>
        )}

        {/* Body */}
        <div className="min-h-0 p-4 overflow-y-auto overscroll-contain">
          {children}
        </div>
        {footer && <div className="shrink-0 border-t border-line p-3">{footer}</div>}
      </div>
    </div>
  );
}

// Confirm dialog
interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'danger' | 'warning' | 'primary';
  isLoading?: boolean;
}

export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  variant = 'primary',
  isLoading
}: ConfirmDialogProps) {
  const variants = {
    danger: 'btn-danger',
    warning: 'bg-brand hover:bg-brand',
    primary: 'btn-primary'
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} size="sm">
      <p className="text-body mb-6">{message}</p>
      <div className="flex gap-3">
        <button
          onClick={onClose}
          className="btn btn-secondary flex-1"
          disabled={isLoading}
        >
          {cancelText}
        </button>
        <button
          onClick={onConfirm}
          className={clsx('btn flex-1 text-ink', variants[variant])}
          disabled={isLoading}
        >
          {isLoading ? (
            <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
          ) : (
            confirmText
          )}
        </button>
      </div>
    </Modal>
  );
}
