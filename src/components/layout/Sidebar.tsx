import { NavLink, useLocation } from "react-router-dom";
import {
  ArrowRightOnRectangleIcon,
  SparklesIcon,
} from "@heroicons/react/24/outline";
import { useAuthStore } from "@/stores/authStore";
import { YeboLogo } from "@/components/ui/YeboLogo";
import { useWorkspace } from "@/restaurant/shared";
import { shopNavigation } from "@/lib/shopNavigation";
import { NavigationIcon } from './NavigationIcon';
export function Sidebar() {
  const { shop, user, logout } = useAuthStore();
  const w = useWorkspace();
  const location = useLocation();
  const navigation = shopNavigation(w.data?.navigation ?? [], w.data?.kitchen);
  const moreActive = navigation.more.some(n => location.pathname === n.href || location.pathname.startsWith(n.href + '/'));
  return (
    <aside className="app-sidebar on-ink fixed left-0 top-0 z-40 hidden flex-col bg-ink md:flex">
      <div className="border-b border-line-ink px-2 py-4 2xl:px-5">
        <span className="hidden 2xl:block"><YeboLogo onDark size="md" /></span>
        <span className="flex justify-center 2xl:hidden" aria-label="YeboMart"><YeboLogo badgeOnly onDark size="md" /></span>
        <p className="m mt-2 truncate text-center text-[10px] uppercase tracking-widest text-mist 2xl:text-left" title={shop?.name}>
          {shop?.name}
        </p>
      </div>
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-5 space-y-1">
            {[...navigation.primary, { href: '/more', name: 'More' }].map((n) => {
              return (
                <NavLink
                  key={n.href}
                  to={n.href}
                  end={n.href === "/"}
                  className={({ isActive }) =>
                    "app-nav-item flex items-center gap-2 border-l-2 px-2 py-3 text-[13.5px] transition-colors " +
                    ((isActive || (n.href === '/more' && moreActive))
                      ? "border-brand bg-ink-2 font-medium text-cream"
                      : "border-transparent text-mist hover:bg-ink-2 hover:text-cream")
                  }
                >
                  <NavigationIcon href={n.href} />
                  <span>{n.name}</span>
                </NavLink>
              ); })}
      </nav>
      {navigation.more.some(n => n.href === '/assistant') && <NavLink to="/assistant" className="app-nav-item mx-2 mb-3 flex min-h-12 items-center justify-center gap-2 text-sm text-mist hover:text-cream 2xl:mx-5 2xl:justify-start"><SparklesIcon className="h-5 w-5" /><span>Yebo AI</span></NavLink>}
      <div className="flex items-center justify-center gap-3 border-t border-line-ink px-2 py-3 2xl:px-5">
        <div className="hidden min-w-0 flex-1 2xl:block">
          <p className="truncate text-sm">{user?.name}</p>
          <p className="m text-[10px] uppercase text-mist">
            {w.data?.kitchen ? "Kitchen" : user?.role}
          </p>
        </div>
        <button
          aria-label="Sign out"
          className="grid h-12 w-12 shrink-0 place-items-center hover:text-brand"
          onClick={logout}
        >
          <ArrowRightOnRectangleIcon className="h-5 w-5" />
        </button>
      </div>
    </aside>
  );
}
