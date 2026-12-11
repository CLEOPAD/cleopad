import { useEffect, useMemo, useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, BellPlus, CheckCircle2, CircleHelp, LoaderCircle, Settings2, ShieldAlert, ShieldCheck, Trash2, XCircle, Zap } from 'lucide-react';
import {
  createAlert, deleteAlert, fetchQuote, fmtSol, fmtUsd, fromRaw, toRaw, useAlerts, usePortfolio, useSafety, useSwapConfig, useTokenDetail,
  type SwapQuote,
} from '@/lib/api-v2';
import type { LaunchInfo, MarketToken } from '@/lib/api';
import { useSwapper, type SwapPhase } from '@/lib/trade';
import { feedback } from '@/lib/feedback';
import { useApp } from '@/lib/app-context';
import { TokenLogo } from '@/components/coin';
import { DepositButton } from '@/components/deposit-sheet';
import { InviteButton } from '@/components/trust';

const SLIPPAGE_KEY = 'cleopad:slippageBps';
const readSlippage = () => { const v = Number(localStorage.getItem(SLIPPAGE_KEY)); return Number.isInteger(v) && v >= 10 && v <= 5000 ? v : 100; };

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton rounded-lg ${className}`} />;
}

/** Comprar / vender cualquier token de Solana vía Jupiter, firmado con la wallet de Privy. */
export function TradePanel({ token, curve }: { token: MarketToken; curve?: LaunchInfo | null }) {
  const { authenticated, login, user } = usePrivy();
  const { wallet, notify, openBuySol } = useApp();
  const queryClient = useQueryClient();
  const config = useSwapConfig();
  const detail = useTokenDetail(token.address);
  const portfolio = usePortfolio(authenticated ? wallet : null, user?.id ?? null);
  const swapper = useSwapper();
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [amount, setAmount] = useState('0.1');
  const [slippageBps, setSlippageBps] = useState(readSlippage);
  const [showSlip, setShowSlip] = useState(false);
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [phase, setPhase] = useState<SwapPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [lastSig, setLastSig] = useState<string | null>(null);

  const decimals = detail.data?.decimals ?? (curve ? 6 : null);
  const buyClosed = Boolean(curve && curve.curveComplete && !curve.migrated);
  const holding = portfolio.data?.holdings.find((h) => h.mint === token.address);
  const solBalance = portfolio.data?.sol.amount ?? null;
  const rawAmount = useMemo(() => (side === 'buy' ? toRaw(amount, 9) : decimals == null ? null : toRaw(amount, decimals)), [amount, side, decimals]);

  useEffect(() => { localStorage.setItem(SLIPPAGE_KEY, String(slippageBps)); }, [slippageBps]);
  useEffect(() => { setAmount(side === 'buy' ? '0.1' : ''); setQuote(null); setError(null); }, [side]);

  // Cotización con debounce.
  useEffect(() => {
    setQuote(null); setQuoteError(null);
    if (!rawAmount) return;
    const t = setTimeout(async () => {
      setQuoting(true);
      try { setQuote(await fetchQuote({ mint: token.address, side, amount: rawAmount, slippageBps })); }
      catch (e) { setQuoteError(e instanceof Error ? e.message : 'Sin ruta para este swap.'); }
      finally { setQuoting(false); }
    }, 450);
    return () => clearTimeout(t);
  }, [rawAmount, side, slippageBps, token.address]);

  const outLabel = quote ? (side === 'buy' ? (decimals == null ? '…' : `${fromRaw(quote.outAmount, decimals).toLocaleString('es-ES', { maximumFractionDigits: 4 })} $${token.symbol}`) : fmtSol(fromRaw(quote.outAmount, 9))) : null;
  const minLabel = quote ? (side === 'buy' ? (decimals == null ? '' : `${fromRaw(quote.minOut, decimals).toLocaleString('es-ES', { maximumFractionDigits: 4 })}`) : fmtSol(fromRaw(quote.minOut, 9))) : null;
  const busy = phase === 'building' || phase === 'signing' || phase === 'confirming';
  const insufficient = side === 'buy' ? solBalance !== null && rawAmount !== null && Number(rawAmount) / 1e9 > solBalance : holding ? rawAmount !== null && BigInt(rawAmount) > BigInt(holding.rawAmount || '0') : rawAmount !== null && authenticated && !portfolio.isLoading;

  const execute = async () => {
    if (!authenticated) { void login(); return; }
    if (!rawAmount) return;
    setError(null); setLastSig(null);
    try {
      const { signature, trade } = await swapper.swap({ mint: token.address, side, amount: rawAmount, slippageBps }, setPhase);
      setLastSig(signature); feedback.success();
      notify(trade ? `${side === 'buy' ? 'Compraste' : 'Vendiste'} $${token.symbol}` : 'Swap enviado. Se reflejará en tu cartera en unos segundos.');
      void queryClient.invalidateQueries({ queryKey: ['portfolio'] });
    } catch (e) {
      setPhase('idle'); feedback.error();
      setError(e instanceof Error ? e.message : 'No se pudo completar el swap.');
    }
  };

  const phaseLabel: Record<SwapPhase, string> = { idle: '', building: 'Armando la ruta…', signing: 'Firma en tu wallet…', confirming: 'Confirmando en Solana…', done: '' };
  const feePct = (config.data?.feeBps ?? 50) / 100;

  return (
    <section className="neon-card mt-4 rounded-2xl p-4" data-testid="trade-panel">
      <div className="flex items-center gap-1 rounded-xl bg-zinc-950 p-1">
        {(['buy', 'sell'] as const).map((s) => (
          <button key={s} onClick={() => setSide(s)} className={`flex-1 rounded-lg py-2 text-xs font-bold uppercase tracking-wider transition ${side === s ? (s === 'buy' ? 'bg-lime-300 text-zinc-950' : 'bg-fuchsia-400 text-zinc-950') : 'text-zinc-500 hover:text-zinc-200'}`} data-testid={`tab-${s}`}>{s === 'buy' ? 'Comprar' : 'Vender'}</button>
        ))}
        <button onClick={() => setShowSlip(!showSlip)} className="ml-1 flex items-center gap-1 rounded-lg px-2 py-2 font-mono text-[10px] text-zinc-400 hover:text-zinc-100" aria-label="Ajustar slippage" data-testid="button-slippage"><Settings2 size={13} />{slippageBps / 100}%</button>
      </div>
      {showSlip && (
        <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950 p-3" data-testid="slippage-settings">
          <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Slippage máximo</p>
          <div className="mt-2 flex gap-2">
            {[50, 100, 300, 1000].map((b) => <button key={b} onClick={() => setSlippageBps(b)} className={`flex-1 rounded-lg py-1.5 font-mono text-xs ${slippageBps === b ? 'bg-cyan-300 text-zinc-950' : 'border border-zinc-800 text-zinc-400'}`}>{b / 100}%</button>)}
            <input type="number" min={0.1} max={50} step={0.1} value={slippageBps / 100} onChange={(e) => { const v = Math.round(Number(e.target.value) * 100); if (v >= 10 && v <= 5000) setSlippageBps(v); }} className="w-16 rounded-lg border border-zinc-800 bg-zinc-900 px-2 text-center font-mono text-xs text-zinc-100 outline-none focus:border-cyan-300" aria-label="Slippage personalizado" />
          </div>
          {slippageBps >= 1000 && <p className="mt-2 text-[10px] text-amber-300">Slippage alto: podrías recibir mucho menos de lo cotizado.</p>}
        </div>
      )}
      <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5">
        <div className="flex items-center justify-between text-[10px] text-zinc-500"><span>{side === 'buy' ? 'Pagas' : 'Vendes'}</span><span>{side === 'buy' ? (solBalance !== null ? `Saldo: ${fmtSol(solBalance)}` : '') : holding ? `Tienes: ${holding.amount.toLocaleString('es-ES', { maximumFractionDigits: 4 })}` : authenticated ? 'Sin saldo de este token' : ''}</span></div>
        <div className="mt-1 flex items-center gap-2">
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 24))} placeholder="0.0" className="min-w-0 flex-1 bg-transparent font-mono text-2xl text-zinc-100 outline-none placeholder:text-zinc-700" data-testid="input-trade-amount" />
          <span className="rounded-lg bg-zinc-900 px-2 py-1 font-mono text-xs text-zinc-300">{side === 'buy' ? 'SOL' : `$${token.symbol}`}</span>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {side === 'buy'
          ? (config.data?.quickBuySol ?? [0.1, 0.5, 1]).map((v) => <button key={v} onClick={() => setAmount(String(v))} className={`quick-btn rounded-lg py-2 font-mono text-xs font-bold ${amount === String(v) ? 'is-active' : ''}`} data-testid={`quick-buy-${v}`}><Zap size={11} className="mr-1 inline" />{v} SOL</button>)
          : [25, 50, 100].map((pct) => <button key={pct} disabled={!holding || decimals == null} onClick={() => { if (holding && decimals != null) { const raw = (BigInt(holding.rawAmount) * BigInt(pct)) / 100n; setAmount((Number(raw) / 10 ** decimals).toFixed(Math.min(decimals, 9)).replace(/\.?0+$/, '')); } }} className="quick-btn rounded-lg py-2 font-mono text-xs font-bold disabled:opacity-40" data-testid={`quick-sell-${pct}`}>{pct === 100 ? 'Todo' : `${pct}%`}</button>)}
      </div>
      <div className="mt-3 space-y-1.5 rounded-xl bg-zinc-900/60 p-3 text-[11px]" data-testid="trade-quote">
        {quoting && !quote ? <><Skeleton className="h-3 w-40" /><Skeleton className="h-3 w-28" /></> : quote ? <>
          <div className="flex justify-between"><span className="text-zinc-500">Recibes aprox.</span><span className="font-mono font-semibold text-zinc-100">{outLabel}</span></div>
          <div className="flex justify-between"><span className="text-zinc-500">Mínimo garantizado</span><span className="font-mono text-zinc-300">{minLabel}</span></div>
          <div className="flex justify-between"><span className="text-zinc-500">Impacto de precio</span><span className={`font-mono ${quote.priceImpactPct > 5 ? 'text-red-300' : quote.priceImpactPct > 1 ? 'text-amber-300' : 'text-zinc-300'}`}>{quote.priceImpactPct.toFixed(2)}%</span></div>
          <div className="flex justify-between"><span className="text-zinc-500">Comisión CLEOPAD ({feePct}%)</span><span className="font-mono text-zinc-300">{fmtSol(Number(quote.feeLamports) / 1e9, 6)}</span></div>
          {quote.route.length > 0 && <div className="flex justify-between"><span className="text-zinc-500">Ruta</span><span className="truncate pl-4 text-right text-zinc-400">{quote.route.join(' → ')}</span></div>}
        </> : <p className="text-zinc-600">{quoteError ?? (rawAmount ? 'Cotizando…' : (curve && !curve.migrated ? 'Escribe un monto para cotizar en la curva.' : 'Escribe un monto para cotizar con Jupiter.'))}</p>}
      </div>
      {error && <p className="mt-2 flex items-start gap-1.5 text-xs text-red-200" role="alert"><XCircle size={14} className="mt-0.5 shrink-0" />{error}</p>}
      {lastSig && phase === 'done' && <a href={`https://solscan.io/tx/${lastSig}`} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-lime-300"><CheckCircle2 size={14} /> Swap enviado · ver en Solscan</a>}
      {lastSig && phase === 'done' && <div className="mt-3" data-testid="invite-after-trade"><p className="mb-2 text-center text-[11px] text-zinc-400">¿Te sirvió? Invita a un amigo y gana parte de sus comisiones.</p><InviteButton compact /></div>}
      {authenticated && side === 'buy' && solBalance !== null && (solBalance < 0.02 || insufficient) && <button onClick={openBuySol} className="mt-3 w-full rounded-xl border border-lime-300/40 bg-lime-300/10 py-2.5 text-xs font-bold text-lime-300" data-testid="button-buy-sol-low">Saldo bajo · Comprar SOL (P2P)</button>}
      {authenticated && side === 'buy' && solBalance !== null && (solBalance < 0.02 || insufficient) && <LowBalanceCardButton />}
      <button onClick={() => void execute()} disabled={busy || buyClosed || (authenticated && (!quote || insufficient))} className={`mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${side === 'buy' ? 'bg-lime-300 text-zinc-950' : 'bg-fuchsia-400 text-zinc-950'}`} data-testid="button-execute-trade">
        {busy ? <><LoaderCircle size={15} className="animate-spin" />{phaseLabel[phase]}</> : !authenticated ? 'Conecta tu wallet para operar' : buyClosed ? 'Curva llena · graduando…' : insufficient ? 'Saldo insuficiente' : side === 'buy' ? `Comprar $${token.symbol}` : `Vender $${token.symbol}`}
      </button>
      <p className="mt-2 text-center text-[9px] leading-relaxed text-zinc-600">{curve && !curve.migrated ? 'Curva de bonding de CLEOPAD (Meteora)' : 'Ruta de Jupiter'} · firmas tú con tu wallet de Privy · comisión {feePct}% incluida en la transacción.</p>
    </section>
  );
}

