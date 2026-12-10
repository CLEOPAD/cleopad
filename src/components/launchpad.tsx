// Lanzar monedas de verdad en CLEOPAD (Meteora Dynamic Bonding Curve): crear, descubrir, seguir la curva y cobrar como creador.
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Camera, Check, Coins, Crown, EyeOff, Flame, GraduationCap, ImagePlus, Link2, LoaderCircle, Lock, Pencil, Rocket, Share2, ShieldCheck, Sparkles, Wallet } from 'lucide-react';
import type { LaunchInfo, MarketToken } from '@/lib/api';
import { buildCreatorClaim, confirmLaunch, fmtMc, hideLaunchImage, prepareLaunch, updateLaunch, useLaunchConfig, useLaunchFeed, useLaunchToken, useMyLaunches, type LaunchToken, type MyLaunch } from '@/lib/api-dbc';
import { useApp } from '@/lib/app-context';
import { useTxSigner, whenConfirmed } from '@/lib/sign';
import { feedback } from '@/lib/feedback';
import { TokenLogo } from '@/components/coin';
import { copyText } from '@/lib/push';
import { readImage } from '@/lib/image';
import { LegalLinks } from '@/components/legal';
import { ReferralCard } from '@/components/social';
import { Avatar } from '@/components/brand';
import { FounderBadge } from '@/components/verified';

const sol = (v: number, d = 3) => `${v.toLocaleString('es-ES', { maximumFractionDigits: d })} SOL`;
const short = (v: string, a = 5, b = 4) => (v.length > a + b + 2 ? `${v.slice(0, a)}…${v.slice(-b)}` : v);

/** Mini-logo «Lanzado en CLEOPAD» (se detecta por la config / el pool on-chain, no por una lista editable). */
export function LaunchedBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-lime-300/30 bg-lime-300/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-lime-200" title="Lanzado en CLEOPAD" data-testid="badge-launched">
      <img src="/logo.svg" alt="" width={11} height={11} className="size-[11px] rounded-[3px]" />{compact ? 'CLEOPAD' : 'Lanzado en CLEOPAD'}
    </span>
  );
}

export function CurveProgress({ info, big = false }: { info: Pick<LaunchInfo, 'progress' | 'migrated' | 'curveComplete' | 'quoteReserveSol' | 'thresholdSol'>; big?: boolean }) {
  const pct = Math.round(Math.min(1, info.progress) * 100);
  const graduated = info.migrated;
  return (
    <div data-testid="curve-progress" data-progress={pct}>
      <div className={`flex items-center justify-between ${big ? 'text-xs' : 'text-[10px]'}`}>
        {graduated
          ? <span className="inline-flex items-center gap-1 rounded-full bg-fuchsia-400/15 px-2 py-0.5 font-bold text-fuchsia-200" data-testid="badge-graduated"><GraduationCap size={big ? 13 : 11} /> Graduado</span>
          : <span className="font-semibold text-zinc-400">{info.curveComplete ? '🔥 Curva llena · graduando…' : `Curva ${pct}%`}</span>}
        {!graduated && <span className="font-mono text-zinc-500">{sol(info.quoteReserveSol, 1)} / {sol(info.thresholdSol, 0)}</span>}
      </div>
      <div className={`mt-1 overflow-hidden rounded-full bg-zinc-800 ${big ? 'h-2.5' : 'h-1.5'}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full transition-all ${graduated ? 'bg-gradient-to-r from-fuchsia-400 to-cyan-300' : 'bg-gradient-to-r from-lime-300 to-cyan-300'}`} style={{ width: `${graduated ? 100 : Math.max(2, pct)}%` }} />
      </div>
    </div>
  );
}

function LaunchRow({ item, solUsd, onOpen }: { item: LaunchToken; solUsd: number; onOpen: (t: MarketToken) => void }) {
  const l = item.launchpad;
  return (
    <button onClick={() => onOpen(item)} className="flex w-full items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 text-left transition hover:border-lime-300/40 active:bg-zinc-800/60" data-testid={`launch-row-${item.address}`}>
      <TokenLogo mint={item.address} symbol={item.symbol} src={item.imageUrl} size={46} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5"><p className="truncate font-mono text-[15px] font-bold text-zinc-100">${item.symbol}</p><LaunchedBadge compact /></div>
        <p className="truncate text-[11px] text-zinc-500">{item.name} · MC {fmtMc(l.marketCapSol, solUsd)}</p>
        <div className="mt-2"><CurveProgress info={l} /></div>
      </div>
    </button>
  );
}

