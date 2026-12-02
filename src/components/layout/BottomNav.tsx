import { NavLink } from "react-router-dom";
import { useWorkspace } from "@/restaurant/shared";
import { shopNavigation } from "@/lib/shopNavigation";
import { NavigationIcon } from './NavigationIcon';
export function BottomNav() {
  const w = useWorkspace();
  const items = [
    ...shopNavigation(w.data?.navigation ?? [], w.data?.kitchen).primary,
    { name: "More", href: "/more" },
  ];
  return (
    <nav
      aria-label="Business navigation"
      className="safe-area-bottom fixed bottom-0 left-0 right-0 z-50 border-t border-line bg-cream md:hidden"
    >
      <div className="flex items-stretch">
        {items.map((n) => (
          <NavLink
            key={n.href}
            to={n.href}
            end={n.href === "/"}
            className={({ isActive }) =>
              "flex min-h-[62px] min-w-0 flex-1 flex-col items-center justify-center gap-1 border-t-2 -mt-px px-1 " +
              (isActive
                ? "border-brand text-ink"
                : "border-transparent text-mute")
            }
          >
            <NavigationIcon href={n.href} />
            <span className="m text-[9px] text-center">{n.name}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  );
}
