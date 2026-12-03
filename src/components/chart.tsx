// Gráfico de velas ligero (SVG, sin librerías). Datos: GeckoTerminal / CoinGecko vía /api/tokens/:mint/chart. Toca/arrastra para ver OHLC.
import { useMemo, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useChart, type Candle, type Frame } from '@/lib/api-v3';

const FRAMES: { id: Frame; label: string }[] = [{ id: '5m', label: '5m' }, { id: '1h', label: '1h' }, { id: '1d', label: '1d' }];
const W = 320, H = 150, VOL = 26, PAD = 4;
const price = (v: number) => v.toLocaleString('en-US', { maximumSignificantDigits: 5 });
const when = (t: number, tf: Frame) => new Date(t * 1000).toLocaleString('es-ES', tf === '1d' ? { day: '2-digit', month: 'short' } : { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

export function PriceChart({ mint, pair }: { mint: string; pair: string | null }) {
  const [tf, setTf] = useState<Frame>('1h');
  const [hover, setHover] = useState<number | null>(null);
  const q = useChart(mint, pair || null, tf);
  const candles: Candle[] = q.data?.candles ?? [];

  const geo = useMemo(() => {
    if (candles.length < 2) return null;
    const hi = Math.max(...candles.map((c) => c.h)), lo = Math.min(...candles.map((c) => c.l));
    const span = hi - lo || hi || 1;
    const vmax = Math.max(...candles.map((c) => c.v)) || 1;
    const step = (W - PAD * 2) / candles.length;
    const y = (p: number) => PAD + (1 - (p - lo) / span) * (H - VOL - PAD * 2 - 4);
    return { hi, lo, vmax, step, y };
  }, [candles]);

  const shown = hover !== null ? candles[hover] : candles[candles.length - 1];
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!geo) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor(((e.clientX - r.left) / r.width * W - PAD) / geo.step);
    setHover(Math.max(0, Math.min(candles.length - 1, i)));
  };

  return (
    <div className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3" data-testid="chart">
      <div className="mb-2 flex items-center justify-between">
        <div className="min-w-0 font-mono text-[10px] text-zinc-500">
          {shown ? <><span className="text-zinc-300">${price(shown.c)}</span> · A {price(shown.h)} · B {price(shown.l)} · {when(shown.t, tf)}</> : 'Gráfico'}
        </div>
        <div className="flex shrink-0 gap-1">{FRAMES.map((f) => <button key={f.id} onClick={() => { setTf(f.id); setHover(null); }} className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${tf === f.id ? 'bg-lime-300 text-zinc-950' : 'text-zinc-500'}`} data-testid={`chart-tf-${f.id}`}>{f.label}</button>)}</div>
      </div>
      {q.isLoading ? <div className="grid h-[150px] place-items-center text-zinc-600"><LoaderCircle size={18} className="animate-spin" /></div>
        : !geo ? <div className="grid h-[150px] place-items-center text-center text-xs text-zinc-600">Sin datos de velas para este par todavía.</div>
        : (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-[150px] w-full touch-pan-y" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label="Gráfico de velas">
            {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={PAD + f * (H - VOL - PAD * 2 - 4)} y2={PAD + f * (H - VOL - PAD * 2 - 4)} stroke="#27272a" strokeWidth={0.5} />)}
            {candles.map((c, i) => {
              const up = c.c >= c.o; const color = up ? '#bef264' : '#f87171';
              const x = PAD + i * geo.step + geo.step / 2; const bw = Math.max(1.2, geo.step * 0.62);
              const top = geo.y(Math.max(c.o, c.c)), bot = geo.y(Math.min(c.o, c.c));
              return <g key={c.t} opacity={hover === null || hover === i ? 1 : 0.55}>
                <line x1={x} x2={x} y1={geo.y(c.h)} y2={geo.y(c.l)} stroke={color} strokeWidth={0.9} />
                <rect x={x - bw / 2} y={top} width={bw} height={Math.max(1, bot - top)} fill={color} rx={0.4} />
                <rect x={x - bw / 2} y={H - (c.v / geo.vmax) * VOL} width={bw} height={(c.v / geo.vmax) * VOL} fill={color} opacity={0.22} />
              </g>;
            })}
            <line x1={0} x2={W} y1={geo.y(candles[candles.length - 1].c)} y2={geo.y(candles[candles.length - 1].c)} stroke="#bef264" strokeWidth={0.6} strokeDasharray="3 3" opacity={0.7} />
            {hover !== null && <line x1={PAD + hover * geo.step + geo.step / 2} x2={PAD + hover * geo.step + geo.step / 2} y1={0} y2={H} stroke="#a1a1aa" strokeWidth={0.5} />}
          </svg>
        )}
      <p className="mt-2 text-right text-[9px] tracking-wide text-zinc-600">Datos por CoinGecko</p>
    </div>
  );
}