function KingCard({ item, solUsd, onOpen }: { item: LaunchToken; solUsd: number; onOpen: (t: MarketToken) => void }) {
  return (
    <button onClick={() => onOpen(item)} className="relative w-full overflow-hidden rounded-2xl border border-amber-300/40 bg-gradient-to-br from-amber-300/15 via-zinc-900 to-zinc-900 p-4 text-left" data-testid="launch-king">
      <div className="mb-3 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-amber-300"><Crown size={13} /> Rey de la colina</div>
      <div className="flex items-center gap-3">
        <TokenLogo mint={item.address} symbol={item.symbol} src={item.imageUrl} size={58} />
        <div className="min-w-0 flex-1"><p className="truncate font-mono text-lg font-black text-zinc-50">${item.symbol}</p><p className="truncate text-xs text-zinc-400">{item.name}</p><p className="mt-1 font-mono text-xs text-amber-200">MC {fmtMc(item.launchpad.marketCapSol, solUsd)}</p></div>
      </div>
      <div className="mt-3"><CurveProgress info={item.launchpad} big /></div>
    </button>
  );
}

type FeedTab = 'new' | 'graduating' | 'graduated';

/** Feed «Lanzados en CLEOPAD»: nuevos / a punto de graduarse / graduados, con el rey de la colina arriba. */
export function LaunchFeedView({ onCreate }: { onCreate: () => void }) {
  const { openToken } = useApp();
  const cfg = useLaunchConfig();
  const feed = useLaunchFeed(cfg.data?.enabled !== false);
  const [tab, setTab] = useState<FeedTab>('new');
  const f = feed.data;
  const list = f ? f[tab] : [];
  const tabs: { id: FeedTab; label: string; icon: typeof Flame; n: number }[] = [
    { id: 'new', label: 'Nuevos', icon: Sparkles, n: f?.new.length ?? 0 },
    { id: 'graduating', label: 'A punto de graduar', icon: Flame, n: f?.graduating.length ?? 0 },
    { id: 'graduated', label: 'Graduados', icon: GraduationCap, n: f?.graduated.length ?? 0 },
  ];
  if (cfg.data && !cfg.data.enabled) return <p className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 text-sm leading-relaxed text-zinc-400" data-testid="launch-disabled">Estamos activando los lanzamientos… la curva de CLEOPAD se configura sola en unos minutos. Vuelve en un rato: aquí aparecerán las monedas lanzadas en CLEOPAD.</p>;
  return (
    <div className="space-y-4" data-testid="launch-feed">
      {f?.king && <KingCard item={f.king} solUsd={f.solUsd} onOpen={openToken} />}
      <div className="scrollbar-hide -mx-4 flex gap-1.5 overflow-x-auto px-4" role="tablist">
        {tabs.map(({ id, label, icon: Icon, n }) => <button key={id} role="tab" aria-selected={tab === id} onClick={() => { feedback.tap(); setTab(id); }} className={`flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition ${tab === id ? 'border-lime-300 bg-lime-300 text-zinc-950' : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'}`} data-testid={`feed-tab-${id}`}><Icon size={13} />{label}<span className="font-mono opacity-70">{n}</span></button>)}
      </div>
      {feed.isLoading ? <div className="space-y-2">{[0, 1, 2].map((i) => <div key={i} className="skeleton h-[88px] rounded-2xl" />)}</div>
        : list.length ? <div className="space-y-2">{list.map((it) => <LaunchRow key={it.address} item={it} solUsd={f?.solUsd ?? 0} onOpen={openToken} />)}</div>
        : <div className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center"><p className="text-sm text-zinc-400">{tab === 'graduated' ? 'Todavía no se ha graduado ninguna moneda.' : 'Aún no hay monedas aquí.'}</p>{tab === 'new' && <button onClick={onCreate} className="mt-3 rounded-xl bg-lime-300 px-4 py-2.5 text-xs font-bold text-zinc-950">Lanza la primera</button>}</div>}
    </div>
  );
}

// ───────── Crear ─────────
/** Selector de imagen para móvil: galería o cámara (accept="image/*"), vista previa cuadrada y compresión en el teléfono (≤ 512 px, WebP/PNG). */
export function ImagePicker({ value, onChange, onError, size = 96, testid = 'launch-image' }: { value: string | null; onChange: (dataUrl: string) => void; onError: (m: string) => void; size?: number; testid?: string }) {
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0]; e.currentTarget.value = '';
    if (!file) return;
    setBusy(true);
    try { onChange(await readImage(file)); } catch (err) { onError(err instanceof Error ? err.message : 'No se pudo leer la imagen.'); } finally { setBusy(false); }
  };
  return (
    <div className="shrink-0" style={{ width: size }}>
      <button type="button" onClick={() => galleryRef.current?.click()} style={{ width: size, height: size }} className="grid place-items-center overflow-hidden rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/70 text-zinc-500 hover:border-lime-300" aria-label="Elegir imagen de la galería" data-testid={testid}>
        {busy ? <LoaderCircle size={20} className="animate-spin" /> : value ? <img src={value} alt="Vista previa" className="size-full object-cover" /> : <span className="flex flex-col items-center gap-1 text-[10px]"><ImagePlus size={20} />Imagen</span>}
      </button>
      <div className="mt-1.5 flex flex-col gap-1">
        <button type="button" onClick={() => galleryRef.current?.click()} className="min-w-0 flex-1 whitespace-nowrap rounded-lg border border-zinc-800 px-0.5 py-1.5 text-[10px] font-bold text-zinc-400" data-testid={`${testid}-gallery`}>Galería</button>
        <button type="button" onClick={() => cameraRef.current?.click()} className="flex min-w-0 flex-1 items-center justify-center gap-0.5 whitespace-nowrap rounded-lg border border-zinc-800 px-0.5 py-1.5 text-[10px] font-bold text-zinc-400" data-testid={`${testid}-camera`}><Camera size={10} />Foto</button>
      </div>
      <input ref={galleryRef} type="file" accept="image/*" onChange={(e) => void onFile(e)} className="hidden" data-testid={`input-${testid}`} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={(e) => void onFile(e)} className="hidden" data-testid={`input-${testid}-camera`} />
    </div>
  );
}

