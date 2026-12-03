import { useEffect, useState } from 'react';
import { CircleCheck, Coins, LoaderCircle, ShieldAlert, X } from 'lucide-react';
import { fetchFeeIntent, type FeeKind } from '@/lib/api';
import { useFeePayer } from '@/lib/pay';
import { solLabel, useApp } from '@/lib/app-context';

export type PayRequest = {
  kind: FeeKind;
  title: string;
  description: string;
  /** Cuerpo para POST /api/fees/intent (el servidor valida el objetivo antes de cobrar). */
  intentBody: Record<string, unknown>;
  /** Envía la firma al servidor (que verifica el pago on-chain y aplica la acción). */
  submit: (payment: { wallet: string; signature: string }) => Promise<unknown>;
  onDone?: () => void;
};

type Phase = 'review' | 'preparing' | 'signing' | 'verifying' | 'done' | 'error';
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const short = (value: string) => (value.length > 14 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value);

export function PayDialog({ request, onClose }: { request: PayRequest | null; onClose: () => void }) {
  const { fees, wallet, notify } = useApp();
  const payer = useFeePayer();
  const [phase, setPhase] = useState<Phase>('review');
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState<{ wallet: string; signature: string } | null>(null);

  useEffect(() => {
    setPhase('review');
    setError(null);
    setPaid(null);
  }, [request]);
  if (!request) return null;

  const fee = fees?.configured ? fees.fees[request.kind] : null;
  const busy = phase === 'preparing' || phase === 'signing' || phase === 'verifying';

  // El servidor verifica on-chain; si la transacción aún no está confirmada, reintenta unos segundos.
  const verify = async (payment: { wallet: string; signature: string }) => {
    setPhase('verifying');
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        await request.submit(payment);
        setPhase('done');
        request.onDone?.();
        notify('Pago confirmado');
        return;
      } catch (e) {
        const message = e instanceof Error ? e.message : 'No se pudo verificar el pago.';
        if (!/todavía no aparece/i.test(message) || attempt === 9) throw e;
        await sleep(3000);
      }
    }
  };

  const start = async () => {
    setError(null);
    try {
      if (paid) {
        await verify(paid);
        return;
      }
      setPhase('preparing');
      const intent = await fetchFeeIntent(request.intentBody);
      setPhase('signing');
      const payment = await payer.pay(wallet, intent);
      setPaid(payment);
      await verify(payment);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo completar el pago.');
      setPhase('error');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={request.title} data-testid="dialog-pay">
      <div className="w-full max-w-[480px] animate-fade-up rounded-t-3xl border border-b-0 border-zinc-700 bg-zinc-950 p-5 pb-8 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-10 place-items-center rounded-xl bg-lime-300/15 text-lime-300"><Coins size={19} /></span>
            <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-lime-300">Comisión de plataforma</p><h2 className="text-lg font-black tracking-tight text-zinc-100">{request.title}</h2></div>
          </div>
          <button onClick={onClose} disabled={busy} className="grid size-8 place-items-center rounded-full text-zinc-500 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40" aria-label="Cerrar" data-testid="button-pay-close"><X size={17} /></button>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-zinc-400">{request.description}</p>

        <div className="mt-4 divide-y divide-zinc-800 rounded-2xl border border-zinc-800 bg-zinc-900/70 text-xs">
          <div className="flex items-center justify-between px-4 py-3"><span className="text-zinc-500">Comisión</span><span className="font-mono text-base font-bold text-lime-300" data-testid="text-pay-amount">{fee ? solLabel(fee.sol) : fees ? 'no configurado' : '…'}</span></div>
          <div className="flex items-center justify-between px-4 py-3"><span className="text-zinc-500">Destino (tesorería)</span><span className="font-mono text-zinc-200" data-testid="text-pay-treasury">{fees?.treasury ? short(fees.treasury) : 'no configurado'}</span></div>
          <div className="flex items-center justify-between px-4 py-3"><span className="text-zinc-500">Tu wallet</span><span className="font-mono text-zinc-200">{wallet ? short(wallet) : '—'}</span></div>
        </div>
        <p className="mt-3 text-[10px] leading-relaxed text-zinc-600">Se envía una transferencia de SOL en Solana mainnet desde tu wallet de Privy. El servidor comprueba en la red que el pago llegó antes de aplicar la acción. Las comisiones no son reembolsables.</p>

        {phase === 'error' && error && <p className="mt-3 flex gap-2 rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs leading-relaxed text-red-200" role="alert"><ShieldAlert size={15} className="mt-0.5 shrink-0" />{error}</p>}
        {phase === 'done' && <p className="mt-3 flex items-center gap-2 rounded-xl border border-lime-300/25 bg-lime-300/10 p-3 text-xs font-semibold text-lime-200" role="status" data-testid="pay-done"><CircleCheck size={16} /> Pago verificado en la red y acción aplicada.</p>}
        {busy && <p className="mt-3 flex items-center gap-2 text-xs text-zinc-400" role="status"><LoaderCircle size={14} className="animate-spin text-lime-300" />{phase === 'preparing' ? 'Preparando la transacción…' : phase === 'signing' ? 'Firma y envío con tu wallet de Privy…' : 'Esperando la confirmación en Solana…'}</p>}

        {phase === 'done' ? (
          <button onClick={onClose} className="mt-5 w-full rounded-xl bg-lime-300 py-3.5 text-sm font-bold text-zinc-950" data-testid="button-pay-finish">Listo</button>
        ) : (
          <button onClick={() => void start()} disabled={busy || !fee || !fees?.treasury} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3.5 text-sm font-bold text-zinc-950 transition hover:bg-lime-200 disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-pay-confirm">
            {busy ? <LoaderCircle size={16} className="animate-spin" /> : <Coins size={16} />}
            {!fee ? 'Pagos no disponibles (no configurado)' : paid ? 'Reintentar verificación' : `Pagar ${solLabel(fee.sol)}`}
          </button>
        )}
      </div>
    </div>
  );
}
