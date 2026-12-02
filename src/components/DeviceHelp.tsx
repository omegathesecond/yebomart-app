import { useState } from 'react';
import { QuestionMarkCircleIcon } from '@heroicons/react/24/outline';
import { Modal } from '@/components/ui/Modal';

/** Device settings stay under the user's control; these steps do not change them. */
export function DeviceHelp({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button
      type="button"
      onClick={() => setOpen(true)}
      aria-label={compact ? 'Keyboard and installation help' : undefined}
      title={compact ? 'Keyboard and installation help' : undefined}
      className={compact ? 'grid h-12 w-12 shrink-0 place-items-center text-mute hover:bg-sand' : 'btn btn-secondary min-h-12'}
    >
      {compact ? <QuestionMarkCircleIcon className="h-6 w-6" /> : 'Install & keyboard help'}
    </button>
    <Modal isOpen={open} onClose={() => setOpen(false)} title="Install & keyboard help">
      <div className="space-y-6 text-sm">
        <section className="space-y-2">
          <h3 className="font-semibold text-base">Keyboard not appearing?</h3>
          <p>A USB or Bluetooth scanner can be treated as a physical keyboard. The device may then hide its on-screen keyboard, including in Add Product.</p>
          <p>Try disconnecting the scanner briefly, then tap Product Name. If the keyboard returns, check the device's physical keyboard settings.</p>
          <p><strong>Android:</strong> Settings → Language & input → Physical keyboard → turn on Show virtual keyboard. Names vary by device.</p>
          <p><strong>Windows:</strong> enable the touch keyboard icon in Taskbar settings, then tap that icon to open the keyboard.</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-brick underline">
            <a href="https://support.google.com/accessibility/android/answer/6301490?hl=en" target="_blank" rel="noreferrer">Android keyboard guide</a>
            <a href="https://support.microsoft.com/en-us/windows/hardware/input-devices/enable-and-disable-the-touch-keyboard-in-windows" target="_blank" rel="noreferrer">Windows keyboard guide</a>
          </div>
          <p>In the barcode field, choose <strong>Type barcode</strong> to request a keyboard, or <strong>Use scanner</strong> to keep it hidden while scanning.</p>
        </section>
        <section className="space-y-2 border-t border-line pt-5">
          <h3 className="font-semibold text-base">Install YeboMart</h3>
          <p>Installation is optional. You can keep using YeboMart in your browser on a computer, tablet or POS.</p>
          <p><strong>Android Chrome:</strong> open the ⋮ browser menu → Install and create shortcut → Install.</p>
          <p><strong>Computer Chrome:</strong> open the ⋮ browser menu → Cast, save, and share → Install page as app.</p>
          <p>Follow the browser's confirmation. If the option is missing, open YeboMart in Chrome or check with the person managing the device.</p>
          <p>Installing the app does not change the device's keyboard settings.</p>
        </section>
      </div>
    </Modal>
  </>;
}
