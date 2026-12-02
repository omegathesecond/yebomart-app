import { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '@/api/client';

interface Insight { title: string; insight: string; action?: string; priority?: string; }
export function BusinessInsights() {
  const [insights, setInsights] = useState<Insight[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [generated, setGenerated] = useState('');
  async function generate() {
    if (busy) return;
    setBusy(true); setError(''); setInsights([]);
    try {
      const result = await api.getInsights();
      if (result.error || !result.data?.insights?.length) throw new Error(result.error || 'Yebo AI did not return business insights. Please try again.');
      setInsights(result.data.insights);
      setGenerated(result.data.generated || new Date().toISOString());
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load business insights.'); }
    finally { setBusy(false); }
  }
  return <section className="border border-line p-5 space-y-4" aria-label="Yebo AI business insights">
    <div className="flex flex-wrap justify-between gap-4 items-start">
      <div><p className="eyebrow">Powered by Yebo AI</p><h2 className="text-xl font-semibold mt-2">Know what to do next.</h2>
        <p className="text-sm text-mute mt-2">Your sales, stock and best sellers, checked with YeboMart’s own business tools.</p></div>
      <button type="button" className="btn btn-primary min-h-11" onClick={generate} disabled={busy}>{busy ? 'Checking your business…' : 'Get business insights'}</button>
    </div>
    <p className="text-xs text-mute">Included in paid plans; otherwise uses 0.5 credit after a successful analysis. You can also <Link to="/assistant" className="underline">ask your business assistant</Link> or speak a question.</p>
    {error && <div role="alert" className="border-l-2 border-bad p-3 text-bad"><p>{error}</p><Link className="underline text-sm" to="/billing">Check credits</Link></div>}
    {busy && <p role="status" className="text-sm text-mute">Yebo AI is reading the records for this business. This can take a moment.</p>}
    {insights.length > 0 && <><div className="grid gap-4 md:grid-cols-3">{insights.map((i, n) => <article key={n} className="border-t border-line pt-4">
      <p className="eyebrow">{i.priority === 'high' ? 'Needs attention' : i.priority === 'medium' ? 'Worth doing' : 'Keep in mind'}</p>
      <h3 className="font-semibold mt-2">{i.title}</h3><p className="text-sm mt-2">{i.insight}</p><p className="text-sm text-mute mt-3">{i.action}</p>
    </article>)}</div><p className="text-xs text-mute">Checked {new Date(generated).toLocaleString()}. Recommendations need your review; no business records were changed.</p></>}
  </section>;
}
