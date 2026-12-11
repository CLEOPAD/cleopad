import { useState } from 'react';
import { createPortal } from 'react-dom';
import { usePrivy } from '@privy-io/react-auth';
import { Copy, ExternalLink, Trophy, X } from 'lucide-react';
import { useTopTraders, useTrader, type TraderRow } from '@/lib/api-v4';
import { fmtSol } from '@/lib/api-v2';
import { useApp } from '@/lib/app-context';
import { copyText } from '@/lib/push';
import { Avatar } from '@/components/brand';
import { FounderBadge } from '@/components/verified';
import { FollowButton } from '@/components/social';
import { Skeleton } from '@/components/trade-panel';
import { TokenLogo } from '@/components/coin';
import { FIATS, p2pLinks, useP2pFiat, type Fiat } from '@/lib/p2p';
import { BuyWithCardButton, BuyWithCardNote } from '@/components/buy-card';

const pnlCls = (v: number) => (v >= 0 ? 'text-lime-300' : 'text-red-300');
const signed = (v: number) => `${v >= 0 ? '+' : ''}${fmtSol(v)}`;

/** Top traders por PnL realizado y volumen en CLEOPAD (7 d por defecto). */
export function TopTraders() {
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const q = useTopTraders(days);
  const { openTrader } = useApp();
  return (
    <section className="space-y-3" data-testid="top-traders">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 text-xs font-bold text-zinc-300"><Trophy size={14} className="text-lime-300" /> Top traders</p>
        <div className="flex gap-1 rounded-full bg-zinc-900 p-1">{([1, 7, 30] as const).map((d) => <button key={d} onClick={() => setDays(d)} className={`rounded-full px-3 py-1 text-[10px] font-bold ${days === d ? 'bg-lime-300 text-zinc-950' : 'text-zinc-500'}`}>{d === 1 ? '24h' : `${d}d`}</button>)}</div>
      </div>
      {q.isLoading ? [1, 2, 3].map((i) => <Skeleton key={i} className="h-16 w-full" />)
        : !q.data?.length ? <p className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 text-center text-sm text-zinc-500">Aún no hay swaps en esta ventana. Opera una moneda desde CLEOPAD para aparecer aquí.</p>
        : q.data.map((r: TraderRow) => (
          <article key={r.userId} className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5" data-testid={`trader-${r.rank}`}>
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-zinc-800 font-mono text-[11px] font-bold text-zinc-400">{r.rank}</span>
            <button onClick={() => openTrader(r.userId)} className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
              <Avatar src={r.avatarUrl} seed={r.userId} size={32} founder={r.isFounder} className="rounded-full" />
              <div className="min-w-0"><p className="flex items-center gap-1.5 truncate text-sm font-bold text-zinc-100">{r.handle}{r.isFounder && <FounderBadge compact />}</p><p className="text-[10px] text-zinc-500">{r.trades} swaps · vol. {fmtSol(r.volumeSol)}</p></div>
            </button>
            <div className="text-right"><p className={`font-mono text-sm font-bold ${pnlCls(r.pnlSol)}`}>{signed(r.pnlSol)}</p><p className="text-[9px] text-zinc-600">PnL est.</p></div>
            <FollowButton userId={r.userId} compact />
          </article>
        ))}
      <p className="text-[9px] text-zinc-600">PnL estimado = ganancia realizada de ventas hechas desde CLEOPAD (costo promedio). No es consejo financiero.</p>
    </section>
  );
}

/** Perfil público de un trader: PnL, swaps recientes, seguir y «Comprar igual». */
export function TraderSheet({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const { user } = usePrivy();
  const { openToken, userId: me } = useApp();
  const q = useTrader(userId, user?.id ?? null);
  if (!userId) return null;
  const t = q.data;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Perfil de trader" onClick={onClose} data-testid="sheet-trader">
      <div className="max-h-[85dvh] w-full max-w-[480px] animate-fade-up overflow-y-auto rounded-t-3xl border border-b-0 border-zinc-700 bg-zinc-950 p-5 pb-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          {!t ? <Skeleton className="h-12 w-48" /> : (
            <div className="flex min-w-0 items-center gap-3"><Avatar src={t.avatarUrl} seed={t.userId} size={52} founder={t.isFounder} className="rounded-full" />
              <div className="min-w-0"><p className="flex items-center gap-1.5 truncate text-lg font-bold text-zinc-100">{t.handle}{t.isFounder && <FounderBadge compact />}</p><p className="text-[11px] text-zinc-500">{t.followers} seguidores</p></div></div>
          )}
          <button onClick={onClose} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800" aria-label="Cerrar"><X size={17} /></button>
        </div>
        {t && <>
          {!t.isSelf && me && <div className="mt-3"><FollowButton userId={t.userId} /></div>}
          <div className="mt-4 grid grid-cols-3 gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3 text-center">
            <div><p className="text-[9px] uppercase text-zinc-600">PnL 7d</p><p className={`mt-1 font-mono text-xs font-bold ${pnlCls(t.week.pnlSol)}`}>{signed(t.week.pnlSol)}</p></div>
            <div><p className="text-[9px] uppercase text-zinc-600">Vol. 7d</p><p className="mt-1 font-mono text-xs text-zinc-100">{fmtSol(t.week.volumeSol)}</p></div>
            <div><p className="text-[9px] uppercase text-zinc-600">PnL total</p><p className={`mt-1 font-mono text-xs font-bold ${pnlCls(t.all.pnlSol)}`}>{signed(t.all.pnlSol)}</p></div>
          </div>
          <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-zinc-500">Swaps recientes</p>
          {t.recent.length === 0 ? <p className="mt-2 text-sm text-zinc-500">Aún no ha operado desde CLEOPAD.</p> : (
            <ul className="mt-2 space-y-2">{t.recent.map((r) => (
              <li key={r.id} className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-2.5">
                <TokenLogo mint={r.mint} symbol={r.symbol ?? '?'} size={28} />
                <div className="min-w-0 flex-1"><p className="text-xs font-bold text-zinc-100"><span className={r.side === 'buy' ? 'text-lime-300' : 'text-red-300'}>{r.side === 'buy' ? 'Compró' : 'Vendió'}</span> ${r.symbol ?? `${r.mint.slice(0, 4)}…`}</p><p className="text-[10px] text-zinc-500">{fmtSol(r.solAmount)} · {new Date(r.createdAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</p></div>
                {r.side === 'buy' && <button onClick={() => { onClose(); openToken({ address: r.mint, symbol: r.symbol ?? '?', name: r.symbol ?? '', priceUsd: 0, change24h: 0, volume24h: 0, liquidityUsd: 0, pairAddress: '', imageUrl: null } as never); }} className="rounded-lg bg-lime-300 px-2.5 py-1.5 text-[10px] font-bold text-zinc-950">Comprar igual</button>}
              </li>))}</ul>
          )}
          <p className="mt-3 text-[9px] text-zinc-600">Datos de swaps hechos en CLEOPAD. Copiar no garantiza el mismo resultado. No es consejo financiero. Cada compra la decides y firmas tú.</p>
        </>}
        {q.isError && <p className="mt-4 text-sm text-red-300">No se pudo cargar este perfil.</p>}
      </div>
    </div>,
    document.body,
  );
}

