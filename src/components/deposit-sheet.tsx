import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLogin } from '@privy-io/react-auth';
import { useFundWallet } from '@privy-io/react-auth/solana';
import QRCode from 'qrcode/lib/core/qrcode';
import { ArrowDownToLine, ArrowLeft, Check, ChevronRight, Copy, CreditCard, LoaderCircle, Plus, X } from 'lucide-react';
import { useApp } from '@/lib/app-context';
import { copyText } from '@/lib/push';

type Method = 'crypto' | 'cash' | 'wallets';
const LAST_KEY = 'cleopad_deposit_last';

function readLast(): Method | null {
  try { const v = localStorage.getItem(LAST_KEY); return v === 'crypto' || v === 'cash' || v === 'wallets' ? v : null; } catch { return null; }
}
function saveLast(m: Method) { try { localStorage.setItem(LAST_KEY, m); } catch { /* sin almacenamiento */ } }

const DEFAULT_USD = 20;

/** QR de la dirección, dibujado como SVG (usa el paquete `qrcode` que ya trae Privy). */
function AddressQr({ value }: { value: string }) {
  const path = useMemo(() => {
    try {
      const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
      const size = modules.size;
      let d = '';
      for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (modules.get(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
      return { d, size: size + 4 };
    } catch { return null; }
  }, [value]);
  if (!path) return null;
  return (
    <div className="mx-auto w-fit rounded-2xl bg-white p-2 shadow-[0_0_30px_-8px_rgba(190,242,100,0.45)]">
      <svg viewBox={`0 0 ${path.size} ${path.size}`} width={188} height={188} shapeRendering="crispEdges" role="img" aria-label="Código QR de tu dirección de Solana" data-testid="qr-deposit-address">
        <rect width={path.size} height={path.size} fill="#fff" />
        <path d={path.d} fill="#0A0B0D" />
      </svg>
    </div>
  );
}

/** Iconos «3D» verde neón / negro para cada método. */
function Icon3D({ children }: { children: ReactNode }) {
  return (
    <span className="relative grid size-14 shrink-0 place-items-center rounded-2xl border border-lime-300/20 bg-gradient-to-br from-zinc-800 via-zinc-950 to-black shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_6px_14px_-6px_rgba(0,0,0,0.9)]">
      <span className="absolute inset-0 rounded-2xl bg-[radial-gradient(circle_at_30%_20%,rgba(190,242,100,0.22),transparent_60%)]" />
      <span className="relative text-lime-300 [filter:drop-shadow(0_2px_0_rgba(0,0,0,0.9))_drop-shadow(0_0_6px_rgba(190,242,100,0.55))]">{children}</span>
    </span>
  );
}

function CryptoIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <ellipse cx="16" cy="23" rx="10" ry="4" fill="#1a2e05" stroke="currentColor" strokeWidth="1.6" />
      <ellipse cx="16" cy="18.5" rx="10" ry="4" fill="#1a2e05" stroke="currentColor" strokeWidth="1.6" />
      <ellipse cx="16" cy="14" rx="10" ry="4" fill="#0A0B0D" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 14h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
function CashIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="4" y="9" width="24" height="16" rx="3" fill="#0A0B0D" stroke="currentColor" strokeWidth="1.8" />
      <path d="M4 14h24" stroke="currentColor" strokeWidth="3" />
      <rect x="8" y="19" width="7" height="2.4" rx="1.2" fill="currentColor" />
    </svg>
  );
}
function WalletsIcon() {
  return (
    <svg width="30" height="30" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M6 10a3 3 0 0 1 3-3h13v4H6z" fill="#1a2e05" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <rect x="5" y="10" width="22" height="15" rx="3" fill="#0A0B0D" stroke="currentColor" strokeWidth="1.8" />
      <path d="M20 15h7v5h-7a2.5 2.5 0 0 1 0-5z" fill="#1a2e05" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="21.5" cy="17.5" r="1.1" fill="currentColor" />
    </svg>
  );
}

