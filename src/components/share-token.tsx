// Compartir un token: imagen generada en el navegador (canvas) con precio, cambio y mini gráfico.
import { useEffect, useRef, useState } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { Download, Share2, X } from 'lucide-react';
import type { MarketToken } from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { useChart, type Candle } from '@/lib/api-v3';
import { useReferrals } from '@/lib/api-v2';
import { useTokenBadges } from '@/lib/api-trust';
import { feedback } from '@/lib/feedback';

const SITE = 'cleopad.pages.dev';
const GREEN = '#bef264';
const RED = '#f87171';
const fmtPrice = (v: number) => v >= 1 ? `$${v.toLocaleString('en-US', { maximumFractionDigits: 4 })}` : `$${v.toLocaleString('en-US', { maximumSignificantDigits: 4 })}`;

function drawCard(c: HTMLCanvasElement, o: { token: MarketToken; candles: Candle[]; logo: HTMLImageElement | null; cleoLogo: HTMLImageElement | null; code: string | null; facts: string[] }) {
  const g = c.getContext('2d'); if (!g) return;
  const W = 1200, H = 675; c.width = W; c.height = H;
  const { token } = o;
  const up = token.change24h >= 0; const accent = up ? GREEN : RED;
  g.fillStyle = '#07070a'; g.fillRect(0, 0, W, H);
  const a = g.createRadialGradient(W * 0.9, 0, 10, W * 0.9, 0, 720); a.addColorStop(0, up ? 'rgba(190,242,100,.28)' : 'rgba(248,113,113,.25)'); a.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = a; g.fillRect(0, 0, W, H);
  const b = g.createRadialGradient(0, H, 10, 0, H, 620); b.addColorStop(0, 'rgba(34,211,238,.18)'); b.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = b; g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,.04)'; g.lineWidth = 1; for (let x = 0; x < W; x += 48) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); } for (let y = 0; y < H; y += 48) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  // Marca
  if (o.cleoLogo) g.drawImage(o.cleoLogo, 56, 44, 52, 52);
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#fafafa'; g.font = '900 38px Inter, sans-serif'; g.fillText('CLEO', 122, 83); const cw = g.measureText('CLEO').width; g.fillStyle = GREEN; g.fillText('PAD', 122 + cw, 83);
  // Token
  const cx = 56, cy = 150, r = 44;
  if (o.logo) { g.save(); g.beginPath(); g.arc(cx + r, cy + r, r, 0, Math.PI * 2); g.clip(); g.drawImage(o.logo, cx, cy, r * 2, r * 2); g.restore(); }
  else { g.fillStyle = '#27272a'; g.beginPath(); g.arc(cx + r, cy + r, r, 0, Math.PI * 2); g.fill(); g.fillStyle = GREEN; g.font = '900 38px Inter, sans-serif'; g.textAlign = 'center'; g.fillText(token.symbol.replace(/[^a-z0-9]/gi, '').slice(0, 2).toUpperCase() || '?', cx + r, cy + r + 13); g.textAlign = 'left'; }
  g.fillStyle = '#fafafa'; g.font = '900 64px Inter, sans-serif'; g.fillText(`$${token.symbol.toUpperCase().slice(0, 12)}`, 164, 190);
  g.fillStyle = '#a1a1aa'; g.font = '500 28px Inter, sans-serif'; g.fillText(token.name.slice(0, 34), 166, 232);
  // Precio y cambio
  g.fillStyle = '#fafafa'; g.font = '900 92px Inter, sans-serif'; g.fillText(fmtPrice(token.priceUsd), 56, 400);
  g.shadowColor = accent; g.shadowBlur = 28; g.fillStyle = accent; g.font = '900 56px Inter, sans-serif';
  g.fillText(`${up ? '▲' : '▼'} ${up ? '+' : ''}${token.change24h.toFixed(2)}% (24h)`, 56, 480); g.shadowBlur = 0;
  // Mini gráfico
  const bx = 640, by = 150, bw = 500, bh = 330;
  g.fillStyle = 'rgba(255,255,255,.035)'; g.beginPath(); g.roundRect(bx - 20, by - 20, bw + 40, bh + 40, 24); g.fill();
  const cs = o.candles.slice(-48);
  if (cs.length >= 2) {
    const hi = Math.max(...cs.map((k) => k.h)), lo = Math.min(...cs.map((k) => k.l)); const span = hi - lo || hi || 1;
    const step = bw / cs.length; const y = (v: number) => by + bh - ((v - lo) / span) * bh;
    cs.forEach((k, i) => {
      const x = bx + i * step + step / 2; const u = k.c >= k.o; g.strokeStyle = g.fillStyle = u ? GREEN : RED; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, y(k.h)); g.lineTo(x, y(k.l)); g.stroke();
      const top = y(Math.max(k.o, k.c)), hgt = Math.max(2, Math.abs(y(k.o) - y(k.c))); g.fillRect(x - step * 0.3, top, step * 0.6, hgt);
    });
    g.fillStyle = '#52525b'; g.font = '500 20px Inter, sans-serif'; g.fillText(`Velas de 1 hora · últimas ${cs.length}`, bx, by + bh + 14 + 20);
  } else { g.fillStyle = '#52525b'; g.font = '600 26px Inter, sans-serif'; g.textAlign = 'center'; g.fillText('Gráfico no disponible', bx + bw / 2, by + bh / 2); g.textAlign = 'left'; }
  // Hechos verificados (solo si se confirmaron on-chain)
  if (o.facts.length) { g.fillStyle = GREEN; g.font = '700 24px Inter, sans-serif'; g.fillText(o.facts.map((f) => `✓ ${f}`).join('   '), 56, 560); }
  // Pie
  g.fillStyle = '#e4e4e7'; g.font = '800 30px Inter, sans-serif'; g.fillText(SITE, 56, 625);
  g.fillStyle = '#71717a'; g.font = '500 22px Inter, sans-serif';
  const foot = o.code ? `Código de invitación: ${o.code}` : 'Terminal y launchpad de memecoins de Solana en español';
  g.fillText(foot, W - 56 - g.measureText(foot).width, 625);
}

