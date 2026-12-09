import type {Product} from '@/types';
export const needsCataloguePrice=(product:Pick<Product,'attributes'|'sellPrice'>)=>Boolean(product.attributes?.catalogueGtin&&product.sellPrice<=0);