const statusIcon = { ok: <CheckCircle2 size={14} className="text-lime-300" />, warn: <AlertTriangle size={14} className="text-amber-300" />, bad: <XCircle size={14} className="text-red-400" />, unknown: <CircleHelp size={14} className="text-zinc-600" /> };

/** Puntuación anti-rug con el detalle de cada señal. */
export function SafetyCard({ mint }: { mint: string }) {
  const safety = useSafety(mint);
  const [open, setOpen] = useState(false);
  if (safety.isLoading) return <div className="mt-4 rounded-2xl border border-zinc-800 p-4" data-testid="safety-loading"><Skeleton className="h-4 w-32" /><Skeleton className="mt-3 h-2 w-full" /></div>;
  if (!safety.data) return null;
  const s = safety.data;
  const color = s.level === 'bajo' ? 'lime' : s.level === 'medio' ? 'amber' : s.level === 'alto' ? 'red' : 'zinc';
  const tone = { lime: 'text-lime-300 border-lime-300/30 bg-lime-300/5', amber: 'text-amber-300 border-amber-300/30 bg-amber-300/5', red: 'text-red-300 border-red-400/30 bg-red-400/5', zinc: 'text-zinc-400 border-zinc-700 bg-zinc-900' }[color];
  const bar = { lime: 'bg-lime-300', amber: 'bg-amber-300', red: 'bg-red-400', zinc: 'bg-zinc-600' }[color];
  return (
    <section className={`mt-4 rounded-2xl border p-4 ${tone}`} data-testid="safety-card">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-3 text-left">
        {s.level === 'bajo' ? <ShieldCheck size={22} /> : <ShieldAlert size={22} />}
        <div className="flex-1"><p className="text-[10px] font-bold uppercase tracking-wider opacity-80">Seguridad anti-rug</p><p className="text-sm font-bold">Riesgo {s.level}{s.jupiterVerified && <span className="ml-2 rounded bg-cyan-300/15 px-1.5 py-0.5 text-[9px] text-cyan-200">Verificado en Jupiter</span>}</p></div>
        <span className="font-mono text-3xl font-bold" data-testid="safety-score">{s.score ?? '—'}</span>
      </button>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-zinc-800"><div className={`h-full ${bar}`} style={{ width: `${s.score ?? 0}%` }} /></div>
      {open && <ul className="mt-3 space-y-2">{s.checks.map((c) => <li key={c.id} className="flex items-center gap-2 text-[11px] text-zinc-300">{statusIcon[c.status]}<span className="flex-1">{c.label}</span><span className="text-right text-zinc-500">{c.detail}</span></li>)}</ul>}
      <p className="mt-2 text-[9px] text-zinc-500">{open ? s.disclaimer : 'Toca para ver el detalle.'}</p>
    </section>
  );
}

