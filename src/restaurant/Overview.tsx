import {usingOfflineLease} from '@/lib/outboxContext';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ShoppingBagIcon, PlusIcon, ArchiveBoxIcon, ArrowRightIcon } from '@heroicons/react/24/outline';
import { useAuthStore } from '@/stores/authStore';
import { call, money, type Navigation } from './api';
import {useWorkspace, ErrorMessage, Loading } from './shared';
interface OverviewData {
  name: string;
  currency: string;
  kitchen: boolean;
  role: string;
  financial: { grossSales: number; totalTransactions: number } | null;
  operational: { status: string; _count: number }[] | null;
  website: { published: boolean; acceptingOrders: boolean; slug: string } | null;
  navigation: Navigation[];
}
export function Overview() {
  const workspace=useWorkspace();
  const offline=!navigator.onLine||usingOfflineLease();
  const shop = useAuthStore(s => s.shop);
  const q = useQuery({
    queryKey: ['overview', shop?.id],
    queryFn: () => call<OverviewData>('/workspace/overview'),
    refetchInterval: 15000,enabled:!offline,
  });
  if((offline||q.error)&&workspace.data)return <div className="space-y-5 max-w-lg"><h1 className="text-3xl font-semibold">Your shop</h1><p className="text-mute">Working from this device. Saved sales, stock changes and photos will sync when your connection returns.</p>{workspace.data.navigation.some(n=>n.href==='/pos')&&<Link to="/pos" className="btn btn-primary w-full min-h-20">Open the till</Link>}{workspace.data.navigation.some(n=>n.href==='/products')&&<div className="flex gap-3"><Link to="/products" className="btn btn-secondary flex-1">Products</Link><Link to="/products/capture" className="btn btn-secondary flex-1">Photo + barcode</Link></div>}{workspace.data.navigation.some(n=>n.href==='/stock')&&<Link to="/stock" className="btn btn-secondary w-full">Check stock</Link>}</div>;
  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorMessage error={q.error} />;
  const d = q.data;
  const can = (href: string) => d.navigation.some(n => n.href === href);
  const actions = [
    ...(can('/pos') ? [{ href:'/pos', name:'Sell', hint:'Open the till', icon:ShoppingBagIcon, primary:true }] : []),
    ...(can('/products') ? [{ href:'/products/new', name:'Add product', hint:'Scan, photograph or type', icon:PlusIcon, primary:false }] : []),
    ...(can('/stock') ? [{ href:'/stock', name:'Check stock', hint:'Count or receive products', icon:ArchiveBoxIcon, primary:false }] : []),
  ];
  return <div className="max-w-4xl mx-auto space-y-6">
    <div><p className="text-sm text-mute">{d.name}</p><h1 className="text-3xl font-semibold mt-1">{d.kitchen ? 'Kitchen' : 'Your shop today'}</h1></div>
    {d.kitchen ? <Link className="btn btn-primary min-h-16 w-full" to="/restaurant/orders">Open orders <ArrowRightIcon className="h-5 w-5" /></Link> :
      <div className="grid gap-3 sm:grid-cols-3">{actions.map(a => <Link key={a.href} to={a.href} aria-label={a.name} className={'min-h-28 p-5 border flex flex-col gap-2 transition-colors ' + (a.primary ? 'bg-brand border-brand text-ink hover:bg-brand-hot' : 'bg-cream border-line-strong hover:border-ink')}><a.icon className="h-6 w-6" /><span className="text-xl font-semibold">{a.name}</span><span className="text-sm opacity-75">{a.hint}</span></Link>)}</div>}
    {d.financial && <section aria-label="Today's sales" className="border-y border-line py-5 flex flex-wrap items-center justify-between gap-5">
      <div><p className="text-sm text-mute">Sales today</p><p className="text-3xl font-semibold mt-1">{money(d.currency, Math.round(d.financial.grossSales * 100))}</p></div>
      <p className="text-sm text-mute">{d.financial.totalTransactions} {d.financial.totalTransactions === 1 ? 'sale' : 'sales'}</p>
      {can('/reports') && <Link className="text-sm underline" to="/reports">View report</Link>}
    </section>}
    {d.operational && can('/restaurant/orders') && <Link to="/restaurant/orders" className="block border border-line p-5 space-y-2"><h2 className="font-medium">Restaurant orders</h2><p className="text-sm text-mute">{d.operational.filter(r => ['NEW','ACCEPTED','PREPARING','READY'].includes(r.status)).reduce((n,r)=>n+r._count,0)} orders in progress</p></Link>}
    {can('/restaurant/setup') && <Link to="/restaurant/setup" className="flex justify-between border border-line p-5 gap-4"><div><h2 className="font-medium">{d.website?.published ? 'Your menu website' : 'Set up your menu'}</h2><p className="text-sm text-mute mt-1">{d.website?.acceptingOrders ? 'Taking orders online' : d.website?.published ? 'Live · online orders paused' : 'Add your dishes and publish when ready'}</p></div><ArrowRightIcon className="h-5 w-5 shrink-0" /></Link>}
    <div className="flex flex-wrap gap-x-6 gap-y-3 text-sm">{can('/assistant') && <Link className="text-brick underline" to="/assistant">Ask Yebo AI about your business</Link>}<Link className="text-mute underline" to="/more">More business tools</Link></div>
  </div>;
}
