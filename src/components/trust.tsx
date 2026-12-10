// Confianza: insignias de seguridad on-chain, contador de la portada y banner de referidos.
import { usePrivy } from '@privy-io/react-auth';
import { Check, CircleHelp, Gift, ShieldCheck, TriangleAlert } from 'lucide-react';
import { usePublicStats, useTokenBadges } from '@/lib/api-trust';
import { useReferrals } from '@/lib/api-v2';

type Fact = { key: string; ok: boolean | null; yes: string; no: string; unknown: string; title?: string };

const tone = (ok: boolean | null) => ok === true
  ? 'border-lime-300/30 bg-lime-300/10 text-lime-200'
  : ok === false ? 'border-amber-300/35 bg-amber-300/10 text-amber-200' : 'border-zinc-700 bg-zinc-900 text-zinc-400';

/** Hechos verificados on-chain: mint quemado, freeze desactivado y LP bloqueada (solo lanzamientos de CLEOPAD). */
export function SecurityBadges({ mint, compact = false }: { mint: string; compact?: boolean }) {
  const q = useTokenBadges(mint);
  if (q.isLoading) return <div className={`${compact ? 'mt-1' : 'mt-3'} flex gap-1.5`} data-testid="badges-loading">{[1, 2, 3].map((i) => <span key={i} className="h-5 w-24 animate-pulse rounded-full bg-zinc-800" />)}</div>;
  const b = q.data;
  if (!b) return null;
  const facts: Fact[] = [
    { key: 'mint', ok: b.mintBurned, yes: 'Mint quemado', no: 'Mint activo', unknown: 'Mint sin verificar', title: b.mintBurned ? 'La autoridad de mint está renunciada: no se pueden crear más tokens.' : b.mintBurned === false ? 'Alguien aún puede crear más tokens.' : 'No se pudo leer la cuenta del token.' },
    { key: 'freeze', ok: b.freezeDisabled, yes: 'Freeze desactivado', no: 'Freeze activo', unknown: 'Freeze sin verificar', title: b.freezeDisabled ? 'Nadie puede congelar tu saldo.' : b.freezeDisabled === false ? 'Existe una autoridad que puede congelar saldos.' : 'No se pudo leer la cuenta del token.' },
    { key: 'lp', ok: b.lp.state === 'locked' ? true : null, yes: 'LP bloqueada', no: '', unknown: 'LP sin verificar', title: b.lp.detail },
  ];
  const shown = compact ? facts.filter((f) => f.key !== 'lp' || f.ok) : facts;
  return (
    <div className={`${compact ? 'mt-1' : 'mt-3'} flex flex-wrap gap-1.5`} data-testid="security-badges" aria-label="Verificaciones on-chain">
      {shown.map((f) => (
        <span key={f.key} title={f.title} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${tone(f.ok)}`} data-testid={`badge-${f.key}`}>
          {f.ok === true ? <Check size={11} strokeWidth={3} /> : f.ok === false ? <TriangleAlert size={11} /> : <CircleHelp size={11} />}
          {f.ok === true ? f.yes : f.ok === false ? f.no : f.unknown}{f.ok === true && ' ✅'}
        </span>
      ))}
      {!compact && <p className="w-full text-[9px] leading-snug text-zinc-600">{b.lp.state === 'locked' ? b.lp.detail : 'Datos leídos de la blockchain. «Sin verificar» no significa que sea seguro.'}</p>}
    </div>
  );
}

const nf = (n: number) => new Intl.NumberFormat('es-ES').format(n);

/** Contadores reales de la portada. Oculta cualquier cifra que el servidor no pueda calcular con certeza. */
export function TrustCounter() {
  const q = usePublicStats();
  const s = q.data;
  if (!s) return null;
  const items: { v: string; l: string }[] = [];
  if (s.tokensLaunched > 0) items.push({ v: nf(s.tokensLaunched), l: 'Tokens lanzados' });
  if (s.users) items.push({ v: nf(s.users), l: 'Usuarios' });
  if (s.volumeSol) items.push({ v: `${nf(Math.round(s.volumeSol * 100) / 100)} SOL`, l: 'Volumen operado' });
  if (!items.length) return null;
  return (
    <section className="rounded-2xl border border-lime-300/20 bg-lime-300/[0.04] p-3" data-testid="trust-counter" aria-label="CLEOPAD en números">
      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-lime-300"><ShieldCheck size={12} /> CLEOPAD en números</p>
      <div className={`grid gap-2 text-center ${items.length === 1 ? 'grid-cols-1' : items.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {items.map((i) => <div key={i.l} className="rounded-xl bg-zinc-900/80 p-2"><p className="font-mono text-base font-black text-zinc-100" data-testid="trust-value">{i.v}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">{i.l}</p></div>)}
      </div>
      <p className="mt-2 text-center text-[9px] text-zinc-600">Cifras reales de la app (actualizadas cada ~5 min), no estimaciones.</p>
    </section>
  );
}

/** Entrada destacada a referidos para la portada. */
export function ReferralBanner({ onOpen }: { onOpen: () => void }) {
  const { authenticated, user } = usePrivy();
  const refs = useReferrals(authenticated, user?.id ?? null);
  return (
    <button onClick={onOpen} className="flex w-full items-center gap-3 rounded-2xl border border-amber-300/30 bg-amber-300/[0.06] p-3.5 text-left transition active:scale-[.99]" data-testid="referral-banner">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-300 text-zinc-950"><Gift size={19} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-black text-zinc-100">Invita y gana el {(refs.data?.shareBps ?? 2500) / 100}% de las comisiones</span>
        <span className="block text-[11px] text-zinc-500">{authenticated ? (refs.data ? `${refs.data.referredCount} referidos · ${refs.data.earnedSol.toFixed(4)} SOL ganados` : 'Toca para ver tu enlace') : 'Conecta tu cuenta y consigue tu enlace personal'}</span>
      </span>
      <span className="text-xs font-black text-amber-200">Ver →</span>
    </button>
  );
}
