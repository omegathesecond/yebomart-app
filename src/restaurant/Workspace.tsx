import { shopNavigation } from '@/lib/shopNavigation';
import { DeviceHelp } from '@/components/DeviceHelp';
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { call } from "./api";
import { useAuthStore } from "@/stores/authStore";
import { useWorkspace, ErrorMessage, Loading } from "./shared";
const labels: Record<string, string> = {
  sell: "Sell at the till",
  catalogue: "Manage products",
  stock: "Count and receive stock",
  customers: "Keep customer accounts",
  suppliers: "Order from suppliers",
  expenses: "Record expenses",
  reports: "Review business reports",
  team: "Manage my team",
  restaurant: "Restaurant, menu website and kitchen",
};
export function WorkspaceSettings() {
  const w = useWorkspace();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string[] | null>(null);
  const [error, setError] = useState<unknown>();
  const [saving, setSaving] = useState(false);
  if (w.isPending) return <Loading />;
  if (w.error) return <ErrorMessage error={w.error} />;
  const choices = selected ?? w.data.modules;
  return (
    <div className="max-w-3xl space-y-5">
      <p className="eyebrow">Your workspace</p>
      <h1 className="text-3xl font-semibold">What does your business need?</h1>
      <p className="text-mute">
        Choose the work you do. Each colleague sees the tools that match their
        role. You can change this as the business grows.
      </p>
      <ErrorMessage error={error} />
      <div className="divide-y divide-line">
        {w.data.choices.map((id) => (
          <label key={id} className="flex items-center gap-4 py-4">
            <input
              type="checkbox"
              checked={choices.includes(id)}
              onChange={(e) =>
                setSelected(
                  e.target.checked
                    ? [...choices, id]
                    : choices.filter((x) => x !== id),
                )
              }
            />
            {labels[id] ?? id}
          </label>
        ))}
      </div>
      <button
        className="btn btn-primary"
        disabled={saving || !choices.length}
        onClick={async () => {
          setSaving(true);
          setError(null);
          try {
            await call("/workspace", "PUT", { modules: choices });
            await qc.invalidateQueries({ queryKey: ["workspace"] });
            await qc.invalidateQueries({ queryKey: ["overview"] });
            setSelected(null);
          } catch (e) {
            setError(e);
          } finally {
            setSaving(false);
          }
        }}
      >
        {saving ? "Saving…" : "Save my workspace"}
      </button>
    </div>
  );
}
export function WorkspaceMore() {
  const w = useWorkspace();
  const logout = useAuthStore((s) => s.logout);
  if (w.isPending) return <Loading />;
  if (w.error) return <ErrorMessage error={w.error} />;
  const navigation = shopNavigation(w.data.navigation, w.data.kitchen).more;
  return <div className="max-w-2xl space-y-6">
    <div><h1 className="text-2xl font-semibold">More</h1><p className="text-sm text-mute mt-1">The other tools for running your business.</p></div>
    {[...new Set(navigation.map(n => n.group))].map(group => <section key={group}>
      <h2 className="text-sm font-medium text-mute mb-2">{group === 'Today' ? 'Sales & cash' : group === 'Manage' ? 'Settings & help' : 'Business'}</h2>
      <div className="border border-line divide-y divide-line">{navigation.filter(n=>n.group===group).map(n=><Link key={n.href} to={n.href} className="flex justify-between items-center px-4 py-4 hover:bg-sand"><span>{n.name}</span><span aria-hidden>→</span></Link>)}</div>
    </section>)}
    <DeviceHelp />
    <button className="block text-sm text-mute underline" onClick={logout}>Sign out</button>
  </div>;
}
