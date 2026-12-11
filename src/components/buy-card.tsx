import { useState } from 'react';
import { useLogin } from '@privy-io/react-auth';
import { IS_DEVNET, DEVNET_NO_CARD } from '@/lib/cluster';
import { useFundWallet } from '@privy-io/react-auth/solana';
import { CreditCard, LoaderCircle } from 'lucide-react';
import { useApp } from '@/lib/app-context';

/** Monto sugerido en USD; se convierte a SOL con el precio de SOL si se conoce. */
const DEFAULT_USD = 20;

export const CARD_NOTE =
  'Funciona con tarjetas Visa/Mastercard, incluidas las de OKX y Binance. La comisión la cobra el proveedor. La disponibilidad depende del proveedor y de tu país.';

/**
 * Abre el flujo de compra con tarjeta de Privy (MoonPay / Coinbase) para la wallet Solana embebida.
 * Requiere que la compra con tarjeta esté activada en el panel de Privy (Account Funding).
 */
export function useBuyWithCard(solUsd?: number | null) {
  const { authenticated, wallet, notify } = useApp();
  const { login } = useLogin();
  const [busy, setBusy] = useState(false);
  const { fundWallet } = useFundWallet();

  const buy = async () => {
    if (!authenticated) { void login(); return; }
    if (IS_DEVNET) { notify(DEVNET_NO_CARD); return; }
    if (!wallet) { notify('Tu wallet todavía se está creando. Intenta de nuevo en unos segundos.'); return; }
    setBusy(true);
    try {
      const amount = solUsd && solUsd > 0 ? (DEFAULT_USD / solUsd).toFixed(3) : undefined;
      await fundWallet({
        address: wallet,
        options: {
          chain: 'solana:mainnet',
          asset: 'native-currency',
          defaultFundingMethod: 'card',
          ...(amount ? { amount } : {}),
        },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e ?? '');
      if (/not enabled|no funding|disabled/i.test(msg)) {
        notify('La compra con tarjeta aún no está activa. Mientras tanto usa «Comprar SOL (P2P)».');
      } else if (/exit|clos|cancel/i.test(msg)) {
        // El usuario cerró el flujo: no es un error.
      } else {
        notify('No se pudo abrir la compra con tarjeta. Intenta de nuevo o usa el P2P.');
      }
    } finally {
      setBusy(false);
    }
  };

  return { buy, busy };
}

/** Botón «Comprar con tarjeta» (desde ~$20). */
export function BuyWithCardButton({ solUsd, className = '', testId = 'button-buy-card' }: { solUsd?: number | null; className?: string; testId?: string }) {
  const { buy, busy } = useBuyWithCard(solUsd);
  return (
    <button onClick={() => void buy()} disabled={busy} className={`flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 transition hover:bg-lime-200 disabled:opacity-60 ${className}`} data-testid={testId}>
      {busy ? <LoaderCircle size={15} className="animate-spin" /> : <CreditCard size={15} />}
      Comprar con tarjeta
      <span className="text-[10px] font-semibold opacity-70">desde ~$20</span>
    </button>
  );
}

/** Nota corta bajo el botón de tarjeta. */
export function BuyWithCardNote({ className = '' }: { className?: string }) {
  return <p className={`text-[10px] leading-relaxed text-zinc-500 ${className}`} data-testid="text-buy-card-note">{CARD_NOTE}</p>;
}
