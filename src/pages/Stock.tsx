import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowDownTrayIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  ArrowUpIcon,
  ArrowDownIcon,
  ClockIcon,
  CheckCircleIcon,
  PencilSquareIcon,
  BoltIcon,
  ShoppingCartIcon,
} from '@heroicons/react/24/outline';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Badge } from '@/components/ui/Badge';
import { Card, CardHeader } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Toast } from '@/components/ui/Toast';
import { useToast } from '@/components/ui/useToast';
import { useAuthStore } from '@/stores/authStore';
import { useInventoryStore } from '@/stores/inventoryStore';
import { formatCurrency, formatRelativeTime, type Product, type StockLog } from '@/types';
import api, { type ReorderSuggestion } from '@/api/client';

// Adjustment types supported by API
type AdjustmentType = 'ADJUSTMENT' | 'DAMAGED' | 'EXPIRED' | 'TRANSFER' | 'RETURN';

const ADJUSTMENT_TYPES: { value: AdjustmentType; label: string }[] = [
  { value: 'ADJUSTMENT', label: 'Stock Correction' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'RETURN', label: 'Customer Return' },
  { value: 'TRANSFER', label: 'Transfer' },
];

export function Stock() {
  const { shop } = useAuthStore();
  const { products, stockLogs, loadAll, receiveStock } = useInventoryStore();
  const { toast, showToast, dismissToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all');

  // Sales-velocity reorder suggestions
  const [suggestions, setSuggestions] = useState<ReorderSuggestion[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  
  // Product history modal
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [productHistory, setProductHistory] = useState<StockLog[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequest = useRef(0);
  useEffect(() => () => { historyRequest.current++; }, []);
  
  // Receive stock modal
  const [showReceive, setShowReceive] = useState(false);
  const [receiveProduct, setReceiveProduct] = useState<string>('');
  const [receiveQty, setReceiveQty] = useState('');
  const [receiveCostPrice, setReceiveCostPrice] = useState('');
  const [receiveNote, setReceiveNote] = useState('');
  const [isReceiving, setIsReceiving] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [receiveErrors, setReceiveErrors] = useState<Record<string, string>>({});
  
  // Adjust stock modal
  const [showAdjust, setShowAdjust] = useState(false);
  const [adjustProduct, setAdjustProduct] = useState<string>('');
  const [adjustType, setAdjustType] = useState<AdjustmentType>('ADJUSTMENT');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustDirection, setAdjustDirection] = useState<'add' | 'remove'>('remove');
  const [adjustNote, setAdjustNote] = useState('');
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [adjustErrors, setAdjustErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (shop) {
      loadAll(shop.id);
    }
  }, [shop, loadAll]);

  // Deep-links into this page reuse it instead of dead sub-routes:
  //  - { openReceive: true } (Dashboard "Receive Stock") opens the receive modal
  //    in place of a dead /stock/receive route.
  //  - { showAlerts: true } (TopBar bell "View all alerts" + Dashboard low-stock
  //    card) lands on the low-stock filter in place of a dead /stock/alerts
  //    route — the alerts banner + reorder suggestions already render up top.
  // Clear the history state after so a refresh / back-nav doesn't re-trigger it.
  useEffect(() => {
    const state = location.state as
      | { openReceive?: boolean; openAdjust?: boolean; showAlerts?: boolean; stockDraft?: { productId: string; quantity: number; costPrice?: number; note?: string; direction?: 'add' | 'remove' } }
      | null;
    if (state?.openReceive) {
      setShowReceive(true);
      if (state.stockDraft) {
        setReceiveProduct(state.stockDraft.productId);
        setReceiveQty(String(state.stockDraft.quantity));
        setReceiveCostPrice(state.stockDraft.costPrice === undefined ? '' : String(state.stockDraft.costPrice));
        setReceiveNote(state.stockDraft.note || '');
      }
    }
    if (state?.openAdjust && state.stockDraft) {
      setAdjustProduct(state.stockDraft.productId);
      setAdjustQty(String(state.stockDraft.quantity));
      setAdjustDirection(state.stockDraft.direction || 'remove');
      setAdjustNote(state.stockDraft.note || '');
      setShowAdjust(true);
    }
    if (state?.showAlerts) setFilter('low');
    if (state?.openReceive || state?.openAdjust || state?.showAlerts) {
      navigate(location.pathname, { replace: true, state: null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state]);

  // Load sales-velocity reorder suggestions
  const loadSuggestions = useCallback(async () => {
    setLoadingSuggestions(true);
    const { data, error } = await api.getReorderSuggestions();
    setLoadingSuggestions(false);
    if (error) {
      showToast(error, 'error');
      setSuggestions([]);
      return;
    }
    setSuggestions(data?.items || []);
  }, [showToast]);

  useEffect(() => {
    if (shop) loadSuggestions();
  }, [shop, loadSuggestions]);

  // Push a suggestion into a new Purchase Order with the qty prefilled.
  const reorderViaPO = (s: ReorderSuggestion) => {
    navigate('/purchase-orders', {
      state: {
        prefillLine: {
          productId: s.productId,
          productName: s.name,
          qtyOrdered: s.suggestedReorderQty,
          unitCost: s.costPrice,
        },
      },
    });
  };

  // Only the most recent selection or retry may update the history modal.
  const handleProductClick = async (product: Product) => {
    const request = ++historyRequest.current;
    setSelectedProduct(product);
    setProductHistory([]);
    setHistoryError(null);
    setLoadingHistory(true);

    try {
      const { data, error } = await api.getStockLogs(product.id);
      if (request !== historyRequest.current) return;
      if (error || !data) {
        setHistoryError(error || 'The server returned no stock history.');
      } else {
        setProductHistory(data);
      }
    } catch (error) {
      if (request !== historyRequest.current) return;
      setHistoryError(error instanceof Error ? error.message : 'Unable to load stock history.');
    }
    if (request === historyRequest.current) setLoadingHistory(false);
  };

  const closeHistory = () => {
    historyRequest.current++;
    setSelectedProduct(null);
    setProductHistory([]);
    setHistoryError(null);
    setLoadingHistory(false);
  };

  // Receive stock validation
  const validateReceive = (): boolean => {
    const errors: Record<string, string> = {};
    
    if (!receiveProduct) {
      errors.product = 'Please select a product';
    }
    if (!receiveQty) {
      errors.quantity = 'Quantity is required';
    } else if (parseInt(receiveQty) <= 0) {
      errors.quantity = 'Quantity must be greater than 0';
    }
    // Cost price is optional, but if entered it must be a valid non-negative number.
    if (receiveCostPrice.trim() !== '') {
      const cost = parseFloat(receiveCostPrice);
      if (isNaN(cost) || cost < 0) {
        errors.costPrice = 'Enter a valid cost price (0 or more)';
      }
    }

    setReceiveErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Receive stock handler — routes through the purpose-built receive endpoint so
  // an updated supplier cost is persisted (adjustStock is for shrinkage/counts).
  const handleReceiveStock = async () => {
    if (!validateReceive()) return;

    setIsReceiving(true);
    try {
      const costPrice =
        receiveCostPrice.trim() !== '' ? parseFloat(receiveCostPrice) : undefined;
      await receiveStock(
        receiveProduct,
        parseInt(receiveQty),
        receiveNote || 'Stock received',
        costPrice,
      );
      setShowReceive(false);
      setReceiveProduct('');
      setReceiveQty('');
      setReceiveCostPrice('');
      setReceiveNote('');
      setReceiveErrors({});
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 2000);

      // Reload data
      if (shop) await loadAll(shop.id);
      await loadSuggestions();
    } catch (e) {
      console.error('Failed to receive stock:', e);
      setReceiveErrors({ submit: e instanceof Error ? e.message : 'Failed to receive stock. Please try again.' });
    }
    setIsReceiving(false);
  };

  // Adjust stock validation
  const validateAdjust = (): boolean => {
    const errors: Record<string, string> = {};
    
    if (!adjustProduct) {
      errors.product = 'Please select a product';
    }
    if (!adjustQty) {
      errors.quantity = 'Quantity is required';
    } else if (parseInt(adjustQty) <= 0) {
      errors.quantity = 'Quantity must be greater than 0';
    } else if (adjustDirection === 'remove') {
      const product = products.find(p => p.id === adjustProduct);
      if (product && parseInt(adjustQty) > product.quantity) {
        errors.quantity = `Cannot remove more than current stock (${product.quantity})`;
      }
    }
    if (!adjustNote.trim()) {
      errors.note = 'Please provide a reason for this adjustment';
    }
    
    setAdjustErrors(errors);
    return Object.keys(errors).length === 0;
  };

  // Adjust stock handler
  const handleAdjustStock = async () => {
    if (!validateAdjust()) return;
    
    setIsAdjusting(true);
    try {
      const qty = parseInt(adjustQty);
      const finalQty = adjustDirection === 'remove' ? -qty : qty;
      
      // Call API directly for adjustment types
      const adjusted = await api.adjustStock(adjustProduct, {
        type: adjustType,
        quantity: finalQty,
        note: adjustNote
      });
      if (adjusted.error || !adjusted.data) throw new Error(adjusted.error || 'Stock adjustment was not confirmed.');
      
      setShowAdjust(false);
      setAdjustProduct('');
      setAdjustType('ADJUSTMENT');
      setAdjustQty('');
      setAdjustDirection('remove');
      setAdjustNote('');
      setAdjustErrors({});
      setShowSuccess(true);
      setTimeout(() => setShowSuccess(false), 2000);
      
      // Reload data
      if (shop) await loadAll(shop.id);
      await loadSuggestions();
    } catch (e) {
      console.error('Failed to adjust stock:', e);
      setAdjustErrors({ submit: e instanceof Error ? e.message : 'Failed to adjust stock. Please try again.' });
    }
    setIsAdjusting(false);
  };

  // Filter products
  const filteredProducts = products.filter(p => {
    const matchesSearch = !searchQuery || 
      p.name.toLowerCase().includes(searchQuery.toLowerCase());
    
    if (filter === 'low') return matchesSearch && p.quantity > 0 && p.quantity <= p.reorderAt;
    if (filter === 'out') return matchesSearch && p.quantity === 0;
    return matchesSearch;
  });

  // Sort by stock level (lowest first)
  const sortedProducts = [...filteredProducts].sort((a, b) => a.quantity - b.quantity);

  // Calculate totals
  const totalValue = products.reduce((sum, p) => sum + (p.costPrice * p.quantity), 0);
  const lowStockCount = products.filter(p => p.quantity > 0 && p.quantity <= p.reorderAt).length;
  const outOfStockCount = products.filter(p => p.quantity === 0).length;

  // Get low stock alerts from products
  const lowStockAlerts = products.filter(p => p.quantity <= p.reorderAt);

  // Receive-modal margin preview: how this receive's cost affects profitability.
  // Uses the entered cost when provided, else the product's current cost.
  const receiveSelectedProduct = products.find(p => p.id === receiveProduct);
  const receiveEffectiveCost =
    receiveCostPrice.trim() !== '' && !isNaN(parseFloat(receiveCostPrice))
      ? parseFloat(receiveCostPrice)
      : receiveSelectedProduct?.costPrice ?? 0;
  const receiveMarginPreview = (() => {
    if (!receiveSelectedProduct) return null;
    const sell = receiveSelectedProduct.sellPrice;
    const profit = sell - receiveEffectiveCost;
    const marginPct = sell > 0 ? (profit / sell) * 100 : null;
    const costChanged =
      receiveCostPrice.trim() !== '' &&
      !isNaN(parseFloat(receiveCostPrice)) &&
      parseFloat(receiveCostPrice) !== receiveSelectedProduct.costPrice;
    return { sell, profit, marginPct, costChanged };
  })();

  return (
    <div className="space-y-6">
      <div className="border border-line p-4 flex flex-wrap items-center justify-between gap-3">
        <div><p className="eyebrow">Yebo AI · inventory tools</p><p className="text-sm mt-2">Ask what to restock, check slow stock, or prepare a receipt for review.</p></div>
        <Link className="btn btn-secondary min-h-11" to="/assistant?ask=What%20should%20I%20restock%20for%20the%20next%207%20days%3F%20Check%20stock%2C%20sales%20velocity%20and%20suppliers.">Ask about my inventory →</Link>
      </div>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Stock Management</h1>
          <p className="text-mute mt-1">
            Track and manage your inventory levels
          </p>
        </div>
        <div className="flex gap-2">
          <Button 
            variant="secondary" 
            leftIcon={<PencilSquareIcon className="w-5 h-5" />}
            onClick={() => setShowAdjust(true)}
          >
            Adjust Stock
          </Button>
          <Button 
            variant="primary" 
            leftIcon={<ArrowDownTrayIcon className="w-5 h-5" />}
            onClick={() => setShowReceive(true)}
          >
            Receive Stock
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <p className="text-sm text-mute">Total Products</p>
          <p className="text-2xl font-bold text-ink mt-1">{products.length}</p>
        </Card>
        <Card>
          <p className="text-sm text-mute">Total Stock Value</p>
          <p className="m text-2xl font-bold text-ink mt-1">{formatCurrency(totalValue)}</p>
        </Card>
        <Card accent onClick={() => setFilter('low')} hover>
          <p className="text-sm text-mute">Low Stock</p>
          <p className="text-2xl font-bold text-brick mt-1">{lowStockCount}</p>
        </Card>
        <Card accent onClick={() => setFilter('out')} hover>
          <p className="text-sm text-mute">Out of Stock</p>
          <p className="text-2xl font-bold text-bad mt-1">{outOfStockCount}</p>
        </Card>
      </div>

      {/* Stock Alerts Banner */}
      {lowStockAlerts.length > 0 && (
        <Card className="bg-bad/10 border-bad/30">
          <div className="flex items-start gap-3">
            <ExclamationTriangleIcon className="w-6 h-6 text-bad flex-shrink-0 mt-1" />
            <div className="flex-1">
              <p className="font-semibold text-ink mb-2">
                {lowStockAlerts.length} Stock Alert{lowStockAlerts.length > 1 ? 's' : ''}
              </p>
              <div className="space-y-2">
                {lowStockAlerts.slice(0, 5).map(p => (
                  <div key={p.id} className="flex items-center justify-between bg-sand/50 p-2 rounded-sharp">
                    <div>
                      <p className="text-ink font-medium">{p.name}</p>
                      <p className="text-xs text-mute">{p.category}</p>
                    </div>
                    <div className="text-right">
                      <p className={`font-bold ${p.quantity === 0 ? 'text-bad' : 'text-brick'}`}>
                        {p.quantity === 0 ? 'OUT OF STOCK' : `Only ${p.quantity} left`}
                      </p>
                      <Button 
                        size="sm" 
                        variant="primary"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReceiveProduct(p.id);
                          setShowReceive(true);
                        }}
                      >
                        Restock
                      </Button>
                    </div>
                  </div>
                ))}
                {lowStockAlerts.length > 5 && (
                  <p className="text-sm text-mute text-center">
                    +{lowStockAlerts.length - 5} more items need attention
                  </p>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* Reorder Suggestions (sales-velocity driven) */}
      <Card>
        <div className="mb-4">
          <h3 className="text-lg font-semibold text-ink flex items-center gap-2">
            <BoltIcon className="w-5 h-5 text-brick" />
            Reorder Suggestions
          </h3>
          <p className="text-sm text-mute mt-0.5">
            Predicted stock-outs from your sales velocity (last 30 days)
          </p>
        </div>

        {loadingSuggestions ? (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-ink"></div>
          </div>
        ) : suggestions.length === 0 ? (
          <div className="py-8 text-center">
            <CheckCircleIcon className="w-10 h-10 mx-auto mb-2 text-ok/70" />
            <p className="text-mute">No reorders needed right now</p>
            <p className="text-sm text-mist">
              Nothing is predicted to run out soon or below its reorder point.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-line">
                  <th className="text-left py-3 px-4 text-sm font-medium text-mute">Product</th>
                  <th className="text-center py-3 px-4 text-sm font-medium text-mute">In Stock</th>
                  <th className="text-center py-3 px-4 text-sm font-medium text-mute">Sales/Day</th>
                  <th className="text-center py-3 px-4 text-sm font-medium text-mute">Runs Out In</th>
                  <th className="text-center py-3 px-4 text-sm font-medium text-mute">Suggested Qty</th>
                  <th className="text-right py-3 px-4 text-sm font-medium text-mute">Action</th>
                </tr>
              </thead>
              <tbody>
                {suggestions.map((s) => {
                  const urgent = s.daysOfCover !== null && s.daysOfCover <= 3;
                  return (
                    <tr key={s.productId} className="border-b border-line/50">
                      <td className="py-3 px-4">
                        <p className="font-medium text-ink">{s.name}</p>
                        {s.category && <p className="text-xs text-mist">{s.category}</p>}
                      </td>
                      <td className="py-3 px-4 text-center text-body">
                        {s.quantity} {s.unit}
                      </td>
                      <td className="py-3 px-4 text-center text-body">
                        {s.velocityPerDay > 0 ? s.velocityPerDay.toFixed(2) : '—'}
                      </td>
                      <td className="py-3 px-4 text-center">
                        {s.daysOfCover === null ? (
                          <Badge variant="warning">Below reorder</Badge>
                        ) : (
                          <span className={`font-semibold ${urgent ? 'text-bad' : 'text-brick'}`}>
                            {s.daysOfCover === 0
                              ? 'Out now'
                              : `~${s.daysOfCover} day${s.daysOfCover === 1 ? '' : 's'}`}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="font-bold text-ink">{s.suggestedReorderQty}</span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="flex justify-end gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setReceiveProduct(s.productId);
                              if (s.suggestedReorderQty > 0) setReceiveQty(String(s.suggestedReorderQty));
                              setShowReceive(true);
                            }}
                          >
                            Receive
                          </Button>
                          {s.suggestedReorderQty > 0 && (
                            <Button
                              size="sm"
                              variant="primary"
                              leftIcon={<ShoppingCartIcon className="w-4 h-4" />}
                              onClick={() => reorderViaPO(s)}
                            >
                              Create PO
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Search and Filter */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex-1">
          <Input
            placeholder="Search products..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            leftIcon={<MagnifyingGlassIcon className="w-5 h-5" />}
          />
        </div>
        <div className="flex gap-2">
          <Button
            variant={filter === 'all' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setFilter('all')}
          >
            All
          </Button>
          <Button
            variant={filter === 'low' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setFilter('low')}
          >
            Low Stock
          </Button>
          <Button
            variant={filter === 'out' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => setFilter('out')}
          >
            Out of Stock
          </Button>
        </div>
      </div>

      {/* Stock Table */}
      <Card>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-line">
                <th className="text-left py-3 px-4 text-sm font-medium text-mute">Product</th>
                <th className="text-center py-3 px-4 text-sm font-medium text-mute">Current Stock</th>
                <th className="text-center py-3 px-4 text-sm font-medium text-mute">Reorder At</th>
                <th className="text-right py-3 px-4 text-sm font-medium text-mute">Value</th>
                <th className="text-center py-3 px-4 text-sm font-medium text-mute">Status</th>
              </tr>
            </thead>
            <tbody>
              {sortedProducts.map((product) => {
                const isLowStock = product.quantity > 0 && product.quantity <= product.reorderAt;
                const isOutOfStock = product.quantity === 0;
                const stockValue = product.costPrice * product.quantity;

                return (
                  <tr 
                    key={product.id} 
                    className="border-b border-line/50 cursor-pointer hover:bg-shade/50 transition-colors"
                    onClick={() => handleProductClick(product)}
                  >
                    <td className="py-3 px-4">
                      <div>
                        <p className="font-medium text-ink">{product.name}</p>
                        {product.category && (
                          <p className="text-xs text-mist">{product.category}</p>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className={`font-semibold ${
                        isOutOfStock ? 'text-bad' :
                        isLowStock ? 'text-brick' : 'text-ink'
                      }`}>
                        {product.quantity} {product.unit}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center text-mute">
                      {product.reorderAt}
                    </td>
                    <td className="m py-3 px-4 text-right text-body">
                      {formatCurrency(stockValue)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      <Badge 
                        variant={isOutOfStock ? 'danger' : isLowStock ? 'warning' : 'success'}
                      >
                        {isOutOfStock ? 'Out of Stock' : isLowStock ? 'Low' : 'OK'}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {sortedProducts.length === 0 && (
          <div className="py-12 text-center">
            <p className="text-mute">No products found</p>
          </div>
        )}
      </Card>

      {/* Recent Activity */}
      {stockLogs.length > 0 && (
        <Card>
          <CardHeader title="Recent Stock Activity" subtitle="Last 10 movements" />
          <div className="space-y-2">
            {stockLogs.slice(0, 10).map((log) => {
              const product = products.find(p => p.id === log.productId);
              const isIncrease = log.quantity > 0;

              return (
                <div 
                  key={log.id}
                  className="flex items-center justify-between p-3 rounded-sharp bg-shade/30"
                >
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-sharp ${
                      isIncrease ? 'bg-ok/20' : 'bg-bad/20'
                    }`}>
                      {isIncrease ? (
                        <ArrowUpIcon className="w-4 h-4 text-ok" />
                      ) : (
                        <ArrowDownIcon className="w-4 h-4 text-bad" />
                      )}
                    </div>
                    <div>
                      <p className="font-medium text-ink">
                        {product?.name || 'Unknown Product'}
                      </p>
                      <p className="text-xs text-mute">
                        {log.type.charAt(0).toUpperCase() + log.type.slice(1)}
                        {log.note && ` • ${log.note}`}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className={`font-semibold ${
                      isIncrease ? 'text-ok' : 'text-bad'
                    }`}>
                      {isIncrease ? '+' : ''}{log.quantity}
                    </p>
                    <p className="text-xs text-mist">
                      {formatRelativeTime(log.createdAt)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Receive Stock Modal */}
      <Modal
        isOpen={showReceive}
        onClose={() => { setShowReceive(false); setReceiveErrors({}); setReceiveCostPrice(""); }}
        title="Receive Stock"
        size="md"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Select Product
            </label>
            <select
              value={receiveProduct}
              onChange={(e) => { setReceiveProduct(e.target.value); if (receiveErrors.product) setReceiveErrors({...receiveErrors, product: ''}); }}
              className={`w-full px-4 py-3 bg-shade border rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink ${
                receiveErrors.product ? 'border-bad' : 'border-line-strong'
              }`}
            >
              <option value="">Choose a product...</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} (Current: {p.quantity})
                </option>
              ))}
            </select>
            {receiveErrors.product && (
              <p className="text-bad text-sm mt-1">{receiveErrors.product}</p>
            )}
          </div>
          
          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Quantity Received
            </label>
            <input
              type="number"
              min="1"
              value={receiveQty}
              onChange={(e) => { setReceiveQty(e.target.value); if (receiveErrors.quantity) setReceiveErrors({...receiveErrors, quantity: ''}); }}
              placeholder="Enter quantity"
              className={`w-full px-4 py-3 bg-shade border rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink ${
                receiveErrors.quantity ? 'border-bad' : 'border-line-strong'
              }`}
            />
            {receiveErrors.quantity && (
              <p className="text-bad text-sm mt-1">{receiveErrors.quantity}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-body mb-2">
              New Cost Price <span className="text-mist">(optional)</span>
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={receiveCostPrice}
              onChange={(e) => { setReceiveCostPrice(e.target.value); if (receiveErrors.costPrice) setReceiveErrors({...receiveErrors, costPrice: ''}); }}
              placeholder={
                receiveSelectedProduct
                  ? `Current: ${formatCurrency(receiveSelectedProduct.costPrice)}`
                  : 'Cost per unit from this supplier'
              }
              className={`w-full px-4 py-3 bg-shade border rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink ${
                receiveErrors.costPrice ? 'border-bad' : 'border-line-strong'
              }`}
            />
            {receiveErrors.costPrice ? (
              <p className="text-bad text-sm mt-1">{receiveErrors.costPrice}</p>
            ) : (
              <p className="text-xs text-mist mt-1">
                Leave blank to keep the current cost. Enter the new supplier price to update margins.
              </p>
            )}
          </div>

          {/* Margin preview — shows how this receive's cost affects profit */}
          {receiveMarginPreview && (
            <div className="bg-shade/40 border border-line-strong rounded-sharp p-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-mute">Sell price</span>
                <span className="m text-ink font-medium">{formatCurrency(receiveMarginPreview.sell)}</span>
              </div>
              <div className="flex items-center justify-between text-sm mt-1">
                <span className="text-mute">
                  Cost {receiveMarginPreview.costChanged && <span className="text-brick">(new)</span>}
                </span>
                <span className="m text-ink font-medium">{formatCurrency(receiveEffectiveCost)}</span>
              </div>
              <div className="flex items-center justify-between text-sm mt-1 pt-2 border-t border-line-strong">
                <span className="text-mute">Profit / unit</span>
                <span className={`font-semibold ${receiveMarginPreview.profit >= 0 ? 'text-ok' : 'text-bad'}`}>
                  {formatCurrency(receiveMarginPreview.profit)}
                  {receiveMarginPreview.marginPct !== null && (
                    <span className="text-mute font-normal"> ({receiveMarginPreview.marginPct.toFixed(0)}%)</span>
                  )}
                </span>
              </div>
              {receiveMarginPreview.profit < 0 && (
                <p className="text-xs text-bad mt-2">
                  This cost is above the sell price — you'd lose money on each sale.
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Note (optional)
            </label>
            <input
              type="text"
              value={receiveNote}
              onChange={(e) => setReceiveNote(e.target.value)}
              placeholder="e.g., Supplier delivery"
              className="w-full px-4 py-3 bg-shade border border-line-strong rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink"
            />
          </div>

          {receiveErrors.submit && (
            <div className="bg-bad/20 border border-bad/30 rounded-sharp p-3">
              <p className="text-bad text-sm">{receiveErrors.submit}</p>
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => { setShowReceive(false); setReceiveErrors({}); setReceiveCostPrice(""); }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={handleReceiveStock}
              isLoading={isReceiving}
            >
              <ArrowDownTrayIcon className="w-5 h-5" />
              Receive Stock
            </Button>
          </div>
        </div>
      </Modal>

      {/* Adjust Stock Modal */}
      <Modal
        isOpen={showAdjust}
        onClose={() => { setShowAdjust(false); setAdjustErrors({}); }}
        title="Adjust Stock"
        size="md"
      >
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Select Product
            </label>
            <select
              value={adjustProduct}
              onChange={(e) => { setAdjustProduct(e.target.value); if (adjustErrors.product) setAdjustErrors({...adjustErrors, product: ''}); }}
              className={`w-full px-4 py-3 bg-shade border rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink ${
                adjustErrors.product ? 'border-bad' : 'border-line-strong'
              }`}
            >
              <option value="">Choose a product...</option>
              {products.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name} (Current: {p.quantity})
                </option>
              ))}
            </select>
            {adjustErrors.product && (
              <p className="text-bad text-sm mt-1">{adjustErrors.product}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Adjustment Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {ADJUSTMENT_TYPES.map(type => (
                <button
                  key={type.value}
                  type="button"
                  onClick={() => setAdjustType(type.value)}
                  className={`px-3 py-2 rounded-sharp text-sm font-medium transition-colors ${
                    adjustType === type.value
                      ? 'bg-brand text-ink'
                      : 'bg-shade text-body hover:bg-shade'
                  }`}
                >
                  {type.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Direction
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAdjustDirection('remove')}
                className={`flex-1 px-4 py-3 rounded-sharp font-medium transition-colors ${
                  adjustDirection === 'remove'
                    ? 'bg-bad text-cream'
                    : 'bg-shade text-body hover:bg-shade'
                }`}
              >
                <ArrowDownIcon className="w-4 h-4 inline mr-2" />
                Remove Stock
              </button>
              <button
                type="button"
                onClick={() => setAdjustDirection('add')}
                className={`flex-1 px-4 py-3 rounded-sharp font-medium transition-colors ${
                  adjustDirection === 'add'
                    ? 'bg-ok text-cream'
                    : 'bg-shade text-body hover:bg-shade'
                }`}
              >
                <ArrowUpIcon className="w-4 h-4 inline mr-2" />
                Add Stock
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Quantity
            </label>
            <input
              type="number"
              min="1"
              value={adjustQty}
              onChange={(e) => { setAdjustQty(e.target.value); if (adjustErrors.quantity) setAdjustErrors({...adjustErrors, quantity: ''}); }}
              placeholder="Enter quantity"
              className={`w-full px-4 py-3 bg-shade border rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink ${
                adjustErrors.quantity ? 'border-bad' : 'border-line-strong'
              }`}
            />
            {adjustErrors.quantity && (
              <p className="text-bad text-sm mt-1">{adjustErrors.quantity}</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-body mb-2">
              Reason / Note <span className="text-bad">*</span>
            </label>
            <input
              type="text"
              value={adjustNote}
              onChange={(e) => { setAdjustNote(e.target.value); if (adjustErrors.note) setAdjustErrors({...adjustErrors, note: ''}); }}
              placeholder="e.g., Damaged during delivery, Stock count correction"
              className={`w-full px-4 py-3 bg-shade border rounded-sharp text-ink focus:outline-none focus:ring-2 focus:ring-ink ${
                adjustErrors.note ? 'border-bad' : 'border-line-strong'
              }`}
            />
            {adjustErrors.note && (
              <p className="text-bad text-sm mt-1">{adjustErrors.note}</p>
            )}
          </div>

          {adjustErrors.submit && (
            <div className="bg-bad/20 border border-bad/30 rounded-sharp p-3">
              <p className="text-bad text-sm">{adjustErrors.submit}</p>
            </div>
          )}

          <div className="flex gap-3 pt-4">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => { setShowAdjust(false); setAdjustErrors({}); }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              className="flex-1"
              onClick={handleAdjustStock}
              isLoading={isAdjusting}
            >
              <PencilSquareIcon className="w-5 h-5" />
              {adjustDirection === 'remove' ? 'Remove' : 'Add'} Stock
            </Button>
          </div>
        </div>
      </Modal>

      {/* Product History Modal */}
      <Modal
        isOpen={!!selectedProduct}
        onClose={closeHistory}
        title={selectedProduct?.name || 'Product History'}
        size="lg"
      >
        {selectedProduct && (
          <div className="space-y-6">
            {/* Product Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="bg-shade/30 p-3 rounded-sharp">
                <p className="text-xs text-mute">Current Stock</p>
                <p className="text-xl font-bold text-ink">{selectedProduct.quantity}</p>
              </div>
              <div className="bg-shade/30 p-3 rounded-sharp">
                <p className="text-xs text-mute">Reorder At</p>
                <p className="text-xl font-bold text-brick">{selectedProduct.reorderAt}</p>
              </div>
              <div className="bg-shade/30 p-3 rounded-sharp">
                <p className="text-xs text-mute">Cost Price</p>
                <p className="m text-xl font-bold text-ink">{formatCurrency(selectedProduct.costPrice)}</p>
              </div>
              <div className="bg-shade/30 p-3 rounded-sharp">
                <p className="text-xs text-mute">Sell Price</p>
                <p className="m text-xl font-bold text-ok">{formatCurrency(selectedProduct.sellPrice)}</p>
              </div>
            </div>

            {/* Stock History */}
            <div>
              <h3 className="text-sm font-medium text-mute mb-3 flex items-center gap-2">
                <ClockIcon className="w-4 h-4" />
                Stock History
              </h3>
              
              {loadingHistory ? (
                <div className="flex items-center justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-ink"></div>
                </div>
              ) : historyError ? (
                <div role="alert" className="text-center py-8 text-bad">
                  <p>Could not load stock history: {historyError}</p>
                  <Button variant="secondary" className="mt-3" onClick={() => handleProductClick(selectedProduct)}>
                    Retry
                  </Button>
                </div>
              ) : productHistory.length > 0 ? (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {productHistory.map((log, idx) => {
                    const isIncrease = log.quantity > 0;
                    return (
                      <div 
                        key={log.id || idx}
                        className="flex items-center justify-between p-3 rounded-sharp bg-shade/30"
                      >
                        <div className="flex items-center gap-3">
                          <div className={`p-2 rounded-sharp ${
                            isIncrease ? 'bg-ok/20' : 'bg-bad/20'
                          }`}>
                            {isIncrease ? (
                              <ArrowUpIcon className="w-4 h-4 text-ok" />
                            ) : (
                              <ArrowDownIcon className="w-4 h-4 text-bad" />
                            )}
                          </div>
                          <div>
                            <p className="font-medium text-ink capitalize">
                              {log.type}
                            </p>
                            {log.note && (
                              <p className="text-xs text-mute">{log.note}</p>
                            )}
                          </div>
                        </div>
                        <div className="text-right">
                          <p className={`font-semibold ${
                            isIncrease ? 'text-ok' : 'text-bad'
                          }`}>
                            {isIncrease ? '+' : ''}{log.quantity}
                          </p>
                          <p className="text-xs text-mist">
                            {log.previousQty} → {log.newQty}
                          </p>
                          <p className="text-xs text-mist">
                            {formatRelativeTime(log.createdAt)}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 text-mute">
                  <ClockIcon className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>No history yet</p>
                  <p className="text-sm text-mist">Stock movements will appear here</p>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex gap-3 pt-4 border-t border-line">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={closeHistory}
              >
                Close
              </Button>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  setAdjustProduct(selectedProduct.id);
                  closeHistory();
                  setShowAdjust(true);
                }}
              >
                <PencilSquareIcon className="w-5 h-5" />
                Adjust
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                onClick={() => {
                  setReceiveProduct(selectedProduct.id);
                  closeHistory();
                  setShowReceive(true);
                }}
              >
                <ArrowDownTrayIcon className="w-5 h-5" />
                Receive
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Success Toast */}
      {showSuccess && (
        <div className="fixed bottom-4 right-4 bg-ok text-cream px-6 py-3 rounded-sharp shadow-lg flex items-center gap-3 z-50">
          <CheckCircleIcon className="w-6 h-6" />
          <span className="font-medium">Stock received successfully!</span>
        </div>
      )}

      {/* Error toast (loud failures — no silent fallback) */}
      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