/** Crear y ver alertas de precio de un token. */
export function AlertForm({ token }: { token: MarketToken }) {
  const { authenticated, user } = usePrivy();
  const { notify } = useApp();
  const queryClient = useQueryClient();
  const alerts = useAlerts(authenticated, user?.id ?? null);
  const [direction, setDirection] = useState<'above' | 'below'>('above');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  if (!authenticated) return null;
  const mine = (alerts.data ?? []).filter((a) => a.mint === token.address && a.active);
  const save = async () => {
    const v = Number(target.replace(',', '.'));
    if (!(v > 0)) { notify('Escribe un precio objetivo'); return; }
    setBusy(true);
    try { await createAlert({ mint: token.address, symbol: token.symbol, direction, targetUsd: v }); setTarget(''); notify('Alerta creada'); await queryClient.invalidateQueries({ queryKey: ['alerts'] }); }
    catch (e) { notify(e instanceof Error ? e.message : 'No se pudo crear la alerta'); }
    finally { setBusy(false); }
  };
  return (
    <section className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4" data-testid="alert-form">
      <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-cyan-300"><TokenLogo mint={token.address} symbol={token.symbol} src={token.imageUrl} size={20} /> Alerta de precio · ${token.symbol}</p>
      <div className="mt-2 flex gap-2">
        <select value={direction} onChange={(e) => setDirection(e.target.value as 'above' | 'below')} className="rounded-lg border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200 outline-none" aria-label="Dirección"><option value="above">Sube a</option><option value="below">Baja a</option></select>
        <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^0-9.,]/g, ''))} placeholder={`$ (ahora ${fmtUsd(token.priceUsd)})`} className="min-w-0 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 outline-none focus:border-cyan-300" data-testid="input-alert-target" />
        <button onClick={() => void save()} disabled={busy} className="rounded-lg bg-cyan-300 px-3 text-xs font-bold text-zinc-950 disabled:opacity-50" data-testid="button-create-alert">{busy ? <LoaderCircle size={13} className="animate-spin" /> : 'Crear'}</button>
      </div>
      {mine.length > 0 && <ul className="mt-3 space-y-1.5">{mine.map((a) => <li key={a.id} className="flex items-center justify-between rounded-lg bg-zinc-950 px-3 py-1.5 text-[11px] text-zinc-300"><span>{a.direction === 'above' ? '↑ Sube a' : '↓ Baja a'} <span className="font-mono">{fmtUsd(a.targetUsd)}</span></span><button onClick={async () => { await deleteAlert(a.id).catch(() => undefined); void queryClient.invalidateQueries({ queryKey: ['alerts'] }); }} className="text-zinc-600 hover:text-red-300" aria-label="Borrar alerta"><Trash2 size={13} /></button></li>)}</ul>}
      <p className="mt-2 text-[9px] text-zinc-600">Te avisamos en la campana de notificaciones al abrir la app.</p>
    </section>
  );
}


/** Aviso de saldo bajo: abre la hoja «Depositar» (cripto, tarjeta o billeteras). */
function LowBalanceCardButton() {
  return <DepositButton compact testId="button-deposit-low" />;
}