function Badge({ children, tone = 'grey' }: { children: ReactNode; tone?: 'grey' | 'green' }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${tone === 'green' ? 'bg-lime-300/15 text-lime-300' : 'bg-zinc-800 text-zinc-400'}`}>{children}</span>;
}

function MethodCard({ icon, title, subtitle, badges, hint, onClick, busy, testId }: { icon: ReactNode; title: string; subtitle: string; badges?: ReactNode; hint?: string; onClick: () => void; busy?: boolean; testId: string }) {
  return (
    <button onClick={onClick} disabled={busy} className="flex w-full items-center gap-4 rounded-3xl border border-zinc-800 bg-zinc-900/80 p-4 text-left transition hover:border-lime-300/40 hover:bg-zinc-900 active:scale-[0.99] disabled:opacity-70" data-testid={testId}>
      <Icon3D>{busy ? <LoaderCircle size={26} className="animate-spin" /> : icon}</Icon3D>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2"><span className="text-base font-extrabold text-zinc-50">{title}</span>{badges}</span>
        <span className="mt-0.5 block text-sm leading-snug text-zinc-400">{subtitle}</span>
        {hint && <span className="mt-0.5 block text-[11px] font-semibold text-lime-300/80">{hint}</span>}
      </span>
      <ChevronRight size={18} className="shrink-0 text-zinc-600" />
    </button>
  );
}

/** Dirección + botón copiar (con aviso «Copiado» visible dentro de la hoja). */
function AddressBox({ wallet }: { wallet: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const ok = await copyText(wallet);
    if (ok) { setCopied(true); window.setTimeout(() => setCopied(false), 2000); }
  };
  return (
    <div className="space-y-2">
      <button onClick={() => void copy()} className="flex w-full items-center justify-between gap-3 rounded-xl border border-lime-300/30 bg-lime-300/5 p-3 text-left" data-testid="button-copy-deposit-address">
        <span className="break-all font-mono text-[11px] text-zinc-200">{wallet}</span>
        {copied ? <Check size={16} className="shrink-0 text-lime-300" /> : <Copy size={16} className="shrink-0 text-lime-300" />}
      </button>
      <button onClick={() => void copy()} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 transition hover:bg-lime-200" data-testid="button-copy-deposit-address-main">
        {copied ? <><Check size={15} /> Copiado</> : <><Copy size={15} /> Copiar dirección</>}
      </button>
    </div>
  );
}

/**
 * Hoja «Depositar» con los métodos de depósito: Cripto (dirección + QR), Efectivo (tarjeta / Google Pay vía Privy → MoonPay)
 * y Billeteras (transferir desde Phantom o Solflare vía Privy, con la dirección como respaldo).
 */
export function DepositSheet({ open, onClose, solUsd }: { open: boolean; onClose: () => void; solUsd?: number | null }) {
  const { authenticated, wallet, notify } = useApp();
  const { login } = useLogin();
  const { fundWallet } = useFundWallet();
  const [view, setView] = useState<'methods' | 'crypto' | 'wallets'>('methods');
  const [last, setLast] = useState<Method | null>(null);
  const [cashBusy, setCashBusy] = useState(false);
  const [walletBusy, setWalletBusy] = useState(false);

  useEffect(() => { if (open) { setView('methods'); setLast(readLast()); } }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const needWallet = () => {
    if (!authenticated) { onClose(); void login(); return true; }
    if (!wallet) { notify('Tu wallet todavía se está creando. Intenta de nuevo en unos segundos.'); return true; }
    return false;
  };
  const mark = (m: Method) => { saveLast(m); setLast(m); };

  const openCrypto = () => { if (needWallet()) return; mark('crypto'); setView('crypto'); };
  const openWallets = () => { if (needWallet()) return; mark('wallets'); setView('wallets'); };

  const openCash = async () => {
    if (needWallet() || !wallet) return;
    mark('cash');
    setCashBusy(true);
    // Se cierra la hoja para que el modal de Privy quede encima y sin bloqueos de foco.
    onClose();
    try {
      const amount = solUsd && solUsd > 0 ? (DEFAULT_USD / solUsd).toFixed(3) : undefined;
      await fundWallet({
        address: wallet,
        options: { chain: 'solana:mainnet', asset: 'native-currency', defaultFundingMethod: 'card', ...(amount ? { amount } : {}) },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e ?? '');
      if (/region|country|countries|not supported|unsupported|unavailable|not available|blocked|restricted/i.test(msg)) {
        notify('La compra con tarjeta no está disponible en tu región (MoonPay). Usa «Cripto»: envía SOL desde OKX o Binance a tu dirección.');
      } else if (/not enabled|no funding|disabled/i.test(msg)) {
        notify('La compra con tarjeta aún no está activa. Mientras tanto usa «Cripto» para enviar SOL desde OKX o Binance.');
      } else if (/exit|clos|cancel/i.test(msg)) {
        // El usuario cerró el flujo: no es un error.
      } else {
        notify('No se pudo abrir la compra con tarjeta. Prueba con «Cripto»: envía SOL desde OKX o Binance.');
      }
    } finally {
      setCashBusy(false);
    }
  };

  const connectExternalWallet = async () => {
    if (!wallet) return;
    setWalletBusy(true);
    onClose();
    try {
      await fundWallet({ address: wallet, options: { chain: 'solana:mainnet', asset: 'native-currency', defaultFundingMethod: 'wallet' } });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e ?? '');
      if (!/exit|clos|cancel/i.test(msg)) notify('No se pudo conectar la billetera. Copia tu dirección y envía SOL desde Phantom o Solflare.');
    } finally {
      setWalletBusy(false);
    }
  };

  const lastBadge = (m: Method) => (last === m ? <Badge>Último uso</Badge> : null);
  const title = view === 'methods' ? 'Métodos de depósito' : view === 'crypto' ? 'Depositar cripto' : 'Desde otra billetera';

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={title} onClick={onClose} data-testid="sheet-deposit">
      <div className="max-h-[92dvh] w-full max-w-[480px] animate-fade-up overflow-y-auto rounded-t-3xl border border-b-0 border-zinc-800 bg-zinc-950 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-700" aria-hidden="true" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {view !== 'methods' && <button onClick={() => setView('methods')} className="grid size-8 place-items-center rounded-full text-zinc-400 hover:bg-zinc-800" aria-label="Volver" data-testid="button-deposit-back"><ArrowLeft size={17} /></button>}
            <h2 className="text-lg font-extrabold text-zinc-50">{title}</h2>
          </div>
          <button onClick={onClose} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800" aria-label="Cerrar"><X size={17} /></button>
        </div>

        {view === 'methods' && (
          <div className="mt-4 space-y-3">
            <MethodCard icon={<CryptoIcon />} title="Cripto" subtitle="Transferencia desde cualquier billetera o exchange" badges={<><Badge tone="green">Recomendado</Badge>{lastBadge('crypto')}</>} hint="Desde OKX o Binance" onClick={openCrypto} testId="button-deposit-crypto" />
            <MethodCard icon={<CashIcon />} title="Efectivo" subtitle="Tarjeta, Google Pay, PayPal y más" badges={lastBadge('cash')} hint="Disponible según tu región (MoonPay)" onClick={() => void openCash()} busy={cashBusy} testId="button-deposit-cash" />
            <MethodCard icon={<WalletsIcon />} title="Billeteras" subtitle="Fondea desde Phantom o Solflare" badges={lastBadge('wallets')} onClick={openWallets} testId="button-deposit-wallets" />
          </div>
        )}

        {view === 'crypto' && wallet && (
          <div className="mt-4 space-y-4">
            <AddressQr value={wallet} />
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Tu dirección de Solana</p>
              <div className="mt-2"><AddressBox wallet={wallet} /></div>
            </div>
            <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-center text-xs font-semibold text-amber-200" data-testid="text-deposit-network-note">Solo envía SOL o tokens en la red Solana</p>
            <p className="text-center text-[11px] leading-relaxed text-zinc-500">Desde OKX o Binance: elige retirar SOL, pega esta dirección, selecciona la red <span className="font-bold text-zinc-300">Solana</span> y confirma. Suele llegar en menos de un minuto.</p>
          </div>
        )}

        {view === 'wallets' && wallet && (
          <div className="mt-4 space-y-4">
            <button onClick={() => void connectExternalWallet()} disabled={walletBusy} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 transition hover:bg-lime-200 disabled:opacity-60" data-testid="button-deposit-connect-wallet">
              {walletBusy ? <LoaderCircle size={15} className="animate-spin" /> : <ArrowDownToLine size={15} />} Conectar Phantom o Solflare
            </button>
            <div className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 text-xs leading-relaxed text-zinc-400">
              <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">O envía manualmente</p>
              <p>1. Abre Phantom o Solflare y toca «Enviar».</p>
              <p>2. Pega tu dirección de CLEOPAD y escribe el monto en SOL.</p>
              <p>3. Confirma. El saldo aparece aquí en menos de un minuto.</p>
            </div>
            <AddressBox wallet={wallet} />
            <p className="text-center text-[11px] text-zinc-500">Solo envía SOL o tokens en la red Solana</p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** Botón «Depositar» que abre la hoja de métodos de depósito. */
export function DepositButton({ solUsd, className = '', testId = 'button-deposit', compact = false }: { solUsd?: number | null; className?: string; testId?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={`${compact ? 'mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-2.5 text-xs font-bold text-zinc-950' : 'flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 transition hover:bg-lime-200'} ${className}`} data-testid={testId}>
        {compact ? <Plus size={14} /> : <ArrowDownToLine size={15} />} Depositar
      </button>
      <DepositSheet open={open} onClose={() => setOpen(false)} solUsd={solUsd} />
    </>
  );
}

/** Nota corta bajo el botón Depositar. */
export function DepositNote({ className = '' }: { className?: string }) {
  return <p className={`text-[10px] leading-relaxed text-zinc-500 ${className}`} data-testid="text-deposit-note">Recibe SOL desde OKX, Binance u otra billetera, o compra con tarjeta. La disponibilidad de la tarjeta depende de tu región.</p>;
}