type Phase = 'idle' | 'preparing' | 'signing' | 'confirming';
const PHASE_LABEL: Record<Phase, string> = { idle: '', preparing: 'Subiendo imagen y armando la curva…', signing: 'Firma en tu wallet…', confirming: 'Confirmando en Solana…' };

function CreateLaunch({ onDone }: { onDone: (t: LaunchToken) => void }) {
  const { authenticated, login } = usePrivy();
  const { notify, wallet: myWallet, openToken } = useApp();
  const queryClient = useQueryClient();
  const cfg = useLaunchConfig();
  const signer = useTxSigner();
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [description, setDescription] = useState('');
  const [twitter, setTwitter] = useState('');
  const [telegram, setTelegram] = useState('');
  const [website, setWebsite] = useState('');
  const [devBuy, setDevBuy] = useState('0');
  const [accepted, setAcceptedRaw] = useState(() => { try { return localStorage.getItem('cleopad:ack-launch') === '1'; } catch { return false; } });
  const setAccepted = (v: boolean) => { setAcceptedRaw(v); try { if (v) localStorage.setItem('cleopad:ack-launch', '1'); else localStorage.removeItem('cleopad:ack-launch'); } catch { /* modo privado */ } };
  const [image, setImage] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<LaunchToken | null>(null);
  const c = cfg.data;
  const devBuyNum = Math.max(0, Number(devBuy.replace(',', '.')) || 0);
  const total = useMemo(() => (c ? c.launchFee.totalSol + devBuyNum * (1 + c.swapFeeBps / 10_000) + 0.025 : 0), [c, devBuyNum]);
  const busy = phase !== 'idle';
  const enabled = Boolean(c?.enabled);

  const submit = async () => {
    if (!authenticated) { void login(); return; }
    if (!image) { setError('Sube una imagen para tu moneda.'); return; }
    setError(null);
    try {
      setPhase('preparing');
      const prepared = await prepareLaunch({ name: name.trim(), symbol: symbol.trim(), description: description.trim(), twitter, telegram, website, devBuySol: devBuyNum, image, wallet: signer.walletAddress ?? myWallet });
      setPhase('signing');
      const { signature } = await signer.signAndSend(prepared.transaction, signer.walletAddress ?? myWallet);
      setPhase('confirming');
      const token = await whenConfirmed(() => confirmLaunch({ signature, mint: prepared.mint }));
      feedback.success();
      setDone(token);
      void queryClient.invalidateQueries({ queryKey: ['dbc'] });
      void queryClient.invalidateQueries({ queryKey: ['portfolio'] });
      notify(`$${token.symbol} ya está en vivo`);
    } catch (e) {
      feedback.error();
      setError(e instanceof Error ? e.message : 'No se pudo lanzar la moneda.');
    } finally { setPhase('idle'); }
  };

  if (done) {
    const link = `${c?.site ?? window.location.origin}/?tab=lanzar&mint=${done.address}`;
    const text = encodeURIComponent(`Acabo de lanzar $${done.symbol} en CLEOPAD 🚀 Curva de bonding en Solana, liquidez bloqueada para siempre.\n${link}`);
    return (
      <div className="space-y-4 rounded-2xl border border-lime-300/30 bg-lime-300/10 p-5" role="status" data-testid="launch-success">
        <div className="flex items-center gap-3"><TokenLogo mint={done.address} symbol={done.symbol} src={done.imageUrl} size={56} /><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-lime-300">¡Lanzada!</p><p className="font-mono text-xl font-black text-zinc-50">${done.symbol}</p></div></div>
        <p className="text-sm leading-relaxed text-zinc-300">Tu moneda ya cotiza en la curva. Ganas una parte de las comisiones de trading ({c?.curve.creatorFeePct ?? 30} %) y la puedes cobrar en «Mis monedas».</p>
        <p className="break-all rounded-xl bg-zinc-950/70 px-3 py-2 font-mono text-[10px] text-zinc-400">{done.address}</p>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => openToken(done)} className="rounded-xl bg-lime-300 py-3 text-xs font-bold text-zinc-950" data-testid="button-open-launched">Ver mi moneda</button>
          <a href={`https://x.com/intent/tweet?text=${text}`} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-3 text-xs font-bold text-zinc-100"><Share2 size={13} /> Compartir en X</a>
        </div>
        <ReferralCard />
        <button onClick={() => { setDone(null); setName(''); setSymbol(''); setDescription(''); setImage(null); setDevBuy('0'); onDone(done); }} className="w-full text-center text-xs font-semibold text-zinc-400 underline">Ver el feed de lanzados</button>
      </div>
    );
  }

  const input = 'w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-300';
  return (
    <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4" data-testid="launch-form">
      {c && !c.enabled && <p className="rounded-xl border border-amber-300/25 bg-amber-300/10 p-3 text-xs leading-relaxed text-amber-200" data-testid="launch-disabled">Activando los lanzamientos… se configuran solos en unos minutos. Puedes preparar tu moneda mientras tanto.</p>}
      <div className="flex gap-3">
        <ImagePicker value={image} onChange={(v) => { setImage(v); setError(null); }} onError={setError} />
        <div className="min-w-0 flex-1 space-y-2">
          <input value={name} onChange={(e) => setName(e.target.value.slice(0, 32))} placeholder="Nombre (ej. Gato Loco)" className={input} maxLength={32} required data-testid="input-launch-name" />
          <div className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900 focus-within:border-lime-300"><span className="pl-4 font-mono text-sm text-lime-300">$</span><input value={symbol} onChange={(e) => setSymbol(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 10).toUpperCase())} placeholder="GATO" className="w-full bg-transparent px-2 py-3 font-mono text-sm uppercase text-zinc-100 outline-none placeholder:text-zinc-600" required data-testid="input-launch-symbol" /></div>
        </div>
      </div>
      <textarea value={description} onChange={(e) => setDescription(e.target.value.slice(0, 600))} placeholder="Cuenta la historia de tu moneda…" rows={3} className={`${input} resize-none`} data-testid="input-launch-description" />
      <div className="grid grid-cols-3 gap-2">
        <input value={twitter} onChange={(e) => setTwitter(e.target.value)} placeholder="@usuario (X)" className={`${input} px-3 text-xs`} data-testid="input-launch-twitter" />
        <input value={telegram} onChange={(e) => setTelegram(e.target.value)} placeholder="Telegram" className={`${input} px-3 text-xs`} data-testid="input-launch-telegram" />
        <input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://web" className={`${input} px-3 text-xs`} data-testid="input-launch-website" />
      </div>
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
        <div className="flex items-center justify-between"><p className="text-xs font-semibold text-zinc-300">Compra inicial (opcional)</p><span className="text-[10px] text-zinc-600">máx. {c?.maxDevBuySol ?? 5} SOL</span></div>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {['0', '0.1', '0.5', '1'].map((v) => <button type="button" key={v} onClick={() => setDevBuy(v)} className={`whitespace-nowrap rounded-lg py-2 font-mono text-[11px] font-bold ${devBuy === v ? 'bg-lime-300 text-zinc-950' : 'border border-zinc-800 text-zinc-400'}`}>{v === '0' ? 'Nada' : `${v} SOL`}</button>)}
        </div>
        <label className="mt-2 flex items-center gap-2 text-[10px] text-zinc-500">Otro monto
          <input inputMode="decimal" value={devBuy} onChange={(e) => setDevBuy(e.target.value.replace(/[^0-9.,]/g, '').slice(0, 6))} className="w-20 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-center font-mono text-xs text-zinc-100 outline-none focus:border-lime-300" aria-label="Compra inicial personalizada" data-testid="input-launch-devbuy" /> SOL
        </label>
        <p className="mt-2 text-[10px] leading-relaxed text-zinc-500">Compras tus primeras monedas en la misma transacción, antes que nadie.</p>
      </div>
      {c && (
        <div className="space-y-1.5 rounded-2xl bg-zinc-900/60 p-4 text-[11px]" data-testid="launch-costs">
          {c.launchFee.appSol <= 0
            ? <p className="rounded-lg bg-lime-300/10 px-2.5 py-2 text-[11px] font-semibold leading-relaxed text-lime-200">Sin comisión de CLEOPAD: solo pagas la red (~{sol(c.launchFee.curveSol + 0.025, 3)})</p>
            : <div className="flex justify-between"><span className="text-zinc-500">Comisión de CLEOPAD</span><span className="font-mono text-zinc-200">{sol(c.launchFee.appSol, 4)}</span></div>}
          <div className="flex justify-between"><span className="text-zinc-500">Tarifa de creación de la curva</span><span className="font-mono text-zinc-200">{sol(c.launchFee.curveSol, 4)}</span></div>
          {devBuyNum > 0 && <div className="flex justify-between"><span className="text-zinc-500">Compra inicial + comisión {c.swapFeeBps / 100} %</span><span className="font-mono text-zinc-200">{sol(devBuyNum * (1 + c.swapFeeBps / 10_000), 4)}</span></div>}
          <div className="flex justify-between"><span className="text-zinc-500">Rent de cuentas en Solana (aprox.)</span><span className="font-mono text-zinc-200">~0.025 SOL</span></div>
          <div className="flex justify-between border-t border-zinc-800 pt-1.5 text-xs font-bold"><span className="text-zinc-300">Total aprox.</span><span className="font-mono text-lime-300" data-testid="launch-total">{sol(total, 3)}</span></div>
        </div>
      )}
      <ul className="space-y-1.5 text-[11px] text-zinc-500">
        <li className="flex gap-2"><Lock size={13} className="mt-0.5 shrink-0 text-lime-300" /><span> Suministro de {(c?.curve.supply ?? 1_000_000_000).toLocaleString('es-ES')} y liquidez <strong className="text-zinc-300">bloqueada para siempre</strong> al graduarse.</span></li>
        <li className="flex gap-2"><Coins size={13} className="mt-0.5 shrink-0 text-lime-300" /><span> Te llevas el {c?.curve.creatorFeePct ?? 30} % de las comisiones de trading de tu curva.</span></li>
        <li className="flex gap-2"><GraduationCap size={13} className="mt-0.5 shrink-0 text-lime-300" /><span> Se gradúa a un pool DAMM v2 al reunir {c?.curve.migrationSol ?? 85} SOL.</span></li>
        <li className="flex gap-2"><ShieldCheck size={13} className="mt-0.5 shrink-0 text-lime-300" /><span> Sin mint ni freeze authority. La firmas tú; CLEOPAD nunca custodia tus fondos.</span></li>
      </ul>
      <label className="flex items-start gap-2.5 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-[11px] leading-relaxed text-zinc-400" data-testid="launch-accept-row">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-lime-300" data-testid="launch-accept" />
        <span>Entiendo que lanzar y operar monedas es de alto riesgo, que las transacciones no se pueden deshacer y acepto los términos. Soy responsable de la imagen y el texto que publico.<LegalLinks className="mt-1" /></span>
      </label>
      {error && <p className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs leading-relaxed text-red-200" role="alert" data-testid="launch-error">{error}</p>}
      <button type="submit" disabled={busy || !enabled || !name.trim() || !symbol.trim() || !image || (authenticated && !accepted)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-4 text-sm font-black text-zinc-950 shadow-[0_0_24px_rgba(190,242,100,.3)] transition hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none" data-testid="button-launch">
        {busy ? <><LoaderCircle size={16} className="animate-spin" />{PHASE_LABEL[phase]}</> : !authenticated ? <><Wallet size={16} /> Conecta tu wallet para lanzar</> : <><Rocket size={16} /> Lanzar {symbol ? `$${symbol}` : 'moneda'}</>}
      </button>
    </form>
  );
}

// ───────── Editar mi moneda (imagen, descripción y redes; nombre y símbolo no cambian: están en la cadena) ─────────
function EditLaunch({ item, onClose }: { item: MyLaunch; onClose: () => void }) {
  const { notify } = useApp();
  const queryClient = useQueryClient();
  const l = item.launchpad;
  const [image, setImage] = useState<string | null>(null); // solo si eligió una nueva
  const [description, setDescription] = useState(l.description ?? '');
  const [twitter, setTwitter] = useState(l.twitter ?? '');
  const [telegram, setTelegram] = useState(l.telegram ?? '');
  const [website, setWebsite] = useState(l.website ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = 'w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-300';
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const body: Parameters<typeof updateLaunch>[0] = { mint: item.address, description: description.trim(), twitter: twitter.trim(), telegram: telegram.trim(), website: website.trim() };
      if (image) body.image = image;
      const r = await updateLaunch(body);
      feedback.success();
      notify(r.imageHidden && image ? 'Guardado. Tu imagen quedó oculta por moderación hasta que se revise.' : image ? 'Guardado. La imagen nueva se verá en toda la app en un minuto.' : 'Cambios guardados');
      await queryClient.invalidateQueries({ queryKey: ['dbc'] });
      onClose();
    } catch (e) { feedback.error(); setError(e instanceof Error ? e.message : 'No se pudo guardar.'); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 rounded-2xl border border-lime-300/25 bg-zinc-950/70 p-3" data-testid={`edit-${item.address}`}>
      <div className="flex gap-3">
        <ImagePicker value={image ?? (l.imageHidden ? null : item.imageUrl)} onChange={(v) => { setImage(v); setError(null); }} onError={setError} size={80} testid="edit-image" />
        <div className="min-w-0 flex-1 space-y-2">
          <textarea value={description} onChange={(e) => setDescription(e.target.value.slice(0, 600))} rows={3} placeholder="Descripción" className={`${input} resize-none`} data-testid="edit-description" />
        </div>
      </div>
      {l.imageHidden && <p className="text-[10px] leading-relaxed text-amber-200">Un moderador ocultó la imagen de esta moneda. Si subes una nueva, quedará oculta hasta que se revise.</p>}
      <div className="grid grid-cols-3 gap-2">
        <input value={twitter} onChange={(e) => setTwitter(e.target.value.slice(0, 120))} placeholder="@usuario" className={input} data-testid="edit-twitter" aria-label="X / Twitter" />
        <input value={telegram} onChange={(e) => setTelegram(e.target.value.slice(0, 120))} placeholder="Telegram" className={input} data-testid="edit-telegram" aria-label="Telegram" />
        <input value={website} onChange={(e) => setWebsite(e.target.value.slice(0, 200))} placeholder="https://web" className={input} data-testid="edit-website" aria-label="Web" />
      </div>
      <p className="text-[10px] leading-relaxed text-zinc-500">El nombre ${item.symbol} y el símbolo no se pueden cambiar (están en la cadena). La imagen y los textos sí, y se actualizan en toda la app.</p>
      {error && <p className="rounded-xl border border-red-400/20 bg-red-400/5 p-2 text-[11px] text-red-200" role="alert" data-testid="edit-error">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onClose} className="flex-1 rounded-xl border border-zinc-800 py-2.5 text-xs font-bold text-zinc-400">Cancelar</button>
        <button type="button" onClick={() => void save()} disabled={busy} className="flex flex-[2] items-center justify-center gap-2 rounded-xl bg-lime-300 py-2.5 text-xs font-bold text-zinc-950 disabled:opacity-50" data-testid="button-save-edit">{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Check size={14} />} Guardar cambios</button>
      </div>
    </div>
  );
}

// ───────── Mis monedas ─────────
function MyLaunches({ onCreate }: { onCreate: () => void }) {
  const { authenticated, login, user } = usePrivy();
  const { notify, openToken } = useApp();
  const queryClient = useQueryClient();
  const mine = useMyLaunches(authenticated, user?.id ?? null);
  const signer = useTxSigner();
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  if (!authenticated) return <button onClick={() => void login()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-lime-300/30 bg-lime-300/10 py-3 text-sm font-bold text-lime-200">Conecta tu wallet para ver tus monedas</button>;
  const items = mine.data?.items ?? [];
  const total = mine.data?.creatorUnclaimedSol ?? 0;

  const claim = async () => {
    setBusy(true);
    try {
      const wallet = items[0]?.wallet ?? signer.walletAddress;
      if (!wallet) throw new Error('No se encontró tu wallet.');
      const { transactions } = await buildCreatorClaim(wallet);
      if (!transactions.length) { notify('No tienes comisiones por cobrar todavía.'); return; }
      for (const tx of transactions) await signer.signAndSend(tx.transaction, wallet);
      feedback.success(); notify(`Cobraste ~${sol(total, 4)}`);
      await queryClient.invalidateQueries({ queryKey: ['dbc', 'mine'] });
    } catch (e) { feedback.error(); notify(e instanceof Error ? e.message : 'No se pudo cobrar'); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-3" data-testid="my-launches">
      <div className="rounded-2xl border border-lime-300/25 bg-lime-300/10 p-4">
        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-lime-300">Tus comisiones de creador</p>
        <p className="mt-1 font-mono text-2xl font-black text-zinc-50" data-testid="creator-unclaimed">{sol(total, 4)}</p>
        <button onClick={() => void claim()} disabled={busy || total <= 0} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 disabled:opacity-40" data-testid="button-claim-creator">{busy ? <LoaderCircle size={15} className="animate-spin" /> : <Coins size={15} />} Cobrar comisiones</button>
      </div>
      {mine.isLoading ? <div className="skeleton h-20 rounded-2xl" /> : items.length ? items.map((it: MyLaunch) => (
        <div key={it.address} className="space-y-2">
          <div className="flex items-stretch gap-2">
            <button onClick={() => openToken(it)} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3 text-left" data-testid={`mine-${it.address}`}>
              <TokenLogo mint={it.address} symbol={it.symbol} src={it.imageUrl} size={42} />
              <div className="min-w-0 flex-1"><p className="truncate font-mono text-sm font-bold text-zinc-100">${it.symbol}</p><div className="mt-1.5"><CurveProgress info={it.launchpad} /></div></div>
              <span className="text-right font-mono text-[11px] text-lime-300">{sol(it.creatorUnclaimedSol, 4)}</span>
            </button>
            <button onClick={() => { feedback.tap(); setEditing(editing === it.address ? null : it.address); }} className="grid w-12 shrink-0 place-items-center rounded-2xl border border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-lime-300 hover:text-lime-300" aria-label={`Editar ${it.symbol}`} data-testid={`button-edit-${it.address}`}><Pencil size={15} /></button>
          </div>
          {editing === it.address && <EditLaunch item={it} onClose={() => setEditing(null)} />}
        </div>
      )) : <div className="rounded-2xl border border-dashed border-zinc-800 p-6 text-center"><p className="text-sm text-zinc-400">Todavía no lanzaste ninguna moneda.</p><button onClick={onCreate} className="mt-3 rounded-xl bg-lime-300 px-4 py-2.5 text-xs font-bold text-zinc-950">Lanzar mi primera moneda</button></div>}
    </div>
  );
}

// ───────── Página ─────────
type Seg = 'feed' | 'crear' | 'mias' | 'borrador';

/** Pestaña «Lanzar»: feed de lanzados, crear, mis monedas y (aparte) el borrador clásico. */
export function LaunchpadPage({ draft }: { draft: React.ReactNode }) {
  const [seg, setSeg] = useState<Seg>('crear');
  const segs: { id: Seg; label: string }[] = [{ id: 'crear', label: 'Lanzar' }, { id: 'feed', label: 'Lanzados' }, { id: 'mias', label: 'Mis monedas' }, { id: 'borrador', label: 'Borrador' }];
  return (
    <section className="animate-fade-up space-y-5 pt-2" data-testid="launchpad">
      <div>
        <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-lime-300"><Rocket size={14} /> Lanzamientos en CLEOPAD</div>
        <h1 className="text-[34px] font-black leading-[.95] tracking-[-0.06em] text-zinc-100">Lanza tu moneda<br /><span className="text-lime-300">en 1 minuto.</span></h1>
        <p className="mt-3 max-w-[330px] text-sm leading-relaxed text-zinc-500">Curva de bonding real en Solana, liquidez bloqueada y comisiones para ti. Hecho para la comunidad hispana.</p>
      </div>
      <div className="flex gap-1 rounded-xl bg-zinc-900 p-1" role="tablist">
        {segs.map(({ id, label }) => <button key={id} role="tab" aria-selected={seg === id} onClick={() => { feedback.tap(); setSeg(id); }} className={`flex-1 rounded-lg py-2 text-[11px] font-bold transition ${seg === id ? 'bg-lime-300 text-zinc-950' : 'text-zinc-500'}`} data-testid={`seg-${id}`}>{label}</button>)}
      </div>
      {seg === 'crear' && <CreateLaunch onDone={() => setSeg('feed')} />}
      {seg === 'feed' && <LaunchFeedView onCreate={() => setSeg('crear')} />}
      {seg === 'mias' && <MyLaunches onCreate={() => setSeg('crear')} />}
      {seg === 'borrador' && draft}
    </section>
  );
}

/** Tarjeta de la curva dentro de la hoja del token: progreso, estado, redes y datos del lanzamiento. */
export function LaunchCard({ mint }: { mint: string }) {
  const q = useLaunchToken(mint);
  const [copied, setCopied] = useState(false);
  const { permissions, notify } = useApp();
  const queryClient = useQueryClient();
  const t = q.data;
  if (!t) return q.isLoading ? <div className="skeleton mt-4 h-28 rounded-2xl" /> : null;
  const l = t.launchpad;
  const links = [l.twitter && { href: l.twitter, label: 'X' }, l.telegram && { href: l.telegram, label: 'Telegram' }, l.website && { href: l.website, label: 'Web' }].filter(Boolean) as { href: string; label: string }[];
  return (
    <section className="mt-4 rounded-2xl border border-lime-300/25 bg-lime-300/5 p-4" data-testid="launch-card">
      <div className="mb-3 flex items-center justify-between"><LaunchedBadge /><span className="flex items-center gap-1.5 text-[10px] text-zinc-500">{(l.creatorHandle || l.creatorAvatar) && <Avatar src={l.creatorAvatar} seed={l.creatorUserId ?? l.creator} size={16} founder={Boolean(l.creatorIsFounder)} className="rounded-full" />}<span>por {l.creatorHandle ?? short(l.creator)}</span>{l.creatorIsFounder && <FounderBadge compact />}</span></div>
      <CurveProgress info={l} big />
      <p className="mt-2 text-[11px] leading-relaxed text-zinc-400">
        {l.migrated ? 'Esta moneda se graduó: ya opera en un pool DAMM v2 con la liquidez bloqueada para siempre.'
          : l.curveComplete ? 'La curva está llena. La graduación a DAMM v2 está en marcha: la compra en la curva está cerrada.'
          : `Al reunir ${sol(l.thresholdSol, 0)} se gradúa a DAMM v2 y la liquidez queda bloqueada para siempre.`}
      </p>
      {l.description && <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-zinc-300">{l.description}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {links.map((x) => <a key={x.label} href={x.href} target="_blank" rel="noreferrer noopener" className="flex items-center gap-1 rounded-full border border-zinc-700 px-2.5 py-1 text-[10px] font-bold text-zinc-300"><Link2 size={10} />{x.label}<ArrowUpRight size={10} /></a>)}
        {permissions.includes('verify') && (
          <button onClick={async () => { try { await hideLaunchImage(mint, !l.imageHidden); notify(l.imageHidden ? 'Imagen visible otra vez' : 'Imagen oculta en toda la app'); await queryClient.invalidateQueries({ queryKey: ['dbc'] }); } catch (e) { notify(e instanceof Error ? e.message : 'No se pudo moderar'); } }} className="flex items-center gap-1 rounded-full border border-red-400/30 px-2.5 py-1 text-[10px] font-bold text-red-300" data-testid="button-hide-image"><EyeOff size={10} />{l.imageHidden ? 'Mostrar imagen' : 'Ocultar imagen'}</button>
        )}
        <button onClick={async () => { await copyText(`${window.location.origin}/?tab=lanzar&mint=${mint}`); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className="flex items-center gap-1 rounded-full border border-zinc-700 px-2.5 py-1 text-[10px] font-bold text-zinc-300">{copied ? <Check size={10} /> : <Share2 size={10} />}{copied ? 'Copiado' : 'Compartir'}</button>
      </div>
    </section>
  );
}

/** Aviso de la curva en el panel de compra. */
export const curveBuyClosed = (info: LaunchInfo | undefined | null) => Boolean(info && (info.curveComplete || info.migrated) && !info.migrated);
