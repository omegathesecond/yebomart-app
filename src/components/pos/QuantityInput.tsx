import { useEffect, useState } from 'react';

/** Keep an unfinished edit local; clearing a field must not remove its cart row. */
export function QuantityInput({ quantity, max, onCommit, onInvalid }: {
  quantity: number; max?: number; onCommit: (quantity: number) => void; onInvalid: (message: string) => void;
}) {
  const [draft, setDraft] = useState(String(quantity));
  useEffect(() => { setDraft(String(quantity)); }, [quantity]);
  const commit = (raw: string) => {
    if (!raw.trim()) { setDraft(String(quantity)); return; }
    const value = Number(raw);
    if (!Number.isInteger(value) || value < 1 || (max !== undefined && value > max)) {
      setDraft(String(quantity));
      onInvalid(max !== undefined && value > max ? `Only ${max} available. Check the quantity.` : 'Enter a whole quantity of at least 1.');
      return;
    }
    if (value !== quantity) onCommit(value);
  };
  return <input type="number" inputMode="numeric" aria-label="Quantity" min={1} max={max} step={1}
    className="m border-y border-line-strong bg-cream px-0 text-center font-semibold focus:outline-none"
    value={draft} onChange={event => setDraft(event.target.value)} onBlur={event => commit(event.currentTarget.value)}
    onKeyDown={event => {
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.currentTarget.value = String(quantity);
        setDraft(String(quantity));
        event.currentTarget.blur();
      }
    }}
  />;
}