const loadImg = (src: string, cors = false) => new Promise<HTMLImageElement | null>((res) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => res(i.naturalWidth > 0 ? i : null); i.onerror = () => res(null); i.src = src; });

export function ShareTokenDialog({ token, onClose }: { token: MarketToken; onClose: () => void }) {
  const { authenticated, user } = usePrivy();
  const { notify } = useApp();
  const refs = useReferrals(authenticated, user?.id ?? null);
  const chart = useChart(token.address, token.pairAddress || null, '1h');
  const badges = useTokenBadges(token.address);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const code = refs.data?.code ?? null;
  const link = `${window.location.origin}/?mint=${token.address}${code ? `&ref=${code}` : ''}`;
  const pct = `${token.change24h >= 0 ? '+' : ''}${token.change24h.toFixed(1)}%`;
  const text = `$${token.symbol.toUpperCase()} ${pct} en 24h 📈 Míralo en CLEOPAD, la terminal y launchpad de memecoins de Solana en español 🇻🇪`;
  const candles = chart.data?.candles;
  const facts = [badges.data?.mintBurned ? 'Mint quemado' : '', badges.data?.freezeDisabled ? 'Freeze desactivado' : '', badges.data?.lp.state === 'locked' ? 'LP bloqueada' : ''].filter(Boolean);

  useEffect(() => {
    const c = canvasRef.current; if (!c || chart.isLoading) return;
    let dead = false;
    void (async () => {
      try { await Promise.all([document.fonts.load('900 40px Inter'), document.fonts.load('500 20px Inter')]); } catch { /* sin fuente: usa la del sistema */ }
      const [logo, cleoLogo] = await Promise.all([token.imageUrl ? loadImg(token.imageUrl, true) : Promise.resolve(null), loadImg('/logo.svg')]);
      if (dead) return;
      drawCard(c, { token, candles: candles ?? [], logo, cleoLogo, code, facts });
      try { setUrl(c.toDataURL('image/png')); } catch { drawCard(c, { token, candles: candles ?? [], logo: null, cleoLogo, code, facts }); setUrl(c.toDataURL('image/png')); }
    })();
    return () => { dead = true; };
  }, [token.address, token.priceUsd, token.change24h, candles, chart.isLoading, code, facts.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const blob = () => new Promise<Blob | null>((r) => canvasRef.current ? canvasRef.current.toBlob(r, 'image/png') : r(null));
  const download = (b: Blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `cleopad-${token.symbol.toLowerCase()}.png`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const openX = () => window.open(`https://x.com/intent/post?text=${encodeURIComponent(`${text} ${link}`)}`, '_blank', 'noopener');
  const share = async () => {
    const b = await blob(); if (!b) return;
    const file = new File([b], `cleopad-${token.symbol.toLowerCase()}.png`, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text: `${text} ${link}` }); feedback.success(); return; }
    } catch (e) { if ((e as Error).name === 'AbortError') return; }
    download(b); openX(); notify('Imagen descargada: adjúntala a tu publicación en X');
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Compartir token" data-testid="share-token-dialog">
      <div className="w-full max-w-[460px] rounded-3xl border border-zinc-700 bg-zinc-950 p-4">
        <div className="mb-3 flex items-center justify-between"><p className="text-sm font-bold text-zinc-100">Compartir ${token.symbol}</p><button onClick={onClose} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800" aria-label="Cerrar"><X size={16} /></button></div>
        <canvas ref={canvasRef} className="hidden" />
        {url ? <img src={url} alt={`Tarjeta de ${token.symbol}`} className="w-full rounded-2xl border border-zinc-800" data-testid="share-token-image" /> : <div className="aspect-[16/9] w-full animate-pulse rounded-2xl bg-zinc-900" />}
        <p className="mt-2 break-all text-[10px] text-zinc-600">{code ? 'Incluye tu enlace de referido: ' : 'Inicia sesión para incluir tu enlace de referido. '}{code && <span className="font-mono text-zinc-500">{link}</span>}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button onClick={() => void share()} disabled={!url} className="col-span-2 flex items-center justify-center gap-1.5 rounded-xl bg-lime-300 py-3 text-sm font-black text-zinc-950 disabled:opacity-50" data-testid="button-share-token-go"><Share2 size={15} /> Compartir</button>
          <button onClick={() => { void blob().then((b) => { if (b) download(b); }); }} disabled={!url} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-3 text-xs font-bold text-zinc-200 disabled:opacity-50"><Download size={14} /> Descargar</button>
          <button onClick={openX} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-3 text-xs font-bold text-zinc-200" data-testid="button-share-token-x">Publicar en X</button>
        </div>
      </div>
    </div>
  );
}
