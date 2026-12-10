// Páginas informativas: Cómo funciona + FAQ, Transparencia, Próximamente y Legal.
// Todas las cifras salen de /api/dbc/config (config real de la curva y comisiones); nada se inventa.
import { useState, type ReactNode } from 'react';
import { ArrowLeft, ArrowUpRight, ChevronDown, Copy, Check } from 'lucide-react';
import { Logo } from '@/components/brand';
import { LegalBody } from '@/components/legal';
import { useLaunchConfig, type LaunchConfig } from '@/lib/api-dbc';
import { copyText } from '@/lib/push';

const HOUSE_MINT = 'FkMBsTNW42UW942TArUJDxx79gahEUNdTJzLZ7XM2wuC';
const RENT_SOL = 0.025; // renta de cuentas al crear una moneda (README / formulario de lanzamiento)
const nf = (n: number, d = 2) => new Intl.NumberFormat('es-ES', { maximumFractionDigits: d }).format(n);

function Shell({ title, kicker, children }: { title: string; kicker: string; children: ReactNode }) {
  return (
    <div className="min-h-[100dvh] bg-[#0d0d0f] text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-zinc-800 bg-[#0d0d0f]/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[480px] items-center justify-between px-4">
          <a href="/" className="flex items-center gap-1.5 text-xs font-bold text-zinc-400 hover:text-zinc-100" data-testid="info-back"><ArrowLeft size={15} /> Volver</a>
          <a href="/" aria-label="CLEOPAD"><Logo size={28} /></a>
        </div>
      </header>
      <main className="mx-auto max-w-[480px] px-4 pb-16 pt-6">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-lime-300">{kicker}</p>
        <h1 className="mt-1 text-[28px] font-black leading-tight tracking-tight">{title}</h1>
        {children}
        <p className="mt-10 border-t border-zinc-900 pt-4 text-center text-[10px] leading-relaxed text-zinc-600">
          CLEOPAD no es consejo financiero. Operar monedas es de alto riesgo y puedes perderlo todo.<br />
          <a href="/como-funciona" className="underline underline-offset-2">Cómo funciona</a> · <a href="/transparencia" className="underline underline-offset-2">Transparencia</a> · <a href="/proximamente" className="underline underline-offset-2">Próximamente</a> · <a href="/legal" className="underline underline-offset-2">Legal</a>
        </p>
      </main>
    </div>
  );
}

function Faq({ q, children, open = false }: { q: string; children: ReactNode; open?: boolean }) {
  const [o, setO] = useState(open);
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60">
      <button onClick={() => setO(!o)} aria-expanded={o} className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-bold text-zinc-100">
        <span className="min-w-0">{q}</span><ChevronDown size={16} className={`shrink-0 text-zinc-500 transition ${o ? 'rotate-180' : ''}`} />
      </button>
      {o && <div className="space-y-2 px-4 pb-4 text-[13px] leading-relaxed text-zinc-400">{children}</div>}
    </div>
  );
}

