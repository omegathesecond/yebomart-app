import {ProductPriceEditor} from '@/components/ProductPriceEditor';
import {useLiveQuery} from 'dexie-react-hooks';
import {db} from '@/lib/db';
import {getSyncContext,belongsToContext} from '@/lib/outboxContext';
import {SyncProductsButton} from '@/components/SyncProductsButton';
import {needsCataloguePrice} from '@/lib/catalogueProduct';
import {ProductPhoto} from '@/components/ProductPhoto';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  PlusIcon,
  MagnifyingGlassIcon,
  PencilIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { Input } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/Modal';
import {formatCurrency} from '@/types';
import { useAuthStore } from '@/stores/authStore';
import { useInventoryStore } from '@/stores/inventoryStore';

function ProductCreateActions() {
  return <div className="flex flex-wrap items-start gap-2">
    <SyncProductsButton/>
    <Link to="/products/capture" className="btn btn-secondary">Photo + barcode</Link>
    <Link to="/products/new" className="btn btn-primary"><PlusIcon className="h-5 w-5" />Add Product</Link>
  </div>;
}

export function Products() {
  const { shop,user } = useAuthStore();
  const { products, loadAll, deleteProduct, saveProductListRow } = useInventoryStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [listErrors,setListErrors]=useState<Record<string,string>>({});
  const [showCost,setShowCost]=useState(false),[onlyUnpriced,setOnlyUnpriced]=useState(false);
  const priceInputs=useRef(new Map<string,HTMLInputElement>());
  const canPrice=!!user&&['owner','manager'].includes(user.role.toLowerCase());
  const queue=useLiveQuery(()=>db.syncQueue.toArray(),[])||[];
  const pendingRows=new Map<string,{error?:string}>();
  for(const item of queue){
    const data=item.data as any;
    if(!['products','stock'].includes(item.table)||!belongsToContext(item,getSyncContext())||(item.table==='products'&&(!data.updates||!('sellPrice' in data.updates||'costPrice' in data.updates))))continue;
    const ids=item.table==='products'?[data.id]:data.productId?[data.productId]:(data.items||[]).map((entry:any)=>entry.productId);
    for(const id of ids)if(!pendingRows.get(id)?.error)pendingRows.set(id,{error:item.error});
  }
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (shop) {
      loadAll(shop.id);
    }
  }, [shop, loadAll]);

  // Filter products
  const filteredProducts = products.filter(p => {
    const matchesSearch = !searchQuery ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.barcode?.includes(searchQuery);
    const matchesCategory = !categoryFilter || p.category === categoryFilter;
    return matchesSearch && matchesCategory && (!onlyUnpriced||needsCataloguePrice(p));
  });

  // Get unique categories from products
  const usedCategories = [...new Set(products.map(p => p.category).filter(Boolean))];

  const handleDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    await deleteProduct(deleteId);
    setIsDeleting(false);
    setDeleteId(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Products</h1>
          <p className="text-mute mt-1">
            {products.length} product{products.length !== 1 ? 's' : ''} in catalog
          </p>
        </div>
        <ProductCreateActions />
      </div>

      {products.some(needsCataloguePrice)&&<p className="border border-line bg-wash p-3 text-sm text-body">{products.filter(needsCataloguePrice).length} synced products need pricing. Set selling prices and stock below. Edits save automatically when you move to the next product.</p>}
      {Object.keys(listErrors).length>0&&<div role="alert" className="border border-bad p-3 text-sm text-bad"><p>Some edits need attention.</p>{Object.entries(listErrors).map(([id,message])=><p key={id}>{message}</p>)}</div>}
      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <Input
            aria-label="Search products"
            placeholder="Search products..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<MagnifyingGlassIcon className="w-5 h-5" />}
          />
        </div>
        <div className="flex gap-2">
          <select
            aria-label="Product category filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="select min-w-40"
          >
            <option value="">All Categories</option>
            {usedCategories.map(cat => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>
        </div>
      </div>

      {canPrice&&<div className="flex flex-wrap items-center gap-5 text-sm"><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={showCost} onChange={event=>setShowCost(event.target.checked)}/>Show cost price (optional)</label><label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={onlyUnpriced} onChange={event=>setOnlyUnpriced(event.target.checked)}/>Needs a selling price</label><span className="text-xs text-mute">Prices and stock save on this device and sync automatically.</span></div>}
      {filteredProducts.length > 0 ? (
        <div className="divide-y divide-line border border-line-strong bg-cream">
          {filteredProducts.map((product,index) => (
            <article key={product.id} aria-label={product.name} className="grid grid-cols-[112px_minmax(0,1fr)] gap-4 p-4 sm:grid-cols-[160px_minmax(0,1fr)] lg:grid-cols-[176px_minmax(0,1fr)_240px] lg:items-center">
              <div className="row-span-2 flex h-36 items-center justify-center overflow-hidden border border-line bg-sand p-2 sm:h-44 lg:row-span-1 lg:h-48"><ProductPhoto product={product}/></div>
              <div className="min-w-0 space-y-2">
                <h2 className="break-words text-base font-semibold sm:text-lg">{product.name}</h2>
                {needsCataloguePrice(product)&&<p className="text-xs font-semibold text-warn">Set selling price</p>}
                {product.category&&<p className="text-xs text-mute">{product.category}</p>}
                <p className="break-all font-mono text-xs text-mute">{product.barcode||'No barcode'}</p>
                <p className={'text-sm '+(product.quantity<=0?'text-bad':'text-body')}>{product.quantity} {product.unit} in stock</p>
                {canPrice&&<div className="flex flex-wrap items-center gap-2"><Link to={'/products/'+product.id} className="btn btn-secondary btn-sm min-h-11" aria-label={'Edit details for '+product.name}><PencilIcon className="h-4 w-4"/>Details</Link><button type="button" onClick={()=>setDeleteId(product.id)} aria-label={'Delete '+product.name} className="grid h-11 w-11 place-items-center text-mute hover:text-bad"><TrashIcon className="h-4 w-4"/></button></div>}
              </div>
              {!canPrice&&<p className="col-start-2 text-xl font-semibold">{formatCurrency(product.sellPrice)}</p>}{canPrice&&<div className="col-start-2 lg:col-start-3 lg:row-start-1"><ProductPriceEditor product={product} showCost={showCost} pending={pendingRows.get(product.id)} onSave={saveProductListRow} onError={message=>setListErrors(current=>({...current,[product.id]:message}))} onSaved={()=>setListErrors(current=>{const next={...current};delete next[product.id];return next;})} inputRef={input=>{if(input)priceInputs.current.set(product.id,input);else priceInputs.current.delete(product.id);}} onNext={()=>{const next=filteredProducts[index+1];if(next){const input=priceInputs.current.get(next.id);input?.focus();input?.select();}}}/></div>}
            </article>
          ))}
        </div>
      ) : (
        <Card className="py-12 text-center">
          <div className="w-16 h-16 mx-auto mb-4 rounded-full bg-shade/50 flex items-center justify-center">
            {searchQuery || categoryFilter ? (
              <MagnifyingGlassIcon className="w-8 h-8 text-mist" />
            ) : (
              <PlusIcon className="w-8 h-8 text-mist" />
            )}
          </div>
          <h3 className="text-lg font-semibold text-ink mb-2">
            {onlyUnpriced?'No products need a price in this view':searchQuery || categoryFilter ? 'No products found' : 'No products yet'}
          </h3>
          <p className="text-mute mb-4">
            {onlyUnpriced?'Clear the pricing filter to see the full list.':searchQuery || categoryFilter
              ? 'Try adjusting your search or filters'
              : 'Add your first product to get started'
            }
          </p>
          {!onlyUnpriced && !searchQuery && !categoryFilter && (
            <ProductCreateActions />
          )}
        </Card>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={handleDelete}
        title="Delete Product"
        message="Are you sure you want to delete this product? This action cannot be undone."
        confirmText="Delete"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}
