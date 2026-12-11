import { useEffect, useState } from 'react';
import { TokenChat } from '@/components/chat';
import { ArrowUpRight, BadgeCheck, Copy, LoaderCircle, Share2, ShieldCheck, ShieldOff, X } from 'lucide-react';
import { adminSetTokenVerified, getAdminOverviewQueryKey, submitVerificationRequest, type MarketToken } from '@/lib/api';
import { feeLabel, useApp } from '@/lib/app-context';
import { VerifiedBadge } from '@/components/verified';
import { AlertForm, TradePanel } from '@/components/trade-panel';
import { PriceChart } from '@/components/chart';
import { TokenLogo } from '@/components/coin';
import { copyText, shareLink } from '@/lib/push';
import { useTokenDetail } from '@/lib/api-v2';
import { useLiveToken } from '@/lib/live-price';
import { LaunchCard, LaunchedBadge } from '@/components/launchpad';
import { useLaunchToken } from '@/lib/api-dbc';
import { isMajor } from '@/lib/majors';
import { useQueryClient } from '@tanstack/react-query';
import { AnalyzePanel, SecurityBadges } from '@/components/trust';
import { ShareTokenDialog } from '@/components/share-token';

const usd = (v: number | null | undefined) => (v == null ? '—' : `$${new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 2 }).format(v)}`);

