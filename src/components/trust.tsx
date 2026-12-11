// Confianza: insignias de seguridad on-chain, contador de la portada y banner de referidos.
import { usePrivy } from '@privy-io/react-auth';
import { useState } from 'react';
import { CircleCheck, CircleHelp, CircleX, Gift, LoaderCircle, ScanSearch, ShieldCheck, TriangleAlert } from 'lucide-react';
import { shareLink } from '@/lib/push';
import { feedback } from '@/lib/feedback';
import { useApp } from '@/lib/app-context';
import { useAnalysis, usePublicStats, useTokenBadges } from '@/lib/api-trust';
import { useReferrals } from '@/lib/api-v2';

type Fact = { key: string; ok: boolean | null; yes: string; no: string; unknown: string; title?: string };

const tone = (ok: boolean | null) => ok === true
  ? 'border-zinc-700 bg-zinc-900 text-zinc-100 [&>svg]:text-lime-300'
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
          {f.ok === true ? <ShieldCheck size={12} /> : f.ok === false ? <TriangleAlert size={11} /> : <CircleHelp size={11} />}
          {f.ok === true ? f.yes : f.ok === false ? f.no : f.unknown}{f.ok === true && ' '}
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
    <section className="card p-3" data-testid="trust-counter" aria-label="CLEOPAD en números">
      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500"><ShieldCheck size={12} /> CLEOPAD en números</p>
      <div className={`grid gap-2 text-center ${items.length === 1 ? 'grid-cols-1' : items.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {items.map((i) => <div key={i.l} className="rounded-xl bg-zinc-900/80 p-2"><p className="font-mono text-base font-bold text-zinc-100" data-testid="trust-value">{i.v}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">{i.l}</p></div>)}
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
    <button onClick={onOpen} className="flex w-full items-center gap-3 card p-3.5 text-left transition active:scale-[.99]" data-testid="referral-banner">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime-300/10 text-lime-300"><Gift size={19} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold text-zinc-100">Invita y gana el {(refs.data?.shareBps ?? 2500) / 100}% de las comisiones</span>
        <span className="block text-[11px] text-zinc-500">{authenticated ? (refs.data ? `${refs.data.referredCount} referidos · ${refs.data.earnedSol.toFixed(4)} SOL ganados` : 'Toca para ver tu enlace') : 'Conecta tu cuenta y consigue tu enlace personal'}</span>
      </span>
      <span className="text-xs font-bold text-zinc-400">Ver →</span>
    </button>
  );
}

const VERDICT = {
  verde: { label: 'Verde · sin alertas', tone: 'border-lime-300/35 bg-lime-300/5 text-lime-300', dot: 'bg-lime-300' },
  amarillo: { label: 'Amarillo · cuidado', tone: 'border-amber-300/35 bg-amber-300/5 text-amber-300', dot: 'bg-amber-300' },
  rojo: { label: 'Rojo · riesgo alto', tone: 'border-red-400/40 bg-red-400/5 text-red-300', dot: 'bg-red-400' },
} as const;
const statusIcon = { ok: <CircleCheck size={14} className="text-lime-300" />, warn: <TriangleAlert size={14} className="text-amber-300" />, bad: <CircleX size={14} className="text-red-400" />, unknown: <CircleHelp size={14} className="text-zinc-500" /> };
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/** «No compres a ciegas»: semáforo Verde/Amarillo/Rojo con los hechos on-chain del token (mint, freeze, top 10, supply, antigüedad). */
export function AnalyzePanel({ mint }: { mint: string }) {
  const q = useAnalysis(mint);
  const [open, setOpen] = useState(false);
  if (q.isLoading) return <div className="mt-4 rounded-2xl border border-zinc-800 p-4" data-testid="analyze-loading"><p className="flex items-center gap-2 text-xs text-zinc-500"><LoaderCircle size={14} className="animate-spin" /> Analizando el token on-chain…</p></div>;
  if (q.error || !q.data) return <p className="mt-4 rounded-2xl border border-zinc-800 p-3 text-xs text-zinc-400" data-testid="analyze-error">{q.error instanceof Error ? q.error.message : 'No se pudo analizar este token ahora.'}</p>;
  const a = q.data;
  const v = VERDICT[a.verdict];
  return (
    <section className={`mt-4 rounded-2xl border p-4 ${v.tone}`} data-testid="analyze-panel" data-verdict={a.verdict}>
      <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">No compres a ciegas</p>
      <div className="mt-2 flex items-center gap-3">
        <div className="flex flex-col gap-1 rounded-full bg-zinc-950 p-1.5" aria-hidden>{(['rojo', 'amarillo', 'verde'] as const).map((k) => <span key={k} className={`size-3.5 rounded-full ${a.verdict === k ? VERDICT[k].dot : 'bg-zinc-800'}`} />)}</div>
        <div className="min-w-0 flex-1"><p className="text-base font-bold" data-testid="analyze-verdict">{v.label}</p><p className="mt-0.5 text-[11px] leading-snug text-zinc-300">{a.summary}</p></div>
      </div>
      <ul className="mt-3 space-y-2">
        {a.checks.map((c) => <li key={c.id} className="flex items-start gap-2 text-[11px] text-zinc-300" data-testid={`analyze-check-${c.id}`}><span className="mt-0.5 shrink-0">{statusIcon[c.status]}</span><span className="min-w-0 flex-1"><b className="text-zinc-100">{c.label}.</b> <span className="text-zinc-400">{c.detail}</span></span></li>)}
      </ul>
      {a.holders.length > 0 && <>
        <button onClick={() => setOpen(!open)} className="mt-3 text-[11px] font-bold text-zinc-300 underline underline-offset-2">{open ? 'Ocultar' : 'Ver'} los 10 mayores holders</button>
        {open && <ul className="mt-2 space-y-1">{a.holders.map((h) => <li key={h.owner} className="flex justify-between gap-2 font-mono text-[10px] text-zinc-400"><span>{short(h.owner)}{h.label && <span className="ml-1 font-sans text-zinc-600">· {h.label} (excluido)</span>}</span><span className="text-zinc-200">{h.pct.toFixed(2)}%</span></li>)}</ul>}
      </>}
      <p className="mt-3 text-[9px] leading-snug text-zinc-500">Datos leídos de la blockchain. Pools y curvas se excluyen del top 10 cuando se pueden identificar. Es una señal automática, no consejo financiero ni garantía.</p>
    </section>
  );
}

/** Caja «Analizar»: pega cualquier dirección de token de Solana y ve el semáforo. */
export function AnalyzeBox() {
  const [value, setValue] = useState('');
  const [mint, setMint] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const go = () => {
    const v = value.trim();
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v)) { setErr('Pega una dirección de token de Solana válida.'); setMint(null); return; }
    setErr(null); setMint(v);
  };
  return (
    <section className="card p-4" data-testid="analyze-box">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500"><ScanSearch size={13} /> Analizar un token</p>
      <p className="mt-1 text-sm font-bold text-zinc-100">No compres a ciegas</p>
      <p className="text-[11px] text-zinc-500">Pega el contrato (CA) y revisa mint, freeze y top 10 antes de entrar.</p>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); go(); }}>
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="Dirección del token (CA)" autoCapitalize="off" autoCorrect="off" spellCheck={false} className="min-w-0 flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 font-mono text-xs text-zinc-100 outline-none focus:border-lime-300/50" data-testid="input-analyze" />
        <button type="submit" className="rounded-xl bg-lime-300 px-4 text-xs font-bold text-zinc-950" data-testid="button-analyze">Analizar</button>
      </form>
      {err && <p className="mt-2 text-[11px] text-red-300">{err}</p>}
      {mint && <AnalyzePanel mint={mint} />}
    </section>
  );
}

/** Botón «Invitar y ganar»: comparte el enlace de referido (navigator.share, con copia como respaldo). Reusa el sistema de referidos existente (25 % de la comisión de swap). */
export function InviteButton({ compact = false }: { compact?: boolean }) {
  const { authenticated, login, user } = usePrivy();
  const { notify } = useApp();
  const q = useReferrals(authenticated, user?.id ?? null);
  const pct = (q.data?.shareBps ?? 2500) / 100;
  const onClick = async () => {
    if (!authenticated) { void login(); return; }
    if (!q.data) { notify('Cargando tu enlace… inténtalo en un momento.'); return; }
    const link = `${window.location.origin}/?ref=${q.data.code}`;
    const text = `Opero memecoins de Solana en CLEOPAD, la terminal y launchpad en español. Entra con mi enlace: yo gano el ${pct}% de las comisiones de swap de quienes invito, y a ti no te cuesta nada extra.`;
    const r = await shareLink(link, text);
    if (r === 'shared') { feedback.success(); } else if (r === 'copied') { feedback.tap(); notify('Enlace copiado: pégalo donde quieras'); } else if (r === 'failed') notify(link);
  };
  return (
    <button onClick={() => void onClick()} className={`flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-300 font-bold text-zinc-950 transition active:scale-[.99] ${compact ? 'py-2.5 text-xs' : 'py-3.5 text-sm'}`} data-testid="button-invite">
      <Gift size={compact ? 14 : 17} /> Invitar y ganar {pct}%
    </button>
  );
}