/** Hoja «Comprar SOL»: enlaces a P2P de terceros en la moneda del país + copiar tu dirección. CLEOPAD no maneja el dinero. */
export function BuySolSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { wallet, notify } = useApp();
  const { fiat, choose } = useP2pFiat();
  if (!open) return null;
  const links = p2pLinks(fiat);
  const current = FIATS.find((f) => f.code === fiat)?.label ?? fiat;
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Comprar SOL" onClick={onClose} data-testid="sheet-buy-sol">
      <div className="w-full max-w-[480px] animate-fade-up rounded-t-3xl border border-b-0 border-zinc-700 bg-zinc-950 p-5 pb-8" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-zinc-100">Comprar SOL</h2><button onClick={onClose} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800" aria-label="Cerrar"><X size={17} /></button></div>
        <div className="mt-3 space-y-1.5 rounded-2xl border border-lime-300/25 bg-lime-300/5 p-3"><BuyWithCardButton testId="button-buy-card-sheet" /><BuyWithCardNote /></div>
        <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-zinc-500">O por P2P</p>
        <p className="mt-1 text-xs text-zinc-400">Compra SOL con Pago Móvil o transferencia a otra persona en un P2P, y envíalo a tu wallet de CLEOPAD.</p>
        <div className="mt-3 flex items-center justify-between gap-3">
          <p className="text-[11px] text-zinc-400">Moneda: <span className="font-bold text-zinc-200">{current}</span></p>
          <label className="sr-only" htmlFor="p2p-fiat">Cambiar moneda</label>
          <select id="p2p-fiat" value={fiat} onChange={(e) => choose(e.target.value as Fiat)} className="rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-bold text-zinc-200" data-testid="select-p2p-fiat">{FIATS.map((f) => <option key={f.code} value={f.code}>{f.label}</option>)}</select>
        </div>
        <div className="mt-4 space-y-2">{links.map((l) => (
          <a key={l.name} href={l.href} target="_blank" rel="noreferrer noopener" className="flex items-center justify-between rounded-2xl border border-zinc-700 bg-zinc-900 p-4 hover:border-lime-300"><span><span className="block text-sm font-bold text-zinc-100">{l.name}</span><span className="text-[11px] text-zinc-500">{l.sub}</span></span><ExternalLink size={16} className="text-lime-300" /></a>))}</div>
        <p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-zinc-500">Tu dirección de Solana</p>
        {wallet ? (
          <button onClick={async () => notify((await copyText(wallet)) ? 'Dirección copiada' : wallet)} className="mt-2 flex w-full items-center justify-between gap-3 rounded-xl border border-lime-300/30 bg-lime-300/5 p-3 text-left" data-testid="button-copy-address"><span className="break-all font-mono text-[11px] text-zinc-200">{wallet}</span><Copy size={16} className="shrink-0 text-lime-300" /></button>
        ) : <p className="mt-2 text-xs text-zinc-500">Conecta tu wallet para ver tu dirección.</p>}
        <p className="mt-3 text-[10px] leading-relaxed text-zinc-600">Enlaces de terceros: CLEOPAD no maneja tu dinero ni participa en esas operaciones. Verifica siempre al vendedor, usa el escrow del P2P y envía solo a tu dirección de Solana (red SOL). No es consejo financiero.</p>
      </div>
    </div>,
    document.body,
  );
}

/** Botón «Comprar SOL» reutilizable (Perfil). */
export function BuySolButton() {
  const { openBuySol } = useApp();
  return <button onClick={openBuySol} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-lime-300/40 bg-lime-300/10 py-3 text-sm font-bold text-lime-300" data-testid="button-buy-sol-profile">Comprar SOL (P2P)</button>;
}
