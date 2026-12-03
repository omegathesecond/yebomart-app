import { useState, useEffect } from 'react';
import { MagnifyingGlassIcon, UserPlusIcon, UserCircleIcon, ArrowPathIcon, ArrowLeftIcon } from '@heroicons/react/24/outline';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { api, type Customer } from '@/api/client';

interface CustomerPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (customer: Customer) => void;
}

export function CustomerPicker(props: CustomerPickerProps) {
  return props.isOpen ? <OpenCustomerPicker {...props} /> : null;
}

function OpenCustomerPicker({ isOpen, onClose, onSelect }: CustomerPickerProps) {
  const [mode, setMode] = useState<'search' | 'create'>('search');
  const [search, setSearch] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [form, setForm] = useState({ name: '', phone: '', email: '' });

  useEffect(() => {
    if (!isOpen || mode !== 'search') return;
    let active = true;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const result = await api.getCustomers(search.trim() ? { search: search.trim() } : undefined);
        if (result.error || !Array.isArray(result.data?.customers)) throw new Error(result.error || 'Customers could not load. Try again.');
        if (active) setCustomers(result.data.customers);
      } catch (error) {
        if (active) setError(error instanceof Error ? error.message : 'Customers could not load. Try again.');
      } finally {
        if (active) setLoading(false);
      }
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [isOpen, mode, search, retry]);

  const handleCreate = async () => {
    if (!form.name.trim() || creating) return;
    setCreating(true);
    setError('');
    try {
      const result = await api.createCustomer({ name: form.name.trim(), phone: form.phone.trim() || undefined, email: form.email.trim() || undefined });
      if (result.error || !result.data?.id || !result.data.name) throw new Error(result.error || 'Customer could not be created. Try again.');
      onSelect(result.data);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Customer could not be created. Try again.');
    } finally { setCreating(false); }
  };

  return <Modal isOpen={isOpen} onClose={onClose} title={mode === 'create' ? 'New Customer' : 'Select Customer'}
    footer={<div className="space-y-3">
      {error && <div role="alert" className="border border-bad/30 p-3 text-sm text-bad">{error}{mode === 'search' && <button type="button" className="ml-2 underline min-h-11" onClick={() => setRetry(value => value + 1)}>Retry customers</button>}</div>}
      {mode === 'search'
      ? <Button variant="secondary" className="w-full" leftIcon={<UserPlusIcon className="h-5 w-5" />} onClick={() => { setForm({ name: search.trim(), phone: '', email: '' }); setError(''); setMode('create'); }}>New Customer</Button>
      : <div className="flex gap-3"><Button variant="secondary" className="flex-1" disabled={creating} leftIcon={<ArrowLeftIcon className="h-5 w-5" />} onClick={() => { setMode('search'); setError(''); }}>Back</Button><Button className="flex-1" onClick={handleCreate} disabled={!form.name.trim() || creating} isLoading={creating}>Create &amp; Select</Button></div>}
    </div>}
  >
    <div className="space-y-4">
      {mode === 'search' ? <>
        <Input label="Find customer" placeholder="Search by name or phone..." value={search} onChange={e => setSearch(e.target.value)} leftIcon={<MagnifyingGlassIcon className="h-5 w-5" />} />
        <div className="space-y-2">
          {loading ? <div role="status" className="flex items-center justify-center gap-2 py-6 text-sm text-mute"><ArrowPathIcon className="h-5 w-5 animate-spin" />Loading customers…</div>
            : error ? null : customers.length === 0 ? <p className="py-6 text-center text-sm text-mute">No customers found</p>
              : customers.map(customer => <button type="button" key={customer.id} onClick={() => onSelect(customer)} className="flex min-h-16 w-full items-center gap-3 border border-line bg-sand p-3 text-left hover:border-ink/50">
                <UserCircleIcon className="h-7 w-7 shrink-0 text-mute" />
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{customer.name}</span>{customer.phone && <span className="block text-xs text-mute">{customer.phone}</span>}</span>
                {customer.balance > 0 && <span className="shrink-0 text-xs text-bad">owes {customer.balance.toFixed(2)}</span>}
              </button>)}
        </div>
      </> : <>
        <Input label="Name *" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Customer name" leftIcon={<UserCircleIcon className="h-5 w-5" />} />
        <Input label="Phone" type="tel" value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} placeholder="+268 7842 2613" />
        <Input label="Email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} placeholder="customer@example.com" />
      </>}
    </div>
  </Modal>;
}
