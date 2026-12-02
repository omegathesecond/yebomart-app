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
  return (
    <div className="min-h-screen bg-cream">
      {/* Desktop Sidebar */}
      <Sidebar />

      {/* Main content */}
      <div className="md:ml-64">
        <TopBar />
        <OfflineIndicator />
        {w.data?.role !== "CASHIER" && location.pathname === '/assistant' && <LowBalanceBanner />}

        <main className="p-4 pb-24 md:pb-6">
          <Outlet />
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <BottomNav />

    </div>
  );
}
