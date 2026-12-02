import { HomeIcon, ShoppingBagIcon, CubeIcon, ArchiveBoxIcon, Bars3Icon, Squares2X2Icon } from '@heroicons/react/24/outline';
const icons = { '/': HomeIcon, '/pos': ShoppingBagIcon, '/products': CubeIcon, '/stock': ArchiveBoxIcon, '/more': Bars3Icon };
export function NavigationIcon({ href }: { href: string }) {
  const Icon = icons[href as keyof typeof icons] || Squares2X2Icon;
  return <Icon className="h-5 w-5 shrink-0" />;
}
