import { useEffect, useRef, useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { ClipboardCopy, Download, LogIn, Share2, TrendingDown, TrendingUp, Wallet, X } from 'lucide-react';
import { shareImage } from '@/lib/push';
import { feedback } from '@/lib/feedback';
import { fmtPct, fmtSol, fmtUsd, useMyTrades, usePortfolio, useReferrals, type Holding, type Portfolio } from '@/lib/api-v2';
import { useApp } from '@/lib/app-context';
import { Skeleton } from '@/components/trade-panel';
import { TokenLogo } from '@/components/coin';
import { useTokenBatch } from '@/lib/api-v3';
import type { MarketToken } from '@/lib/api';
import { BuyWithCardButton, BuyWithCardNote } from '@/components/buy-card';

const toMarket = (h: Holding): MarketToken => ({ address: h.mint, pairAddress: '', name: h.name, symbol: h.symbol, priceUsd: h.priceUsd, change24h: 0, volume24h: 0, liquidityUsd: 0, marketCap: null, imageUrl: h.icon });

export function PortfolioPage() {
  const { authenticated, login, user } = usePrivy();
  const { wallet, openToken, openBuySol } = useApp();
  const q = usePortfolio(authenticated ? wallet : null, user?.id ?? null);
  const [card, setCard] = useState<{ title: string; pnlSol: number; pnlPct: number | null; pnlUsd: number } | null>(null);

  if (!authenticated) return <section className="space-y-5 pt-2"><Hero /><button onClick={() => void login()} className="neon-card flex w-full items-center justify-center gap-2 rounded-2xl py-4 text-sm font-bold text-lime-200" data-testid="button-login-portfolio"><LogIn size={15} /> Conecta tu wallet para ver tu cartera</button></section>;
  const p = q.data;
  return (
    <section className="space-y-5 pt-2" data-testid="portfolio-page">
      <Hero />
      <div className="space-y-2"><BuyWithCardButton solUsd={p?.solPriceUsd} testId="button-buy-card-portfolio" /><BuyWithCardNote className="px-1" /><button onClick={openBuySol} className="flex w-full items-center justify-center gap-2 rounded-2xl border border-lime-300/40 bg-lime-300/10 py-3 text-sm font-bold text-lime-300" data-testid="button-buy-sol"><Wallet size={15} /> Comprar SOL (P2P)</button></div>
      {!wallet ? <p className="rounded-2xl border border-zinc-800 p-4 text-sm text-zinc-500">Tu sesión no tiene wallet Solana de Privy todavía.</p> : q.isLoading || !p ? <PortfolioSkeleton /> : <>
        <Summary p={p} onShare={() => setCard({ title: 'Mi cartera', pnlSol: p.totals.pnlSol, pnlPct: p.totals.pnlPct, pnlUsd: p.totals.pnlUsd })} />
        <div className="space-y-2.5">
          <div className="flex items-center justify-between"><h2 className="text-sm font-bold text-zinc-100">Posiciones</h2><span className="text-[10px] text-zinc-600">PnL según tus swaps en CLEOPAD</span></div>
          {p.holdings.length === 0 ? <p className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 text-center text-sm text-zinc-500" data-testid="portfolio-empty">Aún no tienes tokens. Compra desde el detalle de cualquier token.</p> :
            p.holdings.map((h) => <HoldingRow key={h.mint} h={h} solUsd={p.solPriceUsd} onOpen={() => openToken(toMarket(h))} onShare={() => setCard({ title: `$${h.symbol}`, pnlSol: h.pnlSol ?? 0, pnlPct: h.pnlPct, pnlUsd: (h.pnlSol ?? 0) * p.solPriceUsd })} />)}
        </div>
        <RecentTrades userKey={user?.id ?? null} holdings={p.holdings} />
      </>}
      {card && <PnlCardDialog {...card} onClose={() => setCard(null)} />}
    </section>
  );
}

/** Últimas operaciones hechas en CLEOPAD, con el logo de cada token. */
function RecentTrades({ userKey, holdings }: { userKey: string | null; holdings: Holding[] }) {
  const { openToken } = useApp();
  const trades = useMyTrades(true, userKey);
  const rows = (trades.data ?? []).slice(0, 8);
  const unknown = [...new Set(rows.map((t) => t.mint).filter((m) => !holdings.some((h) => h.mint === m)))];
  const batch = useTokenBatch(unknown);
  if (rows.length === 0) return null;
  const info = (mint: string) => { const h = holdings.find((x) => x.mint === mint); if (h) return { symbol: h.symbol, icon: h.icon, token: toMarket(h) }; const b = batch.data?.find((x) => x.address === mint); return { symbol: b?.symbol ?? mint.slice(0, 4), icon: b?.imageUrl ?? null, token: b ?? null }; };
  return <div className="space-y-2.5" data-testid="recent-trades"><h2 className="text-sm font-bold text-zinc-100">Operaciones recientes</h2>
    <div className="divide-y divide-zinc-800/60 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-1">{rows.map((t) => { const i = info(t.mint); const buy = t.side === 'buy'; return (
      <button key={t.id} onClick={() => i.token && openToken(i.token)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left" data-testid={`trade-${t.id}`}>
        <TokenLogo mint={t.mint} symbol={i.symbol} src={i.icon} size={36} />
        <div className="min-w-0 flex-1"><p className="truncate font-mono text-sm font-bold text-zinc-100">${i.symbol}</p><p className="text-[10px] text-zinc-500">{new Date(t.createdAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</p></div>
        <div className="text-right"><p className={`text-[11px] font-bold uppercase ${buy ? 'text-lime-300' : 'text-red-300'}`}>{buy ? 'Compra' : 'Venta'}</p><p className="font-mono text-[11px] text-zinc-400">{fmtSol(t.solAmount, 3)}</p></div>
      </button>); })}</div></div>;
}

function Hero() {
  return <div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500"><Wallet size={14} /> Tu cartera</div><h1 className="text-4xl font-bold leading-[.95] tracking-[-0.06em] text-zinc-100">Tus ganancias,<br /><span className="neon-text">a la vista.</span></h1></div>;
}

function PortfolioSkeleton() {
  return <div className="space-y-3" data-testid="portfolio-loading"><div className="rounded-2xl border border-zinc-800 p-5"><Skeleton className="h-3 w-24" /><Skeleton className="mt-3 h-8 w-44" /><Skeleton className="mt-4 h-3 w-full" /></div>{[1, 2, 3].map((i) => <div key={i} className="flex items-center gap-3 rounded-2xl border border-zinc-800 p-4"><Skeleton className="size-10 rounded-xl" /><div className="flex-1 space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-3 w-16" /></div><Skeleton className="h-6 w-16" /></div>)}</div>;
}

function Summary({ p, onShare }: { p: Portfolio; onShare: () => void }) {
  const up = p.totals.pnlSol >= 0;
  return (
    <div className="neon-card relative overflow-hidden rounded-2xl p-5" data-testid="portfolio-summary">
      <div className="pointer-events-none absolute -right-10 -top-10 size-40 rounded-full bg-fuchsia-500/20 blur-3xl" />
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Valor total</p>
      <p className="mt-1 font-mono text-3xl font-bold text-zinc-50">{fmtUsd(p.totals.valueUsd)}</p>
      <p className="mt-1 text-xs text-zinc-500">{fmtSol(p.sol.amount)} · {fmtUsd(p.sol.usd)} en SOL</p>
      <div className="mt-4 flex items-end justify-between border-t border-zinc-800 pt-3">
        <div><p className="text-[10px] uppercase tracking-wider text-zinc-500">PnL total</p><p className={`mt-1 flex items-center gap-1 font-mono text-lg font-bold ${up ? 'text-lime-300' : 'text-red-300'}`}>{up ? <TrendingUp size={16} /> : <TrendingDown size={16} />}{up ? '+' : ''}{fmtSol(p.totals.pnlSol)} <span className="text-xs">{fmtPct(p.totals.pnlPct)}</span></p></div>
        <button onClick={onShare} className="flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3 py-2 text-xs font-bold text-zinc-950" data-testid="button-share-pnl"><Share2 size={13} /> Tarjeta PnL</button>
      </div>
    </div>
  );
}

function HoldingRow({ h, solUsd, onOpen, onShare }: { h: Holding; solUsd: number; onOpen: () => void; onShare: () => void }) {
  const up = (h.pnlSol ?? 0) >= 0;
  return (
    <article className="flex items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5" data-testid={`holding-${h.mint}`}>
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <TokenLogo mint={h.mint} symbol={h.symbol} src={h.icon} size={42} />
        <div className="min-w-0"><p className="truncate font-mono text-sm font-semibold text-zinc-100">${h.symbol}</p><p className="truncate text-[11px] text-zinc-500">{h.amount.toLocaleString('es-ES', { maximumFractionDigits: 2 })} · {fmtUsd(h.valueUsd)}</p></div>
      </button>
      <div className="text-right">
        {h.pnlSol !== null ? <><p className={`font-mono text-sm font-bold ${up ? 'text-lime-300' : 'text-red-300'}`}>{fmtPct(h.pnlPct)}</p><p className="font-mono text-[10px] text-zinc-500">{up ? '+' : ''}{fmtSol(h.pnlSol, 3)} · {fmtUsd(Math.abs(h.pnlSol * solUsd))}</p></> : <p className="text-[10px] text-zinc-600">Sin historial</p>}
      </div>
      {h.pnlSol !== null && <button onClick={onShare} className="grid size-8 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100" aria-label="Compartir PnL"><Share2 size={14} /></button>}
    </article>
  );
}

/** Tarjeta de PnL como imagen (canvas) para compartir en X/Telegram. */
export function PnlCardDialog({ title, pnlSol, pnlPct, pnlUsd, onClose }: { title: string; pnlSol: number; pnlPct: number | null; pnlUsd: number; onClose: () => void }) {
  const { authenticated, user } = usePrivy();
  const refs = useReferrals(authenticated, user?.id ?? null);
  const { notify } = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const code = refs.data?.code ?? null;

  useEffect(() => {
    const c = canvasRef.current; if (!c) return;
    const g = c.getContext('2d'); if (!g) return;
    const logo = new Image(); let cancelled = false;
    const draw = () => {
    if (cancelled) return;
    const W = 1200, H = 675; c.width = W; c.height = H;
    const up = pnlSol >= 0; const accent = up ? '#bef264' : '#f87171';
    g.fillStyle = '#07070a'; g.fillRect(0, 0, W, H);
    const grad = g.createRadialGradient(W * 0.85, H * 0.1, 10, W * 0.85, H * 0.1, 700); grad.addColorStop(0, up ? 'rgba(190,242,100,.35)' : 'rgba(248,113,113,.3)'); grad.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grad; g.fillRect(0, 0, W, H);
    const grad2 = g.createRadialGradient(80, H, 10, 80, H, 600); grad2.addColorStop(0, 'rgba(34,211,238,.25)'); grad2.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = grad2; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 1; for (let x = 0; x < W; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (let y = 0; y < H; y += 48) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    if (logo.complete && logo.naturalWidth > 0) g.drawImage(logo, 70, 58, 68, 68); else { g.fillStyle = '#bef264'; g.beginPath(); g.roundRect(70, 64, 56, 56, 14); g.fill(); }
    g.fillStyle = '#fafafa'; g.font = '900 44px Inter, sans-serif'; g.fillText('CLEO', 156, 108); const cw = g.measureText('CLEO').width; g.fillStyle = '#bef264'; g.fillText('PAD', 156 + cw, 108);
    g.fillStyle = '#a1a1aa'; g.font = '600 34px Inter, sans-serif'; g.fillText(title, 70, 230);
    g.shadowColor = accent; g.shadowBlur = 40; g.fillStyle = accent; g.font = '900 150px Inter, sans-serif';
    g.fillText(pnlPct == null ? `${up ? '+' : ''}${pnlSol.toFixed(3)} SOL` : `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%`, 64, 400); g.shadowBlur = 0;
    g.fillStyle = '#e4e4e7'; g.font = '500 44px Inter, sans-serif'; g.fillText(`${up ? '+' : ''}${pnlSol.toFixed(4)} SOL  ·  ${up ? '+' : '-'}$${Math.abs(pnlUsd).toFixed(2)}`, 70, 480);
    g.fillStyle = '#71717a'; g.font = '500 26px Inter, sans-serif'; g.fillText(code ? `Opera conmigo: ${window.location.host}/?ref=${code}` : 'Opera memecoins de Solana en CLEOPAD', 70, 600);
    g.fillText(new Date().toLocaleDateString('es-ES', { dateStyle: 'medium' }), W - 70 - g.measureText(new Date().toLocaleDateString('es-ES', { dateStyle: 'medium' })).width, 600);
    setUrl(c.toDataURL('image/png'));
    };
    logo.onload = draw; logo.onerror = draw; logo.src = '/logo.svg';
    return () => { cancelled = true; };
  }, [title, pnlSol, pnlPct, pnlUsd, code]);

  const toBlob = async () => { const c = canvasRef.current; return c ? new Promise<Blob | null>((r) => c.toBlob(r, 'image/png')) : null; };
  const caption = `${title} ${pnlPct == null ? '' : `${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%`} en CLEOPAD${code ? ` · código ${code}` : ''}`;
  const share = async () => {
    const blob = await toBlob(); if (!blob) return;
    const r = await shareImage(blob, 'cleopad-pnl.png', caption);
    if (r !== 'cancelled') { feedback.success(); notify(r === 'shared' ? 'Compartido' : r === 'copied' ? 'Imagen copiada al portapapeles' : 'Imagen descargada'); }
  };
  const copy = async () => {
    const blob = await toBlob(); if (!blob) return;
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); feedback.success(); notify('Imagen copiada al portapapeles'); }
    catch { notify('Tu navegador no permite copiar la imagen: usa Descargar'); }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Tarjeta de PnL" data-testid="pnl-card-dialog">
      <div className="w-full max-w-[460px] rounded-3xl border border-zinc-700 bg-zinc-950 p-4">
        <div className="mb-3 flex items-center justify-between"><p className="text-sm font-bold text-zinc-100">Tarjeta de PnL</p><button onClick={onClose} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800" aria-label="Cerrar"><X size={16} /></button></div>
        <canvas ref={canvasRef} className="hidden" />
        {url ? <img src={url} alt="Tarjeta de PnL" className="w-full rounded-2xl border border-zinc-800" data-testid="pnl-card-image" /> : <Skeleton className="aspect-[16/9] w-full" />}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button onClick={() => void share()} className="flex items-center justify-center gap-1.5 rounded-xl bg-lime-300 py-3 text-xs font-bold text-zinc-950" data-testid="button-pnl-share"><Share2 size={14} /> Compartir</button>
          <button onClick={() => void copy()} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-3 text-xs font-bold text-zinc-200" data-testid="button-pnl-copy"><ClipboardCopy size={14} /> Copiar</button>
          <a href={url ?? '#'} download="cleopad-pnl.png" className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-3 text-xs font-bold text-zinc-200"><Download size={14} /> Descargar</a>
        </div>
      </div>
    </div>
  );
}
