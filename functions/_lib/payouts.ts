// Contabilidad de pagos de referidos (sin claves): lo ganado, lo pagado y la configuración. La usan la API y el cron.
import type { Env } from './env';
import type { Supabase } from './supabase';
import { LAMPORTS_PER_SOL, rpcWithFallback } from './fees';
import { referralShareBps } from './jupiter';
import { BASE58 } from './market';
import { fetchAll } from './alerts';

const enc = encodeURIComponent;
const num = (raw: string | undefined, fallback: number, min: number, max: number) => {
  const v = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(v) && v >= min && v <= max ? v : fallback;
};

export function payoutConfig(env: Env) {
  // Con comisiones que financian la wallet poco a poco, mínimos bajos: pagar desde 0.003 SOL cuesta 0.17 % en red.
  const minSol = num(env.PAYOUT_MIN_SOL, 0.003, 0.002, 100);
  return {
    minLamports: Math.round(minSol * LAMPORTS_PER_SOL),
    maxPerRunLamports: Math.round(num(env.PAYOUT_MAX_SOL_PER_RUN, 0.25, 0.002, 1000) * LAMPORTS_PER_SOL),
    maxPerDayLamports: Math.round(num(env.PAYOUT_MAX_SOL_PER_DAY, 1, 0.002, 10000) * LAMPORTS_PER_SOL),
    reserveLamports: Math.round(num(env.PAYOUT_RESERVE_SOL, 0.002, 0.001, 100) * LAMPORTS_PER_SOL),
    shareBps: referralShareBps(env),
  };
}

export const payoutAddress = (env: Env) => { const a = env.PAYOUT_WALLET_ADDRESS?.trim(); return a && BASE58.test(a) ? a : null; };

export async function hotWalletBalance(env: Env): Promise<number | null> {
  const address = payoutAddress(env);
  if (!address) return null;
  try { return (await rpcWithFallback<{ value: number }>(env, 'getBalance', [address, { commitment: 'confirmed' }]))?.value ?? null; } catch { return null; }
}

export type Owed = { referrerId: string; referees: number; feeLamports: number; earnedLamports: number; paidLamports: number; owedLamports: number };

/** Ganado (share × comisiones de sus referidos) menos lo ya pagado o en curso, por referidor. Vistas SQL de la migración 004. */
export async function owedByReferrer(env: Env, db: Supabase, onlyReferrer?: string): Promise<Owed[]> {
  const f = onlyReferrer ? `&referrer_id=eq.${enc(onlyReferrer)}` : '';
  const [earn, paid] = await Promise.all([
    fetchAll<{ referrer_id: string; referees: number | string; fee_lamports: number | string }>(db, `referral_earnings?select=referrer_id,referees,fee_lamports&order=referrer_id.asc${f}`),
    fetchAll<{ referrer_id: string; paid_lamports: number | string }>(db, `referral_paid?select=referrer_id,paid_lamports&order=referrer_id.asc${f}`),
  ]);
  const paidBy = new Map(paid.map((p) => [p.referrer_id, Number(p.paid_lamports)]));
  const share = referralShareBps(env);
  return earn.map((e) => {
    const earned = Math.floor((Number(e.fee_lamports) * share) / 10_000);
    const p = paidBy.get(e.referrer_id) ?? 0;
    return { referrerId: e.referrer_id, referees: Number(e.referees), feeLamports: Number(e.fee_lamports), earnedLamports: earned, paidLamports: p, owedLamports: Math.max(0, earned - p) };
  }).sort((a, b) => b.owedLamports - a.owedLamports);
}
