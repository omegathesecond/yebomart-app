import {useRef,useState} from 'react';
import {ArrowPathIcon} from '@heroicons/react/24/outline';
import {Button} from '@/components/ui/Button';
import {ConfirmDialog} from '@/components/ui/Modal';
import {useAuthStore} from '@/stores/authStore';
import {useInventoryStore} from '@/stores/inventoryStore';
import {syncShopCatalogue} from '@/lib/shopCatalogueSync';
export function SyncProductsButton(){
 const {shop,user}=useAuthStore();
 const loadAll=useInventoryStore(s=>s.loadAll);
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const lock=useRef(false);
 if(!shop||!user||!['owner','manager'].includes(user.role.toLowerCase()))return null;
 async function sync(){
  if(lock.current||!shop)return;lock.current=true;setBusy(true);setError('');setNotice('');
  try{const result=await syncShopCatalogue(shop.id);await loadAll(shop.id);setConfirm(false);setNotice(result.total===0?'No approved products are available yet. Approve staff submissions first.':`${result.added} products added · ${result.existing} already in this shop. ${result.added?'Set their prices and add stock to start selling.':'Your inventory is up to date.'}`);}
  catch(error){setConfirm(false);setError(error instanceof Error?error.message:'Products could not sync.');}
  finally{lock.current=false;setBusy(false);}
 }
 return <div className="space-y-2"><Button variant="secondary" disabled={busy} onClick={()=>setConfirm(true)} leftIcon={<ArrowPathIcon className={'h-5 w-5'+(busy?' animate-spin':'')}/>}>{busy?'Syncing products…':'Sync products'}</Button>
 {notice&&<p role="status" className="max-w-md text-sm text-ok">{notice}</p>}{error&&<p role="alert" className="max-w-md text-sm text-bad">{error}</p>}
 <ConfirmDialog isOpen={confirm} onClose={()=>{if(!busy)setConfirm(false)}} onConfirm={()=>void sync()} isLoading={busy} title="Sync approved products?" message={`Add all approved YeboMart products to ${shop.name}. New products start with zero stock and need your prices. Existing products, prices and stock stay as they are. You can sync again without adding duplicates.`} confirmText="Sync to this shop"/>
 </div>;
}
