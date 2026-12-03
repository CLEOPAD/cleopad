// Reparto de cada comisión de la plataforma DENTRO de la misma transacción:
//   parte de referidos (REFERRAL_SHARE_BPS) → wallet de pagos (hot wallet) ; el resto → tesorería.
// Así las comisiones financian solas los pagos a miembros y la hot wallet nunca necesita capital inicial.
// Regla de renta de Solana: una cuenta con datos 0 debe quedar con ≥ 890 880 lamports (≈0.00089 SOL) tras recibir una
// transferencia, o la transacción falla ("insufficient funds for rent"). `planSplit` lo respeta.
import type { Env } from './env';
import type { Supabase } from './supabase';
import { BASE58 } from './market';
import { cached } from './cache';
import { payoutWalletOf, rpcWithFallback, treasuryOf } from './fees';

export { payoutWalletOf };

/** Mínimo exento de renta de una cuenta de sistema sin datos (getMinimumBalanceForRentExemption(0)). */
export const RENT_EXEMPT_MIN = 890_880;

export type SplitTransfer = { to: string; lamports: number; role: 'treasury' | 'payout' };
export type SplitPlan = { transfers: SplitTransfer[]; treasuryLamports: number; payoutLamports: number; reason: string };

/** ¿Una transferencia de `amount` a una cuenta con `balance` es válida? (0 = no se envía nada) */
const viable = (balance: number, amount: number) => amount === 0 || balance + amount >= RENT_EXEMPT_MIN;

/**
 * Puro y determinista (se prueba en e2e y contra mainnet por simulación).
 *  - share      = parte de referidos que "toca" a la hot wallet (0 si no hay reparto).
 *  - Si la hot wallet (balance + share) quedaría bajo el mínimo de renta, se sube SOLO hasta ese mínimo si la comisión alcanza
 *    ("arranque" de la wallet vacía); si ni así alcanza, toda la comisión va a la tesorería y la parte queda como deuda pendiente.
 *  - Si la parte de la tesorería no fuera viable (tesorería vacía), todo va a la hot wallet o, si tampoco, todo a la tesorería.
 */
export function planSplit(p: { fee: number; shareBps: number; split: boolean; treasury: string; payout: string | null; treasuryBalance: number; payoutBalance: number }): SplitPlan {
  const fee = Math.max(0, Math.floor(p.fee));
  const done = (toPayout: number, reason: string): SplitPlan => {
    const toTreasury = fee - toPayout;
    const transfers: SplitTransfer[] = [];
    if (toPayout > 0 && p.payout) transfers.push({ to: p.payout, lamports: toPayout, role: 'payout' });
    if (toTreasury > 0) transfers.push({ to: p.treasury, lamports: toTreasury, role: 'treasury' });
    return { transfers, treasuryLamports: toTreasury, payoutLamports: toPayout, reason };
  };
  if (fee === 0) return done(0, 'sin comisión');
  if (!p.split || !p.payout || p.shareBps <= 0) return done(0, 'todo a la tesorería');
  let toPayout = Math.min(fee, Math.floor((fee * p.shareBps) / 10_000));
  let reason = 'reparto normal';
  if (!viable(p.payoutBalance, toPayout)) {
    const needed = RENT_EXEMPT_MIN - p.payoutBalance;
    if (needed <= fee) { toPayout = needed; reason = 'arranque de la hot wallet (mínimo de renta)'; }
    else { toPayout = 0; reason = 'parte de la hot wallet bajo el mínimo de renta: todo a la tesorería'; }
  }
  if (!viable(p.treasuryBalance, fee - toPayout)) {
    if (viable(p.payoutBalance, fee)) { toPayout = fee; reason = 'tesorería sin renta mínima: todo a la hot wallet'; }
    else { toPayout = 0; reason = 'todo a la tesorería'; }
  }
  return done(toPayout, reason);
}

const balanceOf = (env: Env, address: string): Promise<number> =>
  cached(`bal:${address}`, 8, async () => (await rpcWithFallback<{ value: number }>(env, 'getBalance', [address, { commitment: 'confirmed' }]).catch(() => null))?.value ?? 0);

/** Modo de reparto: 'referred' (por defecto: solo si quien paga fue invitado) o 'all' (siempre). */
export const splitMode = (env: Env): 'referred' | 'all' => (env.FEE_SPLIT_MODE === 'all' ? 'all' : 'referred');

export async function hasReferrer(db: Supabase | null, userId: string | null): Promise<boolean> {
  if (!db || !userId) return false;
  try { return (await db.rest<unknown[]>(`referrals?select=referee_id&referee_id=eq.${encodeURIComponent(userId)}&limit=1`)).length > 0; } catch { return false; }
}

/** Plan para una comisión concreta (consulta saldos y si el pagador tiene referidor). `shareBps` viene de REFERRAL_SHARE_BPS. */
export async function feePlan(env: Env, db: Supabase | null, userId: string | null, fee: number, shareBps: number): Promise<SplitPlan> {
  const treasury = treasuryOf(env);
  if (!treasury) return { transfers: [], treasuryLamports: 0, payoutLamports: 0, reason: 'tesorería no configurada' };
  const payout = payoutWalletOf(env);
  const split = payout !== null && (splitMode(env) === 'all' || (await hasReferrer(db, userId)));
  const [treasuryBalance, payoutBalance] = split && payout ? await Promise.all([balanceOf(env, treasury), balanceOf(env, payout)]) : [Number.MAX_SAFE_INTEGER, 0];
  return planSplit({ fee, shareBps, split, treasury, payout, treasuryBalance, payoutBalance });
}
