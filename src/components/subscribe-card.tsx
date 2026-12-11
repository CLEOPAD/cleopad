import { useState } from 'react';
import { Mail } from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import { IS_DEVNET } from '@/lib/cluster';

const KEY = 'cleopad:subscribed';
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** «Alertas en tu correo»: lista de correo propia de CLEOPAD. En Devnet no se muestra (no hay base de datos). */
export function SubscribeCard() {
  const { user } = usePrivy();
  const [done, setDone] = useState(read);
  const [email, setEmail] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState(''); // honeypot
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (IS_DEVNET) return null;
  if (done) return <section className="card flex items-center gap-2 p-3 text-xs font-semibold text-lime-300" data-testid="subscribe-done">✅ Suscrito</section>;
  const privyEmail = user?.email?.address ?? user?.google?.email ?? '';
  const value = email ?? privyEmail;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const v = value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v)) { setError('Escribe un correo válido.'); return; }
    if (!consent) { setError('Marca la casilla para aceptar recibir los correos.'); return; }
    setBusy(true); setError(null);
    try {
      let ref: string | null = null; try { ref = localStorage.getItem('cleopad:ref'); } catch { /* sin storage */ }
      const r = await fetch('/api/subscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: v, consent, website, source: 'home', referrer: ref }) });
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(data.error || 'No se pudo guardar tu correo. Inténtalo de nuevo.');
      try { localStorage.setItem(KEY, '1'); } catch { /* sin storage */ }
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar tu correo. Inténtalo de nuevo.');
    } finally { setBusy(false); }
  };
  return (
    <section className="card p-4" data-testid="subscribe-card">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500"><Mail size={13} /> Alertas en tu correo</p>
      <p className="mt-1 text-sm font-bold text-zinc-100">Alertas en tu correo</p>
      <p className="text-[11px] text-zinc-500">Tokens nuevos analizados y novedades de CLEOPAD. Sin spam.</p>
      <form className="mt-3 space-y-2" onSubmit={submit} noValidate>
        <div className="flex gap-2">
          <input type="email" inputMode="email" autoComplete="email" value={value} onChange={(e) => setEmail(e.target.value)} placeholder="Tu correo" aria-label="Tu correo" className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-lime-300/50" />
          <button type="submit" disabled={busy} className="rounded-xl bg-lime-300 px-4 text-xs font-bold text-zinc-950 disabled:opacity-60" data-testid="button-subscribe">{busy ? '…' : 'Suscribirme'}</button>
        </div>
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} className="absolute -left-[9999px] size-px opacity-0" />
        <label className="flex items-start gap-2 text-[11px] leading-snug text-zinc-500">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 accent-lime-300" />
          <span>Acepto recibir correos de CLEOPAD. Puedo darme de baja cuando quiera.</span>
        </label>
      </form>
      {error && <p className="mt-2 text-[11px] text-red-300" role="alert">{error}</p>}
    </section>
  );
}