/** Detalle del token (hoja inferior): insignia de verificado, solicitud de pago y acción del admin. */
export function TokenSheet({ token: tokenIn, onClose }: { token: MarketToken | null; onClose: () => void }) {
  const { verifiedTokens, launchedTokens, permissions, fees, authenticated, requestPay, notify } = useApp();
  const isAdmin = permissions.includes('verify'); // admin y moderadores verifican
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<'trade' | 'chat'>('trade');
  const [shareOpen, setShareOpen] = useState(false);
  // Desde una call o la cartera llega un token parcial: se completa con el detalle de Jupiter.
  useEffect(() => { setView('trade'); setShareOpen(false); }, [tokenIn?.address]);
  const detail = useTokenDetail(tokenIn && !tokenIn.priceUsd ? tokenIn.address : null);
  const isLaunched = Boolean(tokenIn && (tokenIn.launchpad || launchedTokens.has(tokenIn.address)));
  const launch = useLaunchToken(isLaunched && tokenIn ? tokenIn.address : null);
  const curveHint = launch.data?.launchpad ?? tokenIn?.launchpad ?? null;
  const live = useLiveToken(tokenIn?.address ?? null, {
    pair: tokenIn?.pairAddress || null,
    pool: curveHint && !curveHint.migrated ? curveHint.pool : null,
    enabled: Boolean(tokenIn) && view === 'trade',
  });
  if (!tokenIn) return null;
  const base: MarketToken = detail.data && !tokenIn.priceUsd ? { ...tokenIn, ...detail.data, imageUrl: detail.data.imageUrl ?? tokenIn.imageUrl } : tokenIn;
  const token: MarketToken = {
    ...base,
    priceUsd: live.priceUsd ?? base.priceUsd,
    change24h: live.change24h ?? base.change24h,
    volume24h: live.volume24h ?? base.volume24h,
    liquidityUsd: live.liquidityUsd ?? base.liquidityUsd,
    marketCap: live.marketCap ?? base.marketCap,
  };
  const verified = verifiedTokens.has(token.address);
  const curve = curveHint;

  const toggle = async () => {
    setBusy(true);
    try {
      await adminSetTokenVerified(token.address, !verified);
      await queryClient.invalidateQueries({ queryKey: ['verified'] });
      await queryClient.invalidateQueries({ queryKey: getAdminOverviewQueryKey() });
      notify(verified ? 'Verificación quitada' : `$${token.symbol} verificado`);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'No se pudo actualizar');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    notify((await copyText(token.address)) ? 'Dirección copiada' : token.address);
  };

  const requestVerification = () => {
    onClose();
    requestPay({
      kind: 'verification',
      title: `Verificar $${token.symbol}`,
      description: 'Envías una solicitud para que el equipo de CLEOPAD revise y verifique este token. Si se aprueba, aparecerá con la insignia de verificado en Explorar, En Vivo y su detalle.',
      intentBody: { kind: 'verification', target: 'token', mint: token.address },
      submit: ({ wallet, signature }) => submitVerificationRequest({ target: 'token', mint: token.address, wallet, signature }),
      onDone: () => void queryClient.invalidateQueries({ queryKey: ['verification-requests'] }),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Detalle de ${token.symbol}`} data-testid="sheet-token">
      <div className="max-h-[88dvh] w-full max-w-[480px] animate-fade-up overflow-y-auto rounded-t-3xl border border-b-0 border-zinc-700 bg-zinc-950 p-5 pb-8">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <TokenLogo mint={token.address} symbol={token.symbol} src={token.imageUrl} size={56} verified={verified} />
            <div className="min-w-0"><div className="flex items-center gap-1.5"><h2 className="truncate font-mono text-lg font-bold text-zinc-100">${token.symbol}</h2>{verified && <VerifiedBadge size={18} />}</div><div className="flex items-center gap-1.5"><p className="truncate text-xs text-zinc-500">{token.name}</p>{isLaunched && <LaunchedBadge compact />}</div></div>
          </div>
          <button onClick={onClose} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800" aria-label="Cerrar"><X size={17} /></button>
        </div>
        <SecurityBadges mint={token.address} />
        <div className="mt-3 flex gap-1 rounded-2xl border border-zinc-800 bg-zinc-900 p-1" data-testid="token-tabs">{([['trade', 'Operar'], ['chat', 'Chat']] as const).map(([id, label]) => <button key={id} onClick={() => setView(id)} className={`flex-1 rounded-xl py-2 text-xs font-bold ${view === id ? 'bg-lime-300 text-zinc-950' : 'text-zinc-500'}`} data-testid={`token-tab-${id}`}>{label}</button>)}</div>
        {view === 'chat' ? <TokenChat mint={token.address} /> : <>
        {verified && <p className="mt-4 flex items-center gap-2 rounded-xl border border-sky-300/25 bg-sky-300/10 p-3 text-xs font-semibold text-sky-200"><BadgeCheck size={15} /> {isMajor(token.address) ? "Activo principal de Solana · datos de CoinGecko." : "Token verificado por CLEOPAD."}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div><p className="flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-zinc-600">Precio{live.live && <span className="inline-flex items-center gap-1 rounded-full border border-lime-300/30 bg-lime-300/10 px-1.5 py-0.5 text-[8px] font-bold tracking-wider text-lime-300" data-testid="token-live"><span className="size-1.5 animate-pulse rounded-full bg-lime-300" />EN VIVO</span>}</p><p className="mt-1 font-mono text-sm text-zinc-100">${token.priceUsd.toLocaleString('en-US', { maximumSignificantDigits: 6 })}</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-zinc-600">Cambio 24h</p><p className={`mt-1 font-mono text-sm ${token.change24h >= 0 ? 'text-lime-300' : 'text-red-300'}`}>{token.change24h >= 0 ? '+' : ''}{token.change24h.toFixed(2)}%</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-zinc-600">Volumen 24h</p><p className="mt-1 font-mono text-sm text-zinc-100">{usd(token.volume24h)}</p></div>
          <div><p className="text-[9px] uppercase tracking-wider text-zinc-600">Liquidez</p><p className="mt-1 font-mono text-sm text-zinc-100">{usd(token.liquidityUsd)}</p></div>
        </div>
        {isLaunched && <LaunchCard mint={token.address} />}
        <PriceChart mint={token.address} pair={live.pair || token.pairAddress || null} live={live} />
        <TradePanel token={token} curve={curve} />
        <AnalyzePanel mint={token.address} />
        <AlertForm token={token} />
        <p className="mt-3 break-all rounded-xl bg-zinc-900 px-3 py-2 font-mono text-[10px] text-zinc-500">{token.address}</p>
        <button onClick={() => setShareOpen(true)} className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3 text-sm font-bold text-zinc-950" data-testid="button-share-token"><Share2 size={15} /> Compartir ${token.symbol}</button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button onClick={() => void copy()} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-3 text-xs font-bold text-zinc-200"><Copy size={14} /> Copiar</button>
          <a href={`https://dexscreener.com/solana/${encodeURIComponent(token.pairAddress || token.address)}`} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-3 text-xs font-bold text-lime-300">DexScreener <ArrowUpRight size={14} /></a>
        </div>
        {isAdmin ? (
          <button onClick={() => void toggle()} disabled={busy} className={`mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold disabled:opacity-50 ${verified ? 'border border-red-300/30 text-red-200' : 'bg-amber-300 text-zinc-950'}`} data-testid="button-admin-toggle-token">
            {busy ? <LoaderCircle size={15} className="animate-spin" /> : verified ? <ShieldOff size={15} /> : <ShieldCheck size={15} />}{verified ? 'Quitar verificación (equipo)' : 'Verificar token (equipo)'}
          </button>
        ) : !verified && (
          <button onClick={requestVerification} disabled={!authenticated || !fees?.configured} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3.5 text-sm font-bold text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-request-token-verification">
            <ShieldCheck size={15} /> Solicitar verificación · {feeLabel(fees, 'verification')}
          </button>
        )}
        {!isAdmin && !verified && !authenticated && <p className="mt-2 text-center text-[10px] text-zinc-600">Conecta tu wallet para solicitar la verificación.</p>}
        </>}
      </div>
      {shareOpen && <ShareTokenDialog token={token} onClose={() => setShareOpen(false)} />}
    </div>
  );
}
