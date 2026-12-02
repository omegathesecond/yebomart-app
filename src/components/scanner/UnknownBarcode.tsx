import { Link } from 'react-router-dom';
import { useAuthStore } from '@/stores/authStore';

export function UnknownBarcode({ code, onDismiss }: { code: string; onDismiss: () => void }) {
  const { user } = useAuthStore();
  const canAdd = user?.role === 'owner' || user?.role === 'manager';
  return <div role="alert" className="border border-brick/30 bg-sand p-4 my-3 space-y-3">
    <p className="font-medium">This product is not in your shop yet.</p>
    <p className="font-mono text-sm break-all">{code}</p>
    <p className="text-sm text-mute">{canAdd ? 'Check the shared catalogue or use a product photo, then enter your price and stock.' : 'Ask your owner or manager to add this product.'}</p>
    <div className="flex flex-wrap gap-3">{canAdd && <Link className="btn btn-primary" to={'/products/new?barcode=' + encodeURIComponent(code)}>Add this product</Link>}<button type="button" className="btn btn-secondary" onClick={onDismiss}>Continue scanning</button></div>
  </div>;
}
