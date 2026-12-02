import {act,render,screen} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
vi.mock('@/components/ProductPhoto',()=>({ProductPhoto:({product}:any)=><img alt={product.name} src="blob:local-product-photo"/>}));
import {ScanCelebration,useScanCelebration} from './ScanCelebration';
import type {Product} from '@/types';
afterEach(()=>vi.useRealTimers());
it('shows the latest photo and count without dropping rapid repeat scans or blocking input',()=>{
 vi.useFakeTimers();let show!:ReturnType<typeof useScanCelebration>['celebrate'];
 function Harness(){const state=useScanCelebration();show=state.celebrate;return <><input aria-label="Still scanning"/><ScanCelebration scan={state.scan}/></>;}
 render(<Harness/>);const p={id:'qa',name:'QA beverage',sellPrice:12.5} as Product;
 act(()=>{for(let count=1;count<=6;count++)show(p,count);});
 expect(screen.getByRole('img',{name:'QA beverage'})).toHaveAttribute('src','blob:local-product-photo');expect(screen.getByText('× 6')).toBeInTheDocument();expect(screen.getByLabelText('Still scanning')).toBeEnabled();expect(screen.getByRole('status').className).toContain('pointer-events-none');act(()=>vi.advanceTimersByTime(1301));expect(screen.queryByRole('status')).not.toBeInTheDocument();
});
