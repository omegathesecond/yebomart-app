import { useWorkspace } from "@/restaurant/shared";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { BottomNav } from "./BottomNav";
import { OfflineIndicator } from "./OfflineIndicator";
import { LowBalanceBanner } from "./LowBalanceBanner";

export function Layout() {
  const w = useWorkspace();
  const location = useLocation();
  const isTill = location.pathname === '/pos' || location.pathname === '/pos/cart';
  return (
    <div className={`app-shell bg-cream ${isTill ? 'app-shell-till' : ''} ${location.pathname === '/pos/cart' ? 'app-shell-cart' : ''}`}>
      {/* Desktop Sidebar */}
      <Sidebar />

      {/* Main content */}
      <div className="app-workspace">
        <TopBar />
        <OfflineIndicator />
        {w.data?.role !== "CASHIER" && location.pathname === '/assistant' && <LowBalanceBanner />}

        <main className={`app-content ${isTill ? 'app-content-till' : ''} ${location.pathname === '/pos/cart' ? 'app-content-cart' : ''}`}>
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      {location.pathname !== '/pos/cart' && <BottomNav />}

    </div>
  );
}
