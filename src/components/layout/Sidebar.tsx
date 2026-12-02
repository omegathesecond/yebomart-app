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
    <aside className="on-ink fixed left-0 top-0 z-50 hidden h-screen w-64 flex-col bg-ink md:flex">
      <div className="border-b border-line-ink px-5 py-4">
        <YeboLogo onDark size="md" />
        <p className="m mt-2 truncate text-[10px] uppercase tracking-widest text-mist">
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
                    "flex items-center gap-3 border-l-2 px-3 py-2.5 text-[13.5px] transition-colors " +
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
      {navigation.more.some(n => n.href === '/assistant') && <NavLink to="/assistant" className="mx-5 mb-5 flex items-center gap-3 text-sm text-mist hover:text-cream"><SparklesIcon className="h-5 w-5" />Ask Yebo AI</NavLink>}
      <div className="flex items-center gap-3 border-t border-line-ink px-5 py-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">{user?.name}</p>
          <p className="m text-[10px] uppercase text-mist">
            {w.data?.kitchen ? "Kitchen" : user?.role}
          </p>
        </div>
        <button
          aria-label="Sign out"
          className="p-2 hover:text-brand"
          onClick={logout}
        >
          <ArrowRightOnRectangleIcon className="h-5 w-5" />
        </button>
      </div>
    </aside>
  );
}
