// Logo redondo de token (con insignia azul de verificado abajo a la derecha) y fila de moneda estilo "top coins".
// Cadena de logos: imagen que ya trae el dato → /api/logo/:mint (el servidor prueba DexScreener, Jupiter, GeckoTerminal y la lista de Solana,
// con caché persistente) → círculo de color con iniciales. Los fallos se recuerdan en el dispositivo (6 h) para no repetir peticiones.
import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import type { MarketToken } from '@/lib/api';
import { fmtPct, fmtUsd } from '@/lib/api-v2';

const FAIL_KEY = 'cleopad:logofail:v1';
const FAIL_TTL = 6 * 3600_000;
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
let failMem: Record<string, number> | null = null;
const fails = () => {
  if (failMem) return failMem;
  try { failMem = JSON.parse(localStorage.getItem(FAIL_KEY) ?? '{}') as Record<string, number>; } catch { failMem = {}; }
  const now = Date.now();
  for (const k of Object.keys(failMem)) if (now - failMem[k] > FAIL_TTL) delete failMem[k];
  return failMem;
};
const markFail = (key: string) => {
  const f = fails(); f[key] = Date.now();
  const keys = Object.keys(f); if (keys.length > 300) for (const k of keys.slice(0, keys.length - 300)) delete f[k];
  try { localStorage.setItem(FAIL_KEY, JSON.stringify(f)); } catch { /* modo privado */ }
};

const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
export const initialsOf = (symbol: string) => (symbol.replace(/[^a-z0-9]/gi, '').slice(0, 2) || '?').toUpperCase();

/** Círculo de color generado a partir del mint/símbolo (el mismo token siempre tiene el mismo color). */
function InitialsCircle({ seed, symbol, size }: { seed: string; symbol: string; size: number }) {
  const h = hash(seed || symbol);
  const a = h % 360, b = (a + 48) % 360;
  return (
    <span className="grid size-full select-none place-items-center rounded-full font-black text-white"
      style={{ background: `linear-gradient(135deg, hsl(${a} 70% 45%), hsl(${b} 75% 32%))`, fontSize: Math.max(10, size * 0.36), textShadow: '0 1px 2px rgba(0,0,0,.45)' }} aria-hidden="true">
      {initialsOf(symbol)}
    </span>
  );
}

export function VerifiedDot({ size }: { size: number }) {
  const d = Math.max(12, Math.round(size * 0.38));
  return (
    <span className="absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full bg-sky-500 text-white ring-2 ring-[#0d0d0f]" style={{ width: d, height: d }} title="Verificado por CLEOPAD" role="img" aria-label="Verificado" data-testid="logo-verified">
      <Check size={Math.round(d * 0.66)} strokeWidth={4} />
    </span>
  );
}

/** Mini-logo de CLEOPAD abajo a la izquierda: «Lanzado en CLEOPAD». */
export function LaunchedDot({ size }: { size: number }) {
  const d = Math.max(14, Math.round(size * 0.4));
  return <img src="/logo.svg" alt="Lanzado en CLEOPAD" title="Lanzado en CLEOPAD" width={d} height={d} className="absolute -bottom-0.5 -left-0.5 rounded-[5px] ring-2 ring-[#0d0d0f]" style={{ width: d, height: d }} data-testid="logo-launched" />;
}

export function TokenLogo({ mint, symbol, src, size = 40, verified, launched, className = '' }: { mint?: string | null; symbol: string; src?: string | null; size?: number; verified?: boolean; launched?: boolean; className?: string }) {
  const { verifiedTokens, launchedTokens } = useApp();
  const isLaunched = size >= 28 && (launched ?? (mint ? launchedTokens.has(mint) : false));
  const isVerified = verified ?? (mint ? verifiedTokens.has(mint) : false);
  const stages = useMemo(() => {
    const list: string[] = [];
    // Monedas lanzadas en CLEOPAD: solo /api/logo (la imagen del creador, editable, o ninguna si un moderador la ocultó); nunca una copia vieja.
    const own = Boolean(mint && (launched ?? launchedTokens.has(mint)));
    if (!own && src && /^(https:|data:image\/)/.test(src) && !fails()[`s:${src}`]) list.push(src);
    if (mint && MINT_RE.test(mint) && !fails()[`m:${mint}`]) list.push(`/api/logo/${mint}`);
    return list;
  }, [src, mint, launched, launchedTokens]);
  const [i, setI] = useState(0);
  useEffect(() => { setI(0); }, [stages.join('|')]);
  const current = stages[i];
  const onError = () => {
    if (!current) return;
    markFail(current.startsWith('/api/logo/') ? `m:${mint}` : `s:${current}`);
    setI((n) => n + 1);
  };
  return (
    <span className={`relative inline-block shrink-0 ${className}`} style={{ width: size, height: size }} data-testid={mint ? `logo-${mint}` : undefined}>
      <span className="block size-full overflow-hidden rounded-full bg-zinc-800 ring-1 ring-white/10">
        {current
          ? <img key={current} src={current} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={onError} className="size-full object-cover" data-logo-stage={i} />
          : <InitialsCircle seed={mint ?? symbol} symbol={symbol} size={size} />}
      </span>
      {isVerified && <VerifiedDot size={size} />}
      {isLaunched && <LaunchedDot size={size} />}
    </span>
  );
}

export const compactUsd = (v: number | null | undefined) => (v == null || !Number.isFinite(v) || v <= 0 ? '—' : `$${new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: v >= 1e6 ? 2 : 1 }).format(v)}`);

/** Fila estilo lista de monedas: logo redondo a la izquierda, símbolo + market cap debajo, precio y % de cambio (en color) a la derecha. */
export function CoinRow({ token, onOpen, rank, trailing }: { token: MarketToken; onOpen: (t: MarketToken) => void; rank?: number; trailing?: React.ReactNode }) {
  const up = token.change24h >= 0;
  return (
    <button onClick={() => onOpen(token)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition active:bg-zinc-800/60 hover:bg-zinc-900/70" data-testid={`coin-row-${token.address}`}>
      {rank !== undefined && <span className="w-4 text-center font-mono text-[10px] text-zinc-600">{rank}</span>}
      <TokenLogo mint={token.address} symbol={token.symbol} src={token.imageUrl} size={42} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-mono text-[15px] font-bold text-zinc-100">{token.symbol.toUpperCase()}</p>
        <p className="truncate text-[11px] text-zinc-500">{token.marketCap ? `MC ${compactUsd(token.marketCap)}` : token.name}</p>
      </div>
      {trailing}
      <div className="text-right">
        <p className="font-mono text-[14px] font-semibold text-zinc-100">{fmtUsd(token.priceUsd)}</p>
        <p className={`font-mono text-[11px] font-bold ${up ? 'text-lime-300' : 'text-red-400'}`}>{fmtPct(token.change24h)}</p>
      </div>
    </button>
  );
}
