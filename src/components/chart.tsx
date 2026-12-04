// Gráfico ligero (SVG, sin librerías): velas o línea tipo Pump. Datos: GeckoTerminal / CoinGecko
// vía /api/tokens/:mint/chart, con respaldo en el cliente y en trades propios. Toca/arrastra para ver el precio.
import { useEffect, useMemo, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useChart, type Candle, type Frame } from '@/lib/api-v3';
import { applyLiveCandle, type LiveQuote } from '@/lib/live-price';

const FRAMES: { id: Frame; label: string }[] = [
  { id: '1m', label: '1m' }, { id: '5m', label: '5m' }, { id: '15m', label: '15m' },
  { id: '1h', label: '1h' }, { id: '4h', label: '4h' }, { id: '1d', label: '1d' },
];
const FRAME_IDS = new Set<string>(FRAMES.map((f) => f.id));
const KEY = 'cleopad:chart';
type Mode = 'velas' | 'linea';

function readPref(): { mode: Mode; tf: Frame } {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { mode?: string; tf?: string };
    return { mode: raw.mode === 'linea' ? 'linea' : 'velas', tf: FRAME_IDS.has(raw.tf ?? '') ? raw.tf as Frame : '1h' };
  } catch { return { mode: 'velas', tf: '1h' }; }
}

const W = 320, H = 164, VOL = 24, TIME = 14, PAD = 4, RIGHT = 50;
const price = (v: number) => v.toLocaleString('en-US', { maximumSignificantDigits: 5 });
const when = (t: number, tf: Frame) => new Date(t * 1000).toLocaleString('es-ES',
  tf === '1d' ? { day: '2-digit', month: 'short' }
    : tf === '4h' || tf === '1h' ? { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });
const tickLabel = (t: number, tf: Frame) => new Date(t * 1000).toLocaleString('es-ES',
  tf === '1d' ? { day: '2-digit', month: 'short' } : { hour: '2-digit', minute: '2-digit' });

function smoothLine(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i === 0 ? 0 : i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    d += ` C ${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6}, ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6}, ${p2.x} ${p2.y}`;
  }
  return d;
}

