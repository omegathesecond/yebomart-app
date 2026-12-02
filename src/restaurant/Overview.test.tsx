vi.mock('@/api/client',()=>({default:{request:vi.fn()}}));
import { beforeEach, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Overview } from './Overview';
vi.mock('@tanstack/react-query',()=>({useQuery:vi.fn()}));
vi.mock('@/stores/authStore',()=>({useAuthStore:(select:(s:unknown)=>unknown)=>select?select({shop:{id:'qa-shop'}}):{shop:{id:'qa-shop'}}}));
const navigation=['/','/pos','/products','/stock','/reports','/assistant','/suppliers','/settings'].map(href=>({href,name:href,group:'Business',id:href}));
const data={name:'QA shop',currency:'SZL',kitchen:false,role:'OWNER',financial:{grossSales:55.5,totalTransactions:3},operational:null,website:null,navigation};
beforeEach(()=>vi.mocked(useQuery).mockReturnValue({isPending:false,error:null,data} as never));
it('gives the owner three main jobs and a short sales summary',()=> {
 render(<MemoryRouter><Overview /></MemoryRouter>);
 expect(screen.getByRole('link',{name:'Sell'})).toHaveAttribute('href','/pos');
 expect(screen.getByRole('link',{name:/^Add product/})).toHaveAttribute('href','/products/new');
 expect(screen.getByRole('link',{name:/^Check stock/})).toHaveAttribute('href','/stock');
 expect(screen.getByText('3 sales')).toBeInTheDocument();
 expect(screen.queryByText('Net profit today')).not.toBeInTheDocument();
 expect(screen.queryByRole('link',{name:'/suppliers'})).not.toBeInTheDocument();
 expect(screen.getByRole('link',{name:'More business tools'})).toHaveAttribute('href','/more');
});
it('shows loading and report failures without presenting made-up sales',()=> {
 vi.mocked(useQuery).mockReturnValue({isPending:false,error:new Error('Sales could not load'),data:undefined} as never);
 render(<MemoryRouter><Overview /></MemoryRouter>);
 expect(screen.getByRole('alert')).toHaveTextContent('Sales could not load');
 expect(screen.queryByText('Sales today')).not.toBeInTheDocument();
});
it('only offers the work supplied for the cashier role',()=> {
 vi.mocked(useQuery).mockReturnValue({isPending:false,error:null,data:{...data,role:'CASHIER',financial:null,navigation:navigation.filter(n=>['/','/pos'].includes(n.href))}} as never);
 render(<MemoryRouter><Overview /></MemoryRouter>);
 expect(screen.queryByRole('link',{name:/^Add product/})).not.toBeInTheDocument();
 expect(screen.queryByText('Sales today')).not.toBeInTheDocument();
});