const Loading = () => <div className="mt-6 space-y-2">{[1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-2xl bg-zinc-900" />)}</div>;
const Err = ({ msg }: { msg: string }) => <p className="mt-6 rounded-2xl border border-amber-300/25 bg-amber-300/5 p-4 text-xs text-amber-200" role="status">{msg}</p>;

function Strong({ children }: { children: ReactNode }) { return <strong className="font-bold text-zinc-200">{children}</strong>; }

function HowItWorks({ c }: { c: LaunchConfig }) {
  const swapPct = c.swapFeeBps / 100;
  const refPct = c.referralShareBps / 100;
  const total = c.launchFee.totalSol + RENT_SOL;
  return (
    <div className="mt-5 space-y-2.5" data-testid="faq-list">
      <Faq q="¿Cómo lanzo mi token?" open>
        <ol className="list-decimal space-y-1.5 pl-5">
          <li>Entra a la pestaña <Strong>Lanzar</Strong> e inicia sesión.</li>
          <li>Escribe nombre, símbolo y descripción, y sube una imagen.</li>
          <li>Opcional: compra inicial (máximo {nf(c.maxDevBuySol)} SOL).</li>
          <li>Acepta el aviso de riesgo y firma la transacción con tu wallet.</li>
        </ol>
        <p>Tu moneda nace en una curva de Meteora y aparece en <Strong>Lanzados</Strong>.</p>
      </Faq>
      <Faq q="¿Cuánto cuesta lanzar?">
        <p>Pagas unos <Strong>{nf(total, 3)} SOL</Strong> en total: <Strong>{nf(c.launchFee.curveSol, 3)} SOL</Strong> de tarifa on-chain de la curva más ≈ {nf(RENT_SOL, 3)} SOL de renta de cuentas y red de Solana.</p>
        <p>{c.launchFee.appSol <= 0 ? <>CLEOPAD <Strong>no cobra comisión de lanzamiento</Strong>.</> : <>CLEOPAD cobra {nf(c.launchFee.appSol, 3)} SOL.</>} Siempre ves el desglose antes de firmar.</p>
      </Faq>
      <Faq q="¿Qué comisiones hay?">
        <ul className="list-disc space-y-1.5 pl-5">
          <li><Strong>Swaps (comprar o vender):</Strong> {nf(swapPct)} % de comisión de CLEOPAD.</li>
          <li><Strong>Referidos:</Strong> el {nf(refPct, 0)} % de esa comisión va a quien te invitó.</li>
          <li><Strong>En la curva:</Strong> la curva tiene su propia comisión de trading, que baja de {nf(c.curve.startFeeBps / 100)} % a {nf(c.curve.endFeeBps / 100)} % durante los primeros 150 segundos (anti-sniper). El {nf(c.curve.creatorFeePct, 0)} % de esa comisión es para el creador de la moneda.</li>
        </ul>
      </Faq>
      <Faq q="¿Qué es la curva de Meteora (DBC)?">
        <p>Es la <Strong>Dynamic Bonding Curve de Meteora</Strong>: un programa en Solana que fija el precio según cuánto SOL se ha puesto en la curva. Cuanta más gente compra, más sube el precio; al vender, baja.</p>
        <p>CLEOPAD no despliega contratos propios: usa el de Meteora. Cada moneda tiene {nf(c.curve.supply, 0)} unidades ({c.curve.decimals} decimales).</p>
      </Faq>
      <Faq q="¿Cuándo y cómo se gradúa un token?">
        <p>Cuando la curva reúne <Strong>{nf(c.curve.migrationSol, 0)} SOL</Strong>, la moneda <Strong>se gradúa</Strong>: la liquidez pasa a un pool <Strong>DAMM v2</Strong> de Meteora (con el {nf(c.curve.pctOnMigration, 1)} % del suministro) y desde ahí se opera por Jupiter.</p>
        <p>La liquidez queda <Strong>bloqueada para siempre</Strong> ({nf(c.curve.lockedLiquidityPct, 0)} %): nadie puede retirarla. El precio sí puede bajar.</p>
      </Faq>
      <Faq q="¿Cómo funcionan los referidos?">
        <p>En tu Perfil tienes un <Strong>enlace personal</Strong>. Quien entra con él y opera te genera el {nf(refPct, 0)} % de la comisión de swap ({nf(swapPct)} %). Los pagos salen solos a tu wallet cuando lo pendiente supera el mínimo (0,003 SOL). Cada usuario solo puede tener un referidor.</p>
      </Faq>
      <Faq q="¿Qué significan las insignias de seguridad?">
        <ul className="list-disc space-y-1.5 pl-5">
          <li><Strong>Mint quemado ✅:</Strong> nadie puede crear más tokens (la autoridad de mint no existe).</li>
          <li><Strong>Freeze desactivado ✅:</Strong> nadie puede congelar tu saldo.</li>
          <li><Strong>LP bloqueada ✅:</Strong> solo para monedas lanzadas en CLEOPAD: la liquidez no se puede retirar.</li>
        </ul>
        <p>Se leen de la blockchain en el momento. En ámbar es una advertencia; en gris, <Strong>sin verificar</Strong> (no significa que sea seguro). Ninguna insignia garantiza que el precio suba.</p>
      </Faq>
      <Faq q="¿Qué es una moneda «verificada»?">
        <p>Que el equipo de CLEOPAD revisó la identidad del proyecto. No es una recomendación ni una garantía.</p>
      </Faq>
      <Faq q="¿CLEOPAD guarda mis fondos?">
        <p>No. Es <Strong>no custodial</Strong>: firmas cada operación con tu propia wallet. Mira el <a href="/legal" className="text-lime-300 underline">aviso de riesgo y los términos</a>.</p>
      </Faq>
    </div>
  );
}

export function ComoFunciona() {
  const q = useLaunchConfig();
  return (
    <Shell kicker="Guía" title="Cómo funciona CLEOPAD">
      <p className="mt-2 text-sm leading-relaxed text-zinc-500">La terminal y launchpad de memecoins de Solana en español. Estas son las reglas reales de la app.</p>
      {q.isLoading ? <Loading /> : q.data ? <HowItWorks c={q.data} /> : <Err msg="No pudimos cargar las cifras ahora mismo. Reintenta en un momento." />}
    </Shell>
  );
}

function Addr({ label, note, address }: { label: string; note: string; address: string | null | undefined }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-3.5">
      <p className="text-xs font-bold text-zinc-100">{label}</p>
      <p className="mt-0.5 text-[11px] text-zinc-500">{note}</p>
      {address ? <>
        <p className="mt-2 break-all rounded-lg bg-zinc-950 px-2.5 py-2 font-mono text-[10px] text-zinc-400" data-testid="transparency-address">{address}</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button onClick={() => void copyText(address).then((r) => { if (r) { setOk(true); setTimeout(() => setOk(false), 1500); } })} className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 py-2 text-[11px] font-bold text-zinc-200">{ok ? <Check size={12} /> : <Copy size={12} />}{ok ? 'Copiada' : 'Copiar'}</button>
          <a href={`https://solscan.io/account/${address}`} target="_blank" rel="noreferrer noopener" className="flex items-center justify-center gap-1 rounded-xl border border-zinc-700 py-2 text-[11px] font-bold text-lime-300">Solscan <ArrowUpRight size={12} /></a>
        </div></> : <p className="mt-2 text-[11px] text-zinc-600">No disponible por ahora.</p>}
    </div>
  );
}

export function Transparencia() {
  const q = useLaunchConfig();
  const c = q.data;
  const rows: [string, string][] = c ? [
    ['Swap (comprar o vender)', `${nf(c.swapFeeBps / 100)} %`],
    ['De eso, para quien te invitó', `${nf(c.referralShareBps / 100, 0)} % de la comisión`],
    ['Comisión de lanzamiento de CLEOPAD', c.launchFee.appSol <= 0 ? '0 SOL' : `${nf(c.launchFee.appSol, 3)} SOL`],
    ['Tarifa de creación de la curva (on-chain)', `${nf(c.launchFee.curveSol, 3)} SOL`],
    ['Renta de cuentas al lanzar (aprox.)', `≈ ${nf(RENT_SOL, 3)} SOL`],
    ['Comisión de la curva (anti-sniper)', `${nf(c.curve.startFeeBps / 100)} % → ${nf(c.curve.endFeeBps / 100)} % en 150 s`],
    ['Parte del creador en esa comisión', `${nf(c.curve.creatorFeePct, 0)} %`],
  ] : [];
  return (
    <Shell kicker="Verifica tú mismo" title="Transparencia">
      <p className="mt-2 text-sm leading-relaxed text-zinc-500">Estas son las direcciones públicas del proyecto. Cualquiera puede revisarlas en Solscan. Nunca pedimos claves ni frases secretas.</p>
      {q.isLoading ? <Loading /> : !c ? <Err msg="No pudimos cargar las direcciones ahora mismo. Reintenta en un momento." /> : <>
        <div className="mt-5 space-y-2.5">
          <Addr label="Moneda $CLEOPAD" note="Mint de la moneda de la casa." address={HOUSE_MINT} />
          <Addr label="Config de la curva (Meteora DBC)" note="Parámetros de la curva donde se lanzan las monedas. Es inmutable." address={c.config} />
          <Addr label="Tesorería" note="Recibe el excedente de comisiones." address={c.wallets?.treasury} />
          <Addr label="Wallet de pagos" note="Cobra las comisiones de la curva y paga los referidos automáticamente." address={c.wallets?.payout} />
        </div>
        <h2 className="mt-7 text-base font-black">Tabla de comisiones</h2>
        <div className="mt-2 divide-y divide-zinc-800 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60" data-testid="fee-table">
          {rows.map(([k, v]) => <div key={k} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"><span className="text-zinc-400">{k}</span><span className="shrink-0 text-right font-mono font-bold text-zinc-100">{v}</span></div>)}
        </div>
        <p className="mt-3 text-[11px] leading-relaxed text-zinc-600">CLEOPAD es no custodial y no despliega contratos propios: usa los programas de Meteora y Jupiter. Las cifras de la curva son las de su configuración on-chain.</p>
      </>}
    </Shell>
  );
}

const PLANNED = [
  { t: 'Dominio propio', d: 'Una dirección propia para la app, en lugar de cleopad.pages.dev.' },
  { t: 'Concursos con premios', d: 'Competencias para la comunidad con recompensas.' },
  { t: 'P2P', d: 'Compra y venta entre personas, con más seguridad que un simple enlace a un exchange.' },
  { t: 'Verificación en Jupiter', d: 'Que $CLEOPAD aparezca como token verificado en Jupiter.' },
  { t: 'Listado en CoinGecko', d: 'Para que los datos de precio y gráficos de $CLEOPAD tengan una fuente más estable.' },
];

export function Proximamente() {
  return (
    <Shell kicker="Hoja de ruta" title="Próximamente">
      <p className="mt-2 text-sm leading-relaxed text-zinc-500">Esto es lo que queremos construir. Son planes, sin fechas ni promesas: lo iremos publicando cuando esté listo.</p>
      <div className="mt-5 space-y-2.5" data-testid="roadmap">
        {PLANNED.map((p) => (
          <div key={p.t} className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
            <div className="flex items-center justify-between gap-2"><p className="text-sm font-bold text-zinc-100">{p.t}</p><span className="shrink-0 rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-zinc-400">Planeado</span></div>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">{p.d}</p>
          </div>
        ))}
      </div>
    </Shell>
  );
}

export function LegalPage() {
  return <Shell kicker="Legal" title="Términos y aviso de riesgo"><LegalBody /></Shell>;
}
