import { copyText, shareLink } from '@/lib/push';
import { feedback } from '@/lib/feedback';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePrivy } from '@privy-io/react-auth';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, Check, Copy, Gift, Share2, LoaderCircle, Megaphone, Rocket, Search, Trophy, UserCheck, UserPlus, Users, X } from 'lucide-react';
import {
  claimReferral, fmtPct, fmtSol, fmtUsd, markNotificationsRead, setFollow, useFollows, useLeaderboard, useNotifications, useReferrals, useTokenSearch,
  type LeaderRow,
} from '@/lib/api-v2';
import { useApp } from '@/lib/app-context';
import { Skeleton } from '@/components/trade-panel';
import { FounderBadge, VerifiedBadge } from '@/components/verified';
import { Avatar } from '@/components/brand';
import { TokenLogo } from '@/components/coin';

/** Seguir / dejar de seguir a un trader o caller. */
export function FollowButton({ userId: target, compact = false }: { userId: string; compact?: boolean }) {
  const { authenticated, user } = usePrivy();
  const { notify } = useApp();
  const queryClient = useQueryClient();
  const follows = useFollows(authenticated, user?.id ?? null);
  const [busy, setBusy] = useState(false);
  if (!authenticated || user?.id === target) return null;
  const following = follows.data?.following.includes(target) ?? false;
  const toggle = async () => {
    setBusy(true);
    try { await setFollow(target, !following); await queryClient.invalidateQueries({ queryKey: ['follows'] }); notify(following ? 'Dejaste de seguir' : 'Ahora sigues a este trader'); }
    catch (e) { notify(e instanceof Error ? e.message : 'No se pudo actualizar'); }
    finally { setBusy(false); }
  };
  return (
    <button onClick={() => void toggle()} disabled={busy} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-black transition disabled:opacity-50 ${following ? 'border border-zinc-700 text-zinc-400' : 'bg-cyan-300 text-zinc-950 shadow-[0_0_14px_rgba(103,232,249,.35)]'}`} data-testid={`button-follow-${target}`}>
      {busy ? <LoaderCircle size={11} className="animate-spin" /> : following ? <UserCheck size={11} /> : <UserPlus size={11} />}{!compact && (following ? 'Siguiendo' : 'Seguir')}
    </button>
  );
}

/** Ranking de callers por rendimiento desde que publicaron la call. */
export function Leaderboard() {
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const q = useLeaderboard(days);
  const { verifiedUsers, adminIds } = useApp();
  return (
    <section className="space-y-3" data-testid="leaderboard">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-300"><Trophy size={14} className="text-amber-300" /> Top callers</p>
        <div className="flex gap-1 rounded-full bg-zinc-900 p-1">{([1, 7, 30] as const).map((d) => <button key={d} onClick={() => setDays(d)} className={`rounded-full px-3 py-1 text-[10px] font-bold ${days === d ? 'bg-amber-300 text-zinc-950' : 'text-zinc-500'}`} data-testid={`leaderboard-${d}d`}>{d === 1 ? '24h' : `${d}d`}</button>)}</div>
      </div>
      {q.isLoading ? [1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-3 rounded-2xl border border-zinc-800 p-3.5"><Skeleton className="size-8 rounded-full" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-28" /><Skeleton className="h-2.5 w-20" /></div><Skeleton className="h-5 w-14" /></div>)
        : !q.data?.length ? <p className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 text-center text-sm text-zinc-500" data-testid="leaderboard-empty">Aún no hay calls con token en esta ventana. Publica una call con la dirección del token para entrar al ranking.</p>
        : q.data.map((r: LeaderRow) => (
          <article key={r.userId} className={`flex items-center gap-3 rounded-2xl border p-3.5 ${r.rank === 1 ? 'border-amber-300/40 bg-amber-300/5 shadow-[0_0_24px_rgba(252,211,77,.12)]' : 'border-zinc-800 bg-zinc-900/70'}`} data-testid={`leader-${r.rank}`}>
            <span className={`grid size-8 shrink-0 place-items-center rounded-full font-mono text-xs font-black ${r.rank === 1 ? 'bg-amber-300 text-zinc-950' : r.rank === 2 ? 'bg-zinc-300 text-zinc-950' : r.rank === 3 ? 'bg-orange-400 text-zinc-950' : 'bg-zinc-800 text-zinc-400'}`}>{r.rank}</span>
            <Avatar src={r.avatarUrl} seed={r.userId} size={32} founder={Boolean(r.isFounder) || adminIds.has(r.userId)} className="rounded-full" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5"><p className="truncate text-sm font-bold text-zinc-100">{r.handle}</p>{(r.isFounder || adminIds.has(r.userId)) ? <FounderBadge compact /> : verifiedUsers.has(r.userId) && <VerifiedBadge size={13} />}</div>
              <p className="text-[10px] text-zinc-500">{r.calls} calls · {Math.round(r.winRate * 100)}% aciertos{r.best ? ` · mejor ${r.best.symbol ? `$${r.best.symbol}` : ''} ${fmtPct(r.best.pct)}` : ''}</p>
            </div>
            <div className="text-right"><p className={`font-mono text-sm font-black ${r.avgReturnPct >= 0 ? 'text-lime-300' : 'text-red-300'}`}>{fmtPct(r.avgReturnPct)}</p><p className="text-[9px] text-zinc-600">promedio</p></div>
            <FollowButton userId={r.userId} compact />
          </article>
        ))}
      <p className="text-[9px] text-zinc-600">Rendimiento = cambio de precio desde el momento de cada call (precio de Jupiter). No es consejo financiero.</p>
    </section>
  );
}

/** Campana de notificaciones (alertas, calls de gente que sigues, referidos). */
export function NotificationsBell() {
  const { authenticated, user } = usePrivy();
  const { openToken } = useApp();
  const q = useNotifications(authenticated, user?.id ?? null);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const lastUnread = useRef<number | null>(null);
  const unreadNow = q.data?.unread ?? 0;
  useEffect(() => {
    if (!q.data) return;
    if (lastUnread.current !== null && unreadNow > lastUnread.current) feedback.notify(); // aviso sonoro/háptico de una notificación nueva
    lastUnread.current = unreadNow;
  }, [q.data, unreadNow]);
  if (!authenticated) return null;
  const unread = unreadNow;
  const openSheet = async () => {
    setOpen(true);
    if (unread > 0) { await markNotificationsRead().catch(() => undefined); setTimeout(() => void queryClient.invalidateQueries({ queryKey: ['notifications'] }), 1500); }
  };
  const icon = { alert: <BellRing size={14} className="text-cyan-300" />, follow_call: <Megaphone size={14} className="text-lime-300" />, follow_trade: <Users size={14} className="text-lime-300" />, follower: <Users size={14} className="text-fuchsia-300" />, referral: <Gift size={14} className="text-amber-300" />, system: <Bell size={14} className="text-zinc-400" />, launch: <Rocket size={14} className="text-lime-300" /> };
  return (
    <>
      <button onClick={() => void openSheet()} className="relative grid size-9 place-items-center rounded-full text-zinc-300 hover:bg-zinc-800" aria-label="Notificaciones" data-testid="button-notifications">
        <Bell size={17} />{unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid min-w-[17px] place-items-center rounded-full bg-fuchsia-500 px-1 font-mono text-[9px] font-black text-white shadow-[0_0_10px_rgba(217,70,239,.8)]" data-testid="badge-unread">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Notificaciones" data-testid="sheet-notifications" onClick={() => setOpen(false)}>
          <div className="max-h-[80dvh] w-full max-w-[480px] animate-fade-up overflow-y-auto rounded-t-3xl border border-b-0 border-zinc-700 bg-zinc-950 p-5 pb-8" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-black text-zinc-100">Notificaciones</h2><button onClick={() => setOpen(false)} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800" aria-label="Cerrar"><X size={17} /></button></div>
            {q.isLoading ? <div className="space-y-2">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
              : !q.data?.items.length ? <p className="py-8 text-center text-sm text-zinc-500">Sin notificaciones. Crea alertas de precio o sigue a traders para recibir avisos.</p>
              : <ul className="space-y-2">{q.data.items.map((n) => <li key={n.id} className={`flex gap-3 rounded-xl border p-3 ${n.read ? 'border-zinc-800 bg-zinc-900/40' : 'border-fuchsia-400/30 bg-fuchsia-400/5'}`}>{n.mint ? <TokenLogo mint={n.mint} symbol={n.title.match(/\$([A-Za-z0-9]+)/)?.[1] ?? '?'} size={30} /> : <span className="mt-0.5">{icon[n.kind]}</span>}<div className="min-w-0 flex-1"><p className="text-xs font-bold text-zinc-100">{n.title}</p>{n.body && <p className="mt-0.5 line-clamp-2 text-[11px] text-zinc-400">{n.body}</p>}{n.kind === 'follow_trade' && n.mint && <button onClick={() => { setOpen(false); openToken({ address: n.mint!, symbol: n.title.match(/\$([A-Za-z0-9…]+)/)?.[1] ?? '?', name: '', priceUsd: 0, change24h: 0, volume24h: 0, liquidityUsd: 0, pairAddress: '', imageUrl: null } as never); }} className="mt-1.5 rounded-lg bg-lime-300 px-3 py-1.5 text-[10px] font-black text-zinc-950" data-testid={`button-copy-buy-${n.id}`}>Comprar igual</button>}<p className="mt-1 text-[9px] text-zinc-600">{new Date(n.createdAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</p></div></li>)}</ul>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

const REF_KEY = 'cleopad:ref';
/** Guarda ?ref=CODIGO al entrar y lo aplica tras iniciar sesión. */
export function useReferralCapture() {
  const { authenticated } = usePrivy();
  const { notify } = useApp();
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('ref');
    if (code && /^[A-Za-z0-9]{4,16}$/.test(code)) localStorage.setItem(REF_KEY, code.toUpperCase());
  }, []);
  useEffect(() => {
    const code = localStorage.getItem(REF_KEY);
    if (!authenticated || !code) return;
    claimReferral(code).then(() => notify('Código de referido aplicado')).catch(() => undefined).finally(() => localStorage.removeItem(REF_KEY));
  }, [authenticated]); // eslint-disable-line react-hooks/exhaustive-deps
}

export function ReferralCapture() { useReferralCapture(); return null; }

/** Tarjeta de referidos en Perfil: código, enlace y lo ganado. */
export function ReferralCard() {
  const { authenticated, user } = usePrivy();
  const { notify } = useApp();
  const q = useReferrals(authenticated, user?.id ?? null);
  const [copied, setCopied] = useState(false);
  if (!authenticated) return null;
  const link = q.data ? `${window.location.origin}/?ref=${q.data.code}` : '';
  const copy = async () => { if (await copyText(link)) { setCopied(true); feedback.tap(); setTimeout(() => setCopied(false), 1500); } else notify(link); };
  const xText = 'Opero memecoins de Solana en CLEOPAD, la terminal y launchpad en español 🇻🇪 Entra con mi enlace:';
  const shareX = () => window.open(`https://x.com/intent/post?text=${encodeURIComponent(xText)}&url=${encodeURIComponent(link)}`, '_blank', 'noopener');
  const share = async () => { const r = await shareLink(link, 'Opera memecoins de Solana en CLEOPAD y gana con tus referidos'); if (r === 'copied') notify('Enlace copiado'); else if (r === 'failed') notify(link); };
  return (
    <section id="referidos" className="neon-card rounded-2xl border border-amber-300/30 bg-gradient-to-br from-amber-300/[0.08] to-transparent p-4" data-testid="referral-card">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-300"><Gift size={13} /> Invita y gana</p>
      {q.isLoading || !q.data ? <div className="mt-3 space-y-2"><Skeleton className="h-8 w-40" /><Skeleton className="h-3 w-full" /></div> : <>
        <p className="mt-2 text-lg font-black leading-tight text-zinc-100">Gana el <span className="text-amber-200">{q.data.shareBps / 100}%</span> de la comisión de cada swap de tus referidos</p><p className="mt-1 text-xs text-zinc-500">Comparte tu enlace personal: cuando alguien entre con él y opere, ganas SOL automáticamente.</p>
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-2 pl-3"><span className="font-mono text-lg font-black tracking-widest text-amber-200" data-testid="referral-code">{q.data.code}</span><span className="min-w-0 flex-1 truncate font-mono text-[10px] text-zinc-600">{link}</span><button onClick={() => void copy()} className="flex items-center gap-1 rounded-lg bg-amber-300 px-2.5 py-1.5 text-[11px] font-black text-zinc-950">{copied ? <Check size={12} /> : <Copy size={12} />}{copied ? 'Copiado' : 'Copiar'}</button><button onClick={() => void share()} aria-label="Compartir enlace" className="grid size-8 place-items-center rounded-lg border border-amber-300/40 text-amber-200" data-testid="button-referral-share"><Share2 size={14} /></button></div>
        <button onClick={shareX} className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-amber-300/40 bg-amber-300/10 py-2.5 text-xs font-black text-amber-100" data-testid="button-referral-x">Compartir en X</button>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-zinc-900 p-2"><p className="font-mono text-base font-bold text-zinc-100">{q.data.referredCount}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">Referidos</p></div>
          <div className="rounded-xl bg-zinc-900 p-2"><p className="font-mono text-base font-bold text-zinc-100">{fmtSol(q.data.feesGeneratedSol, 3)}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">Comisiones</p></div>
          <div className="rounded-xl bg-zinc-900 p-2"><p className="font-mono text-base font-bold text-amber-200">{fmtSol(q.data.earnedSol, 4)}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">Ganado</p></div>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 text-center" data-testid="referral-payout-status">
          <div className="rounded-xl bg-lime-300/10 p-2"><p className="font-mono text-sm font-bold text-lime-300">{fmtSol(q.data.paidSol, 4)}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">Pagado a tu wallet</p></div>
          <div className="rounded-xl bg-zinc-900 p-2"><p className="font-mono text-sm font-bold text-zinc-100">{fmtSol(q.data.pendingSol, 4)}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">Pendiente</p></div>
        </div>
        <p className="mt-2 text-[9px] text-zinc-600">Los pagos salen solos a tu wallet de Privy, de las comisiones que entran, cuando lo pendiente supera el mínimo (0.003 SOL). No tienes que pedir nada.</p>
      </>}
    </section>
  );
}

/** Buscador de tokens (nombre, símbolo o dirección) con resultados de Jupiter. */
export function TokenSearch() {
  const { openToken } = useApp();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const res = useTokenSearch(debounced);
  return (
    <div className="relative" data-testid="token-search">
      <div className="neon-input flex items-center gap-2 rounded-2xl px-3.5 py-3"><Search size={16} className="text-cyan-300" /><input value={q} onChange={(e) => setQ(e.target.value.slice(0, 64))} placeholder="Busca cualquier token: nombre, $ticker o dirección" className="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-600" data-testid="input-token-search" />{q && <button onClick={() => setQ('')} className="text-zinc-500" aria-label="Limpiar"><X size={15} /></button>}</div>
      {debounced.length >= 2 && (
        <div className="absolute inset-x-0 top-full z-30 mt-2 max-h-[60dvh] overflow-y-auto rounded-2xl border border-zinc-700 bg-zinc-950/95 p-2 shadow-2xl backdrop-blur-xl" data-testid="token-search-results">
          {res.isLoading ? [1, 2, 3].map((i) => <div key={i} className="flex items-center gap-3 p-2"><Skeleton className="size-9 rounded-xl" /><div className="flex-1 space-y-1.5"><Skeleton className="h-3 w-24" /><Skeleton className="h-2.5 w-32" /></div></div>)
            : !res.data?.length ? <p className="p-3 text-center text-xs text-zinc-500">{res.error ? res.error.message : 'Sin resultados.'}</p>
            : res.data.map((t) => <button key={t.address} onClick={() => { openToken(t); setQ(''); }} className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-zinc-900">
              <TokenLogo mint={t.address} symbol={t.symbol} src={t.imageUrl} size={38} />
              <div className="min-w-0 flex-1"><p className="truncate font-mono text-sm text-zinc-100">${t.symbol} <span className="font-sans text-xs text-zinc-500">{t.name}</span></p><p className="text-[10px] text-zinc-600">Liq. {fmtUsd(t.liquidityUsd)} · MC {t.marketCap ? fmtUsd(t.marketCap) : '—'}</p></div>
              <div className="text-right"><p className="font-mono text-xs text-zinc-200">{fmtUsd(t.priceUsd)}</p><p className={`font-mono text-[10px] ${t.change24h >= 0 ? 'text-lime-300' : 'text-red-300'}`}>{fmtPct(t.change24h)}</p></div>
            </button>)}
        </div>
      )}
    </div>
  );
}
