import {stageCapture,pairCapture} from '@/offline/captures';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { ArrowLeftIcon, QrCodeIcon, CheckIcon, PlusIcon, XMarkIcon, BuildingStorefrontIcon, ExclamationTriangleIcon, PhotoIcon } from '@heroicons/react/24/outline';
import { formatCurrency } from '@/types';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Input';
import { Card } from '@/components/ui/Card';
import { BarcodeScanner } from '@/components/scanner/BarcodeScanner';
import { useAuthStore } from '@/stores/authStore';
import { useInventoryStore } from '@/stores/inventoryStore';
import { getDefaultCategories, getCategoryAttributes } from '@/data/shopTypes';
import { api } from '@/api/client';
import { useWorkspace } from '@/restaurant/shared';
import { ProductEntry, type ProductEntryDetails } from '@/components/ProductEntry';
import { DeviceHelp } from '@/components/DeviceHelp';

export function ProductForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = ['/pos', '/pos/mobile'].includes(location.state?.productReturnTo) ? location.state.productReturnTo as string : null;
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const initialBarcode = (searchParams.get('barcode') || '').slice(0, 128);
  const { shop } = useAuthStore();
  const workspace = useWorkspace();
  const canUseSuppliers = !!workspace.data?.navigation.some(n => n.href === '/suppliers');
  const { addProduct, updateProduct } = useInventoryStore();
  
  const isEdit = !!id;
  const [showScanner, setShowScanner] = useState(false);
  const [moreDetails, setMoreDetails] = useState(false);
  const [entryBusy, setEntryBusy] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const successHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (showSuccess) successHeading.current?.focus(); }, [showSuccess]);
  const [supplierLinkFailed, setSupplierLinkFailed] = useState(false);
  
  const [formData, setFormData] = useState({
    name: '',
    category: '',
    barcode: id ? '' : initialBarcode,
    costPrice: '',
    sellPrice: '',
    wholesalePrice: '',
    wholesaleMinQty: '',
    quantity: '',
    reorderAt: '10',
    unit: 'each',
    packSize: '',
    packPrice: ''
  });
  
  // Product photo. imageUrl is the persisted R2 url (saved on submit);
  // imagePreviewUrl is a local blob preview shown only while a new file is
  // uploading, then discarded in favor of the real url.
  const [imageUrl, setImageUrl] = useState('');
  const [captureId,setCaptureId]=useState<string|null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [imageUploadError, setImageUploadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  
  // Dynamic attributes state
  const [attributes, setAttributes] = useState<Record<string, string>>({});
  const [customAttributes, setCustomAttributes] = useState<Array<{ key: string; value: string }>>([]);
  
  // Supplier state
  const [supplierError, setSupplierError] = useState('');
  const [suppliersLoadedFor, setSuppliersLoadedFor] = useState<string>();
  const [supplierRetry, setSupplierRetry] = useState(0);
  const [suppliersChanged, setSuppliersChanged] = useState(false);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<Set<string>>(new Set());

  // Get products from store
  const { products } = useInventoryStore();
  
  // Get dynamic categories based on shop's business type
  const categories = useMemo(() => {
    return shop?.businessType ? getDefaultCategories(shop.businessType) : getDefaultCategories('general');
  }, [shop?.businessType]);
  
  // Get attribute fields for the selected category
  const categoryAttributeFields = useMemo(() => {
    return formData.category ? getCategoryAttributes(formData.category) : [];
  }, [formData.category]);

  // Load product data if editing (from store)
  useEffect(() => {
    if (isEdit && id) {
      const product = products.find(p => p.id === id);
      if (product) {
        setFormData({
          name: product.name,
          category: product.category || '',
          barcode: product.barcode || '',
          costPrice: product.costPrice.toString(),
          sellPrice: product.sellPrice.toString(),
          wholesalePrice: product.wholesalePrice?.toString() || '',
          wholesaleMinQty: product.wholesaleMinQty?.toString() || '',
          quantity: product.quantity.toString(),
          reorderAt: product.reorderAt.toString(),
          unit: product.unit,
          packSize: product.packSize?.toString() || '',
          packPrice: product.packPrice?.toString() || ''
        });
        setImageUrl(product.imageUrl || '');setCaptureId(product.captureId||null);

        // Load existing attributes
        if (product.attributes) {
          const definedFields = getCategoryAttributes(product.category || '');
          const definedKeys = definedFields.map(f => f.key);
          
          // Separate defined attributes from custom ones
          const defined: Record<string, string> = {};
          const custom: Array<{ key: string; value: string }> = [];
          
          Object.entries(product.attributes).forEach(([key, value]) => {
            if (definedKeys.includes(key)||key==='catalogueGtin') {
              defined[key] = String(value);
            } else {
              custom.push({ key, value: String(value) });
            }
          });
          
          setAttributes(defined);
          setCustomAttributes(custom);
        }
      }
    }
  }, [isEdit, id, products]);
  
  // Reset attributes when category changes (but keep custom ones)
  useEffect(() => {
    if (!isEdit) {
      setAttributes({});
    }
  }, [formData.category, isEdit]);

  // Optional supplier work loads only when requested, and never replaces a
  // failed lookup with an apparently successful empty list.
  useEffect(() => {
    const key = id || 'new';
    if (!moreDetails || !canUseSuppliers || suppliersLoadedFor === key) return;
    let current = true;
    setSupplierError('');
    const load = async () => {
      try {
        const response = await api.getSuppliers();
        if (!response.data || response.error) throw new Error(response.error || 'Suppliers could not load.');
        const links = isEdit && id ? await api.getProductSuppliers(id) : null;
        if (links && (!links.data || links.error)) throw new Error(links.error || 'Product suppliers could not load.');
        if (!current) return;
        setSuppliers(response.data);
        setSelectedSupplierIds(new Set(links?.data?.map(sp => sp.supplier?.id || sp.supplierId) || []));
        setSuppliersLoadedFor(key);
      } catch (error) {
        if (current) setSupplierError(error instanceof Error ? error.message : 'Suppliers could not load.');
      }
    };
    void load();
    return () => { current = false; };
  }, [moreDetails, canUseSuppliers, id, isEdit, suppliersLoadedFor, supplierRetry]);

  const toggleSupplier = (supplierId: string) => {
    const newSet = new Set(selectedSupplierIds);
    if (newSet.has(supplierId)) {
      newSet.delete(supplierId);
    } else {
      newSet.add(supplierId);
    }
    setSelectedSupplierIds(newSet);
    setSuppliersChanged(true);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const applyEntry = async (details: ProductEntryDetails, photo?: File) => {
    if (formData.barcode && details.barcode && formData.barcode.padStart(14, '0') !== details.barcode.padStart(14, '0'))
      throw new Error('The scanned barcode and photo barcode differ. Check the package and correct the barcode field before using this draft.');
    let nextImage = details.imageUrl;
    if (photo) {
      setIsUploadingImage(true);
      try {const capture=await stageCapture(photo);setCaptureId(capture.id);setImagePreviewUrl(URL.createObjectURL(capture.preview));nextImage=undefined;}
      finally{setIsUploadingImage(false);}
    }
    setFormData(prev => ({ ...prev, name: details.name || prev.name, category: details.category || prev.category,
      barcode: prev.barcode || details.barcode }));
    setCustomAttributes(prev => {
      const next = prev.filter(a => !['brand', 'Pack size'].includes(a.key));
      if (details.brand) next.push({ key: 'brand', value: details.brand });
      if (details.packLabel) next.push({ key: 'Pack size', value: details.packLabel });
      return next;
    });
    if (nextImage) setImageUrl(nextImage);
  };

  const handleBarcodeScan = (barcode: string) => {
    setFormData(prev => ({ ...prev, barcode }));
    setShowScanner(false);
  };

  const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file after a failure
    if (!file) return;

    setImageUploadError('');
    const objectUrl = URL.createObjectURL(file);
    setImagePreviewUrl(objectUrl);
    setIsUploadingImage(true);

    try {
      const capture=await stageCapture(file);setCaptureId(capture.id);setImageUrl('');
      setImagePreviewUrl(URL.createObjectURL(capture.preview));
    } catch (error) {
      setImageUploadError(error instanceof Error?error.message:'The photo could not be saved on this device.');setImagePreviewUrl(null);
    } finally {setIsUploadingImage(false);URL.revokeObjectURL(objectUrl);}
  };

  const handleRemoveImage = () => {
    setImageUrl('');setCaptureId(null);setImagePreviewUrl(null);
    setImageUploadError('');
  };

  const displayImageUrl = imagePreviewUrl || imageUrl;

  const validate = () => {
    const newErrors: Record<string, string> = {};
    
    if (!formData.name.trim()) {
      newErrors.name = 'Product name is required';
    }
    if (!formData.costPrice || parseFloat(formData.costPrice) < 0) {
      newErrors.costPrice = 'Valid cost price is required';
    }
    if (!formData.sellPrice || parseFloat(formData.sellPrice) < 0) {
      newErrors.sellPrice = 'Valid sell price is required';
    }
    if(attributes.catalogueGtin&&Number(formData.sellPrice)<=0)newErrors.sellPrice='Set a selling price before selling this synced product';
    if (parseFloat(formData.sellPrice) < parseFloat(formData.costPrice)) {
      newErrors.sellPrice = 'Sell price should be higher than cost price';
    }
    if (!isEdit && (!formData.quantity || !Number.isInteger(Number(formData.quantity)) || Number(formData.quantity) < 0)) {
      newErrors.quantity = 'Enter a whole stock quantity, including 0 if there is none.';
    }
    if (!formData.reorderAt || !Number.isInteger(Number(formData.reorderAt)) || Number(formData.reorderAt) < 0)
      newErrors.submit = 'Enter a whole number for the low-stock alert.';
    for (const [price, quantity, label] of [['wholesalePrice', 'wholesaleMinQty', 'wholesale'], ['packPrice', 'packSize', 'pack']] as const) {
      if (Boolean(formData[price]) !== Boolean(formData[quantity]))
        newErrors.submit = `Enter both the ${label} price and quantity, or leave both empty.`;
      else if (formData[quantity] && (!Number.isInteger(Number(formData[quantity])) || Number(formData[quantity]) < 1))
        newErrors.submit = `Enter a whole ${label} quantity of at least 1.`;
    }
    if (newErrors.submit) setMoreDetails(true);
    
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (entryBusy || isUploadingImage || !validate() || !shop) return;

    setIsSaving(true);
    // Clear any prior submit error from a previous attempt
    setErrors(prev => ({ ...prev, submit: '' }));
    setSupplierLinkFailed(false);

    try {
      // Combine defined attributes and custom attributes
      const allAttributes: Record<string, string | number> = Object.fromEntries(Object.entries(attributes).filter(([, value]) => value !== ''));
      customAttributes.forEach(attr => {
        if (attr.key && attr.value) {
          allAttributes[attr.key] = attr.value;
        }
      });
      
      if(captureId&&formData.barcode)await pairCapture(captureId,formData.barcode);
      const productData = {
        ...(captureId?{captureId}:isEdit?{captureId:null}:{}),
        shopId: shop.id,
        name: formData.name.trim(),
        category: formData.category || undefined,
        barcode: formData.barcode || undefined,
        attributes: Object.keys(allAttributes).length > 0 ? allAttributes : isEdit ? null : undefined,
        costPrice: parseFloat(formData.costPrice),
        sellPrice: parseFloat(formData.sellPrice),
        wholesalePrice: formData.wholesalePrice ? Number(formData.wholesalePrice) : isEdit ? null : undefined,
        wholesaleMinQty: formData.wholesaleMinQty ? Number(formData.wholesaleMinQty) : isEdit ? null : undefined,
        reorderAt: Number(formData.reorderAt),
        unit: formData.unit,
        // On create, the API's create schema rejects an empty-string
        // imageUrl (must be a valid uri or omitted) — only send it when set.
        // On update, an empty string is explicitly allowed and is how a
        // removed photo actually clears the stored value (omitting the key
        // entirely is a no-op for Prisma's update).
        ...(isEdit ? { imageUrl } : imageUrl ? { imageUrl } : {}),
        packSize: formData.packSize ? Number(formData.packSize) : isEdit ? null : undefined,
        packPrice: formData.packPrice ? Number(formData.packPrice) : isEdit ? null : undefined,
        isActive: true
      };

      let productId = id;
      
      if (isEdit && id) {
        await updateProduct(id, productData);
      } else {
        productId = await addProduct({ ...productData, quantity: parseInt(formData.quantity) });
      }

      // Save suppliers if any selected. A supplier-link failure is a PARTIAL
      // failure: the product itself saved, so surface a non-blocking warning
      // rather than failing the whole save (or pretending it fully succeeded).
      let supplierFailed = false;
      if (productId && canUseSuppliers && (selectedSupplierIds.size > 0 || suppliersChanged)) {
        try {
          const response = await api.setProductSuppliers(productId, Array.from(selectedSupplierIds));
          if (!response || response.error) throw new Error(response?.error || 'Supplier links could not be saved.');
        } catch (error) {
          console.error('Failed to save suppliers:', error);
          supplierFailed = true;
        }
      }

      setSupplierLinkFailed(supplierFailed);
      setShowSuccess(true);

    } catch (error) {
      // The product save itself failed (duplicate barcode, validation, auth,
      // 5xx, …). Surface it loudly — do NOT navigate away or show success.
      console.error('Failed to save product:', error);
      setErrors(prev => ({
        ...prev,
        submit: error instanceof Error && error.message
          ? error.message
          : 'Failed to save product. Please try again.',
      }));
    } finally {
      setIsSaving(false);
    }
  };

  if (showSuccess) return <section className="max-w-2xl mx-auto space-y-4 py-4">
    <h1 ref={successHeading} tabIndex={-1} className="text-2xl font-semibold">Product {isEdit ? 'updated' : 'added'}</h1>
    <p>{formData.name} is saved on this device. Sync status is shown above.</p>
    {supplierLinkFailed && <p role="alert" className="border border-warn p-3">The product saved, but suppliers could not be linked. Open it again to retry the supplier links.</p>}
    <div className="flex flex-wrap gap-3">
      {returnTo === '/pos/mobile' ? <Button onClick={() => navigate(-1)}>Continue scanning</Button>
        : workspace.data?.navigation.some(n => n.href === '/pos') && <Button onClick={() => navigate('/pos', { replace: true, state: { productSearch: formData.barcode || formData.name } })}>{returnTo ? 'Back to selling' : 'Go to till'}</Button>}
      <Button variant="secondary" onClick={() => navigate('/products', { replace: true })}>Back to products</Button>
    </div>
  </section>;

  return (
    <div className="max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-4 mb-4">
        <button
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="p-2 hover:bg-sand rounded-sharp"
        >
          <ArrowLeftIcon className="w-5 h-5 text-mute" />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-ink">
            {isEdit ? 'Edit Product' : 'Add Product'}
          </h1>
          <p className="text-mute mt-1">
            {isEdit ? 'Change the details you need.' : 'Name, prices and stock.'}
          </p>
        </div>
        <DeviceHelp compact />
      </div>

      {!isEdit && <ProductEntry initialBarcode={initialBarcode} onBarcode={barcode => setFormData(prev => ({ ...prev, barcode }))} onApply={applyEntry} onBusyChange={setEntryBusy} />}
      <form onSubmit={handleSubmit} onInvalidCapture={e => { const details = (e.target as HTMLElement).closest('details'); if (details) { details.setAttribute('open', ''); setMoreDetails(true); } }}>
        <Card className="space-y-4">
            <Input
              label="Product Name"
              name="name"
              value={formData.name}
              onChange={handleChange}
              placeholder="e.g., Bread (White)"
              error={errors.name}
            />
            {formData.barcode && <p className="text-xs text-mute">Barcode: {formData.barcode}</p>}

            <div className="grid grid-cols-2 gap-4">
              <Input label={`Selling price${shop?.currencySymbol ? ` (${shop.currencySymbol})` : ''}`} name="sellPrice" type="number" inputMode="decimal" step="0.01" min="0" value={formData.sellPrice} onChange={handleChange} placeholder="0.00" error={errors.sellPrice} />
              <Input label={`Cost price${shop?.currencySymbol ? ` (${shop.currencySymbol})` : ''}`}
                hint="Per item" name="costPrice" type="number" inputMode="decimal" step="0.01" min="0" value={formData.costPrice} onChange={handleChange} placeholder="0.00" error={errors.costPrice} />
            </div>
              {isEdit ? (
                <p className="text-sm text-mute">Change stock from the Stock screen.</p>
              ) : <Input
                label="Stock on hand"
                name="quantity"
                type="number"
                min="0"
                value={formData.quantity}
                onChange={handleChange}
                placeholder="0"
                error={errors.quantity}
              />}

          <details className="border-t border-line pt-4" open={moreDetails} onToggle={e => setMoreDetails(e.currentTarget.open)}>
            <summary className="cursor-pointer text-sm font-medium text-mute py-2">More details <span className="font-normal">(optional)</span></summary>
            <div className="space-y-6 pt-5">
          {/* Photo */}
          <div className="space-y-4">
            <h3 className="font-semibold text-ink">Product Photo</h3>

            <div className="flex items-center gap-4">
              <div className="relative w-20 h-20 rounded-sharp bg-shade/50 border border-line-strong overflow-hidden flex items-center justify-center shrink-0">
                {displayImageUrl ? (
                  <img
                    src={displayImageUrl}
                    alt="Product preview"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <PhotoIcon className="w-8 h-8 text-mist" />
                )}
                {isUploadingImage && (
                  <div className="absolute inset-0 bg-black/60 flex items-center justify-center">
                    <span className="w-4 h-4 border-2 border-cream border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
              </div>

              <div className="flex flex-col items-start gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isUploadingImage}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {isUploadingImage ? 'Uploading…' : displayImageUrl ? 'Replace Photo' : 'Add Photo'}
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  className="hidden"
                  onChange={handleImageSelect}
                  aria-label="Product photo"
                />
                {(imageUrl||captureId) && !isUploadingImage && (
                  <button
                    type="button"
                    onClick={handleRemoveImage}
                    className="text-sm text-bad hover:text-bad"
                  >
                    Remove photo
                  </button>
                )}
              </div>
            </div>

            {imageUploadError && (
              <div
                role="alert"
                className="flex items-start gap-3 p-3 rounded-sharp bg-bad/10 border border-bad/30"
              >
                <ExclamationTriangleIcon className="w-5 h-5 text-bad shrink-0 mt-0.5" />
                <p className="text-sm text-bad">{imageUploadError}</p>
              </div>
            )}
          </div>

          {/* Basic Info */}
          <div className="space-y-4">
            <h3 className="font-semibold text-ink">Category & barcode</h3>

            <Select
              label="Category"
              name="category"
              value={formData.category}
              onChange={handleChange}
              options={[
                { value: '', label: 'Select category' },
                ...Array.from(new Set([...categories, ...(formData.category ? [formData.category] : [])])).map(cat => ({ value: cat, label: cat }))
              ]}
            />
            
            {/* Dynamic Attributes based on Category */}
            {formData.category && categoryAttributeFields.length > 0 && (
              <div className="p-4 bg-shade/30 rounded-sharp space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-medium text-brick">
                    {formData.category} Details
                  </h4>
                  <span className="text-xs text-mist">Optional</span>
                </div>
                
                <div className="grid grid-cols-2 gap-3">
                  {categoryAttributeFields.map((field) => (
                    <div key={field.key}>
                      <label className="block text-xs font-medium text-mute mb-1">
                        {field.label} {field.unit && <span className="text-mist">({field.unit})</span>}
                      </label>
                      {field.type === 'select' && field.options ? (
                        <select
                          value={attributes[field.key] || ''}
                          onChange={(e) => setAttributes(prev => ({ ...prev, [field.key]: e.target.value }))}
                          className="w-full px-3 py-2 bg-shade border border-line-strong rounded-sharp text-ink text-sm focus:outline-none focus:ring-2 focus:ring-ink"
                        >
                          <option value="">Select...</option>
                          {field.options.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type={field.type}
                          value={attributes[field.key] || ''}
                          onChange={(e) => setAttributes(prev => ({ ...prev, [field.key]: e.target.value }))}
                          placeholder={field.placeholder}
                          className="w-full px-3 py-2 bg-shade border border-line-strong rounded-sharp text-ink text-sm placeholder-mist focus:outline-none focus:ring-2 focus:ring-ink"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
            
            {/* Custom Attributes */}
            {formData.category && (
              <div className="space-y-3">
                {customAttributes.map((attr, idx) => (
                  <div key={idx} className="flex gap-2 items-end">
                    <div className="flex-1">
                      <label className="block text-xs text-mute mb-1">Attribute</label>
                      <input
                        type="text"
                        value={attr.key}
                        onChange={(e) => {
                          const updated = [...customAttributes];
                          updated[idx].key = e.target.value;
                          setCustomAttributes(updated);
                        }}
                        placeholder="e.g., Color"
                        className="w-full px-3 py-2 bg-shade border border-line-strong rounded-sharp text-ink text-sm"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="block text-xs text-mute mb-1">Value</label>
                      <input
                        type="text"
                        value={attr.value}
                        onChange={(e) => {
                          const updated = [...customAttributes];
                          updated[idx].value = e.target.value;
                          setCustomAttributes(updated);
                        }}
                        placeholder="e.g., Black"
                        className="w-full px-3 py-2 bg-shade border border-line-strong rounded-sharp text-ink text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setCustomAttributes(prev => prev.filter((_, i) => i !== idx))}
                      className="p-2 text-bad hover:bg-bad/20 rounded-sharp"
                    >
                      <XMarkIcon className="w-5 h-5" />
                    </button>
                  </div>
                ))}
                
                <button
                  type="button"
                  onClick={() => setCustomAttributes(prev => [...prev, { key: '', value: '' }])}
                  className="flex items-center gap-2 text-sm text-brick hover:text-brick"
                >
                  <PlusIcon className="w-4 h-4" />
                  Add custom attribute
                </button>
              </div>
            )}
            
            <div>
              <label className="block text-sm font-medium text-body mb-1.5">
                Barcode (Optional)
              </label>
              <div className="flex gap-2">
                <Input
                  onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                  name="barcode"
                  value={formData.barcode}
                  onChange={handleChange}
                  placeholder="Scan or enter barcode"
                  className="flex-1"
                />
                <Button 
                  type="button"
                  variant="secondary"
                  onClick={() => setShowScanner(true)}
                >
                  <QrCodeIcon className="w-5 h-5" />
                </Button>
              </div>
            </div>
          </div>

          {/* Stock */}
          <div className="space-y-4">
            <h3 className="font-semibold text-ink">Stock</h3>
            
            <div className="grid grid-cols-2 gap-4">
              <Input
                label="Reorder At"
                name="reorderAt"
                type="number"
                min="0"
                value={formData.reorderAt}
                onChange={handleChange}
                placeholder="10"
                hint="Low stock alert threshold"
              />
            </div>
            
            <Select
              label="Unit"
              name="unit"
              value={formData.unit}
              onChange={handleChange}
              options={[
                { value: 'each', label: 'Each' },
                { value: 'kg', label: 'Kilogram (kg)' },
                { value: 'litre', label: 'Litre (L)' },
                { value: 'pack', label: 'Pack' },
                { value: 'box', label: 'Box' }
              ]}
            />
          </div>

          {/* Wholesale Pricing (Optional) */}
          <div className="space-y-4">
            <div>
              <h3 className="font-semibold text-ink">Wholesale Pricing</h3>
              <p className="text-sm text-mute mt-1">
                Optional: Set bulk pricing for wholesale customers
              </p>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <Input
                label="Wholesale Price (E)"
                name="wholesalePrice"
                type="number"
                step="0.01"
                min="0"
                value={formData.wholesalePrice}
                onChange={handleChange}
                placeholder="e.g., 8.50"
                hint="Bulk price per unit"
              />
              
              <Input
                label="Min. Quantity"
                name="wholesaleMinQty"
                type="number"
                min="1"
                value={formData.wholesaleMinQty}
                onChange={handleChange}
                placeholder="e.g., 10"
                hint="Min qty for wholesale"
              />
            </div>
            
            {formData.wholesalePrice && formData.wholesaleMinQty && formData.sellPrice && (
              <div className="p-3 bg-shade/30 rounded-sharp">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-mute">Wholesale discount</span>
                  <span className="font-semibold text-body">
                    {(() => {
                      const retail = parseFloat(formData.sellPrice);
                      const wholesale = parseFloat(formData.wholesalePrice);
                      const discount = ((retail - wholesale) / retail * 100).toFixed(0);
                      return wholesale < retail 
                        ? `${discount}% off retail (${formatCurrency(retail - wholesale)} savings/unit)`
                        : 'No discount';
                    })()}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Pack Pricing (Optional) */}
          <div className="space-y-4">
            <div>
              <h3 className="font-semibold text-ink">Pack Pricing</h3>
              <p className="text-sm text-mute mt-1">
                Optional: Configure if this product can be sold in packs (e.g., 6-pack of drinks)
              </p>
            </div>
            
            <div className="grid grid-cols-2 gap-4">
              <Input
                label="Pack Size"
                name="packSize"
                type="number"
                min="1"
                value={formData.packSize}
                onChange={handleChange}
                placeholder="e.g., 6"
                hint="Units per pack"
              />
              
              <Input
                label="Pack Price (E)"
                name="packPrice"
                type="number"
                step="0.01"
                min="0"
                value={formData.packPrice}
                onChange={handleChange}
                placeholder="e.g., 80.00"
                hint="Price for full pack"
              />
            </div>
            
            {formData.packSize && formData.packPrice && formData.sellPrice && (
              <div className="p-3 bg-shade/30 rounded-sharp">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-mute">Pack savings</span>
                  <span className="font-semibold text-ok">
                    {(() => {
                      const singleTotal = parseFloat(formData.sellPrice) * parseInt(formData.packSize);
                      const packPrice = parseFloat(formData.packPrice);
                      const savings = singleTotal - packPrice;
                      const savingsPercent = ((savings / singleTotal) * 100).toFixed(0);
                      return savings > 0 
                        ? `${formatCurrency(savings)} off (${savingsPercent}% discount)`
                        : savings < 0 
                          ? `${formatCurrency(Math.abs(savings))} premium`
                          : 'No discount';
                    })()}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Suppliers (Optional) */}
          {supplierError && <div role="alert" className="text-sm text-bad"><p>{supplierError}</p><button type="button" className="underline" onClick={() => setSupplierRetry(n => n + 1)}>Retry suppliers</button></div>}
          {canUseSuppliers && suppliers.length > 0 && (
            <div className="space-y-4">
              <div>
                <h3 className="font-semibold text-ink flex items-center gap-2">
                  <BuildingStorefrontIcon className="w-5 h-5 text-brick" />
                  Suppliers
                </h3>
                <p className="text-sm text-mute mt-1">
                  Select suppliers that provide this product
                </p>
              </div>
              
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                {suppliers.map((supplier) => {
                  const isSelected = selectedSupplierIds.has(supplier.id);
                  return (
                    <div
                      key={supplier.id}
                      onClick={() => toggleSupplier(supplier.id)}
                      className={`p-2 rounded-sharp border cursor-pointer transition-colors flex items-center gap-2 ${
                        isSelected
                          ? 'bg-wash border-ink/50'
                          : 'bg-sand border-line hover:border-line-strong'
                      }`}
                    >
                      {isSelected && (
                        <div className="w-5 h-5 bg-brand rounded-full flex items-center justify-center shrink-0">
                          <CheckIcon className="w-3 h-3 text-ink" />
                        </div>
                      )}
                      <span className={`text-sm truncate ${isSelected ? 'text-brick' : 'text-body'}`}>
                        {supplier.name}
                      </span>
                    </div>
                  );
                })}
              </div>
              
              {selectedSupplierIds.size > 0 && (
                <p className="text-xs text-brick">
                  {selectedSupplierIds.size} supplier{selectedSupplierIds.size !== 1 ? 's' : ''} selected
                </p>
              )}
            </div>
          )}

            </div>
          </details>
          {/* Submit error */}
          {errors.submit && (
            <div
              role="alert"
              className="flex items-start gap-3 p-3 rounded-sharp bg-bad/10 border border-bad/30"
            >
              <ExclamationTriangleIcon className="w-5 h-5 text-bad shrink-0 mt-0.5" />
              <p className="text-sm text-bad">{errors.submit}</p>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-4 border-t border-line">
            <Button
              type="submit"
              variant="primary"
              isLoading={isSaving}
              disabled={isUploadingImage || entryBusy}
              className="flex-1"
            >
              {isEdit ? 'Update Product' : 'Add Product'}
            </Button>
          </div>
        </Card>
      </form>

      {/* Barcode Scanner */}
      {showScanner && (
        <BarcodeScanner
          onScan={handleBarcodeScan}
          onClose={() => setShowScanner(false)}
        />
      )}


    </div>
  );
}
