import { expect, it } from 'vitest';
import { shopNavigation } from './shopNavigation';
import type { Navigation } from '@/restaurant/api';
const nav=(hrefs:string[]):Navigation[]=>hrefs.map(href=>({id:href,name:href,href,group:'Business'}));
it('shows four everyday retail destinations and keeps every other permitted tool in More',()=> {
 const links=nav(['/','/pos','/cash-up','/products','/stock','/reports','/suppliers','/settings','/assistant']);
 const result=shopNavigation(links);
 expect(result.primary.map(n=>n.name)).toEqual(['Home','Sell','Products','Stock']);
 expect([...result.primary,...result.more].map(n=>n.href).sort()).toEqual(links.map(n=>n.href).sort());
});
it('does not add product, stock or finance permissions for a cashier',()=> {
 const result=shopNavigation(nav(['/','/pos','/cash-up']));
 expect(result.primary.map(n=>n.href)).toEqual(['/','/pos']);
 expect(result.more.map(n=>n.href)).toEqual(['/cash-up']);
});
it('keeps restaurant order and menu work prominent, and kitchen roles narrow',()=> {
 const links=nav(['/','/pos','/restaurant/orders','/restaurant/setup','/stock','/reports']);
 expect(shopNavigation(links).primary.map(n=>n.name)).toEqual(['Home','Sell','Orders','Menu']);
 expect(shopNavigation(nav(['/','/restaurant/orders']),true).primary.map(n=>n.href)).toEqual(['/','/restaurant/orders']);
});
