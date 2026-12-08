import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProductEntry } from './ProductEntry';
import { api } from '@/api/client';
vi.mock('@/api/client',()=>({ api:{ lookupCatalogue:vi.fn(),readProductPhoto:vi.fn() } }));
vi.mock('@/lib/productPhoto',()=>({ prepareProductPhoto:async(file:File)=>file }));
vi.mock('@/components/scanner/BarcodeScanner',()=>({ BarcodeScanner:()=>null }));
beforeEach(()=>vi.clearAllMocks());
const match={gtin:'00036000291452',barcode:'036000291452',name:'QA product',brand:'QA',packLabel:'1 L',category:'Spices & Seasonings',imageUrl:'',source:'Package',sourceUrl:'',markets:['SZ']};
it('looks up an initial scanned barcode, and applies only after review',async()=> {
 vi.mocked(api.lookupCatalogue).mockResolvedValue({data:{product:match,message:'Check package'}});
 const onApply=vi.fn().mockResolvedValue(undefined),onBarcode=vi.fn();
 render(<ProductEntry initialBarcode="0036000291452" onBarcode={onBarcode} onApply={onApply} />);
 await screen.findByText('QA product'); expect(screen.getByText('Category: Spices & Seasonings')).toBeInTheDocument(); expect(api.lookupCatalogue).toHaveBeenCalledWith('0036000291452'); expect(onBarcode).toHaveBeenCalledWith('0036000291452'); expect(onApply).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Use these details'}));
 await waitFor(()=>expect(onApply).toHaveBeenCalledWith(match,undefined));
});
it('shows a real lookup failure with no match or invented product',async()=> {
 vi.mocked(api.lookupCatalogue).mockResolvedValue({error:'Catalogue unavailable'});
 render(<ProductEntry initialBarcode="036000291452" onBarcode={vi.fn()} onApply={vi.fn()} />);
 expect(await screen.findByRole('alert')).toHaveTextContent('Catalogue unavailable'); expect(screen.queryByRole('button',{name:'Use these details'})).not.toBeInTheDocument();
});
it('shows unknown barcode guidance, allowing manual or photo entry',async()=> {
 vi.mocked(api.lookupCatalogue).mockResolvedValue({data:{product:null,message:'No shared catalogue match. Enter the name or read a clear product photo.'}});
 render(<ProductEntry initialBarcode="LOCAL-1" onBarcode={vi.fn()} onApply={vi.fn()} />);
 expect(await screen.findByText(/No shared catalogue match/)).toBeInTheDocument();
});
it('reviews the photo draft and retains its file until the user applies it',async()=> {
 const draft={name:'Milk 1 L',brand:'QA',packLabel:'1 L',category:'Dairy',barcode:'',evidence:'Printed name visible',warnings:['Scan barcode separately']};
 vi.mocked(api.readProductPhoto).mockResolvedValue({data:draft}); const onApply=vi.fn().mockResolvedValue(undefined);
 render(<ProductEntry onBarcode={vi.fn()} onApply={onApply} />);
 const file=new File(['image'],'label.jpg',{type:'image/jpeg'});
 fireEvent.change(screen.getByLabelText('Read package label'),{target:{files:[file]}});
 await screen.findByText('Milk 1 L'); expect(screen.getByText('Scan barcode separately')).toBeInTheDocument(); expect(onApply).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole('button',{name:'Use these details'})); await waitFor(()=>expect(onApply).toHaveBeenCalledWith(draft,file));
});
it('surfaces a failure applying the reviewed photo without claiming success',async()=> {
 vi.mocked(api.lookupCatalogue).mockResolvedValue({data:{product:match,message:'Check package'}});
 const onApply=vi.fn().mockRejectedValue(new Error('Photo could not be saved'));
 render(<ProductEntry initialBarcode="036000291452" onBarcode={vi.fn()} onApply={onApply} />);
 await screen.findByText('QA product');fireEvent.click(screen.getByRole('button',{name:'Use these details'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Photo could not be saved');expect(screen.getByRole('button',{name:'Use these details'})).toBeInTheDocument();
});