export function PriceChart({ mint, pair, live }: { mint: string; pair: string | null; live?: LiveQuote }) {
  const [pref] = useState(readPref);
  const [tf, setTf] = useState<Frame>(pref.tf);
  const [mode, setMode] = useState<Mode>(pref.mode);
  const [hover, setHover] = useState<number | null>(null);
  const q = useChart(mint, pair || null, tf);
  const candles: Candle[] = applyLiveCandle(q.data?.candles ?? [], live?.priceUsd ?? null, live?.at ?? 0, tf);
  const line = mode === 'linea';
  const right = line ? RIGHT : PAD;

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify({ mode, tf })); } catch { /* modo privado */ } }, [mode, tf]);

  const geo = useMemo(() => {
    if (candles.length < 2) return null;
    const hi = line ? Math.max(...candles.map((c) => c.c)) : Math.max(...candles.map((c) => c.h));
    const lo = line ? Math.min(...candles.map((c) => c.c)) : Math.min(...candles.map((c) => c.l));
    const pad = (hi - lo) * 0.06 || hi * 0.02 || 1;
    const top = hi + pad, bot = Math.max(0, lo - pad);
    const span = top - bot || top || 1;
    const vmax = Math.max(...candles.map((c) => c.v)) || 1;
    const plotW = W - PAD - right;
    const plotH = H - (line ? TIME : VOL + TIME) - PAD;
    const step = plotW / Math.max(1, candles.length - (line ? 1 : 0));
    const y = (p: number) => PAD + (1 - (p - bot) / span) * plotH;
    const x = (i: number) => PAD + (line ? i * step : i * step + step / 2);
    return { hi, lo, vmax, step, y, x, plotH, plotW };
  }, [candles, line, right]);

  const shown = hover !== null ? candles[hover] : candles[candles.length - 1];
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!geo) return;
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = line
      ? Math.round((px - PAD) / geo.step)
      : Math.floor((px - PAD) / geo.step);
    setHover(Math.max(0, Math.min(candles.length - 1, i)));
  };

  const ticks = useMemo(() => {
    if (!geo || candles.length < 2) return [] as { x: number; label: string }[];
    const n = Math.min(4, candles.length);
    return Array.from({ length: n }, (_, k) => {
      const i = k === n - 1 ? candles.length - 1 : Math.round((k / (n - 1)) * (candles.length - 1));
      return { x: geo.x(i), label: tickLabel(candles[i].t, tf) };
    });
  }, [candles, geo, tf]);

  return (
    <div className="mt-4 rounded-2xl border border-zinc-800 bg-[#0b0d0c] p-3" data-testid="chart">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 font-mono text-[10px] text-zinc-500">
          {shown ? <><span className="text-zinc-200">${price(shown.c)}</span>{!line && <> · A {price(shown.h)} · B {price(shown.l)}</>} · {when(shown.t, tf)}</> : 'Gráfico'}
          {live?.live && <span className="inline-flex items-center gap-1 rounded-full border border-lime-300/30 bg-lime-300/10 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-lime-300" data-testid="chart-live"><span className="size-1.5 animate-pulse rounded-full bg-lime-300" />EN VIVO</span>}
        </div>
        <div className="flex shrink-0 rounded-full border border-zinc-800 p-0.5" role="tablist" aria-label="Tipo de gráfico">
          {([['velas', 'Velas'], ['linea', 'Línea']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={mode === id} onClick={() => { setMode(id); setHover(null); }} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${mode === id ? 'bg-lime-300 text-zinc-950' : 'text-zinc-500'}`} data-testid={`chart-mode-${id}`}>{label}</button>
          ))}
        </div>
      </div>
      <div className="mb-2 flex gap-1 overflow-x-auto">{FRAMES.map((f) => <button key={f.id} onClick={() => { setTf(f.id); setHover(null); }} className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${tf === f.id ? 'bg-lime-300 text-zinc-950' : 'text-zinc-500'}`} data-testid={`chart-tf-${f.id}`}>{f.label}</button>)}</div>
      {q.isLoading ? <div className="grid h-[164px] place-items-center text-zinc-600"><LoaderCircle size={18} className="animate-spin" /></div>
        : !geo ? <div className="grid h-[164px] place-items-center text-center text-xs text-zinc-600">Sin datos de gráfico para este par todavía.</div>
        : (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-[164px] w-full touch-pan-y" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={line ? 'Gráfico de línea' : 'Gráfico de velas'}>
            {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={PAD + f * geo.plotH} y2={PAD + f * geo.plotH} stroke="#1f1f22" strokeWidth={0.5} />)}
            {line ? (() => {
              const pts = candles.map((c, i) => ({ x: geo.x(i), y: geo.y(c.c) }));
              const lineD = smoothLine(pts);
              const last = pts[pts.length - 1];
              const baseY = PAD + geo.plotH;
              const areaD = `${lineD} L ${last.x} ${baseY} L ${pts[0].x} ${baseY} Z`;
              const lastP = candles[candles.length - 1].c;
              const py = geo.y(lastP);
              const label = `$${price(lastP)}`;
              const tw = Math.max(30, label.length * 4.4 + 6);
              const tx = W - tw - 1;
              return <>
                <defs>
                  <linearGradient id="cleopad-line-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#86efac" stopOpacity="0.38" />
                    <stop offset="100%" stopColor="#86efac" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path d={areaD} fill="url(#cleopad-line-fill)" />
                <path d={lineD} fill="none" stroke="#86efac" strokeWidth={1.7} strokeLinejoin="round" strokeLinecap="round" />
                <line x1={0} x2={tx - 2} y1={py} y2={py} stroke="#86efac" strokeWidth={0.7} strokeDasharray="3 3" opacity={0.85} />
                <rect x={tx} y={py - 7} width={tw} height={14} rx={7} fill="#86efac" />
                <text x={tx + tw / 2} y={py + 3.2} textAnchor="middle" fill="#052e16" fontSize={7} fontFamily="ui-monospace, monospace" fontWeight={700}>{label}</text>
                {hover !== null && <>
                  <line x1={geo.x(hover)} x2={geo.x(hover)} y1={0} y2={baseY} stroke="#a1a1aa" strokeWidth={0.5} />
                  <circle cx={geo.x(hover)} cy={geo.y(candles[hover].c)} r={2.4} fill="#86efac" stroke="#052e16" strokeWidth={0.8} />
                </>}
              </>;
            })() : <>
              {candles.map((c, i) => {
                const up = c.c >= c.o; const color = up ? '#bef264' : '#f87171';
                const x = geo.x(i); const bw = Math.max(1.2, geo.step * 0.62);
                const top = geo.y(Math.max(c.o, c.c)), bot = geo.y(Math.min(c.o, c.c));
                return <g key={c.t} opacity={hover === null || hover === i ? 1 : 0.55}>
                  <line x1={x} x2={x} y1={geo.y(c.h)} y2={geo.y(c.l)} stroke={color} strokeWidth={0.9} />
                  <rect x={x - bw / 2} y={top} width={bw} height={Math.max(1, bot - top)} fill={color} rx={0.4} />
                  <rect x={x - bw / 2} y={H - TIME - (c.v / geo.vmax) * VOL} width={bw} height={(c.v / geo.vmax) * VOL} fill={color} opacity={0.22} />
                </g>;
              })}
              <line x1={0} x2={W} y1={geo.y(candles[candles.length - 1].c)} y2={geo.y(candles[candles.length - 1].c)} stroke="#bef264" strokeWidth={0.6} strokeDasharray="3 3" opacity={0.7} />
              {hover !== null && <line x1={geo.x(hover)} x2={geo.x(hover)} y1={0} y2={H - TIME} stroke="#a1a1aa" strokeWidth={0.5} />}
            </>}
            {ticks.map((t) => <text key={t.label + t.x} x={Math.min(W - 18, Math.max(14, t.x))} y={H - 3} textAnchor="middle" fill="#52525b" fontSize={7} fontFamily="ui-monospace, monospace">{t.label}</text>)}
          </svg>
        )}
      <p className="mt-2 text-right text-[9px] tracking-wide text-zinc-600">{live?.live ? (live.source === 'ws' || live.source === 'chain' ? 'En vivo · cada operación' : 'En vivo · mercado') : 'Datos por CoinGecko'}</p>
    </div>
  );
}
