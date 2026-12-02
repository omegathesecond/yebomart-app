import type { Navigation } from '@/restaurant/api';

const labels: Record<string, string> = {
  '/': 'Home', '/pos': 'Sell', '/products': 'Products', '/stock': 'Stock',
  '/restaurant/orders': 'Orders', '/restaurant/setup': 'Menu',
  '/assistant': 'Yebo AI',
};

/** Presentation only. The server remains the source of role/module access. */
export function shopNavigation(navigation: Navigation[], kitchen = false) {
  const paths = kitchen ? ['/', '/restaurant/orders']
    : navigation.some(n => n.href === '/restaurant/orders')
      ? ['/', '/pos', '/restaurant/orders', '/restaurant/setup']
      : ['/', '/pos', '/products', '/stock'];
  const named = navigation.map(n => ({ ...n, name: labels[n.href] || n.name }));
  return {
    primary: paths.flatMap(path => named.filter(n => n.href === path)),
    more: named.filter(n => !paths.includes(n.href)),
  };
}
