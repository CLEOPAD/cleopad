// Pago automático de referidos desde la wallet caliente. Solo lo ejecuta el cron (workers/cron).
// Garantías: ledger idempotente (fila 'pending' + firma guardada ANTES de transmitir), un pago en curso por referidor,
// topes por ejecución y por 24 h, reserva de renta y omisión si la wallet no tiene fondos.
import {
  appendTransactionMessageInstructions, createKeyPairSignerFromBytes, createTransactionMessage, address, getBase64EncodedWireTransaction,
  getSignatureFromTransaction, pipe, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
  blockhash as toBlockhash, lamports as toLamports, type KeyPairSigner,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import type { Env } from './env';
import type { Supabase } from './supabase';
import { LAMPORTS_PER_SOL, MEMO_PROGRAM, latestBlockhash, rpcWithFallback } from './fees';
import { privyLinkedWallets } from './admin';
import { BASE58 } from './market';
import { owedByReferrer, payoutAddress, payoutConfig } from './payouts';

const enc = encodeURIComponent;
const TX_FEE_LAMPORTS = 5_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sol = (l: number) => (l / LAMPORTS_PER_SOL).toLocaleString('es-ES', { maximumFractionDigits: 4 });

/** Clave de la wallet de pagos: base64 de 64 bytes (semilla + pública) o JSON [..64 números..]. */
export async function loadPayoutSigner(env: Env): Promise<KeyPairSigner> {
  const raw = env.PAYOUT_WALLET_SECRET?.trim();
  if (!raw) throw new Error('PAYOUT_WALLET_SECRET no está configurado.');
  const bytes = raw.startsWith('[') ? Uint8Array.from(JSON.parse(raw) as number[]) : Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  if (bytes.length !== 64) throw new Error('PAYOUT_WALLET_SECRET debe tener 64 bytes.');
  const signer = await createKeyPairSignerFromBytes(bytes);
  const expected = payoutAddress(env);
  if (expected && signer.address !== expected) throw new Error('PAYOUT_WALLET_SECRET no corresponde a PAYOUT_WALLET_ADDRESS.');
  return signer;
}

type PayoutRow = { id: number; referrer_id: string; wallet: string; amount_lamports: number | string; status: 'pending' | 'sent' | 'failed'; signature: string | null; last_valid_block_height: number | string | null; created_at: string };
export type PayoutSummary = { paid: number; paidLamports: number; failed: number; reconciled: number; skipped: string[]; balanceLamports: number | null; underfunded: boolean };

/** Wallet de destino del referidor: la que usó para operar, si no la vinculada en Privy, si no la de su perfil. */
async function destinationWallet(env: Env, db: Supabase, userId: string, treasury: string | undefined, hot: string): Promise<string | null> {
  const [trade, linked, profile] = await Promise.all([
    db.rest<{ wallet: string }[]>(`trades?select=wallet&user_id=eq.${enc(userId)}&order=created_at.desc&limit=1`).catch(() => []),
    privyLinkedWallets(userId, env),
    db.rest<{ wallet_address: string | null }[]>(`usuarios?select=wallet_address&privy_user_id=eq.${enc(userId)}&limit=1`).catch(() => []),
  ]);
  const traded = trade[0]?.wallet;
  const candidates = linked.length ? [traded && linked.includes(traded) ? traded : linked[0]] : [traded, profile[0]?.wallet_address];
  const found = candidates.find((w): w is string => Boolean(w) && BASE58.test(w as string));
  return found && found !== hot && found !== treasury ? found : null;
}

async function reconcile(env: Env, db: Supabase): Promise<number> {
  const pending = await db.rest<PayoutRow[]>('referral_payouts?select=*&status=eq.pending&order=id.asc&limit=200');
  if (!pending.length) return 0;
  let height: number | null = null;
  let done = 0;
  for (const row of pending) {
    const age = Date.now() - Date.parse(row.created_at);
    if (!row.signature) {
      if (age > 120_000) { await settle(db, row, 'failed', 'Sin firma: nunca se transmitió.'); done++; }
      continue;
    }
    const st = await rpcWithFallback<{ value: ({ confirmationStatus?: string; err?: unknown } | null)[] }>(env, 'getSignatureStatuses', [[row.signature], { searchTransactionHistory: true }]).catch(() => null);
    const s = st?.value?.[0];
    if (s) {
      if (s.err) await settle(db, row, 'failed', `Falló en la red: ${JSON.stringify(s.err).slice(0, 120)}`);
      else if (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized') await settle(db, row, 'sent', null);
      else continue;
      done++;
      continue;
    }
    height ??= (await rpcWithFallback<number>(env, 'getBlockHeight', [{ commitment: 'confirmed' }]).catch(() => null)) ?? -1;
    const last = Number(row.last_valid_block_height ?? 0);
    // Con margen de ~2 min tras expirar el blockhash: ya no puede aterrizar, es seguro darlo por fallido y reintentar.
    if (height > 0 && last > 0 && height > last + 300) { await settle(db, row, 'failed', 'La transacción expiró sin confirmarse.'); done++; }
  }
  return done;
}

/** Cierra un pago pendiente (una sola vez). Si quedó enviado, avisa al referidor. */
async function settle(db: Supabase, row: PayoutRow, status: 'sent' | 'failed', error: string | null): Promise<boolean> {
  const done = await db.rest<unknown[]>(`referral_payouts?id=eq.${row.id}&status=eq.pending`, { method: 'PATCH', prefer: 'return=representation', body: { status, error, confirmed_at: status === 'sent' ? new Date().toISOString() : null } });
  if (status === 'sent' && done.length) {
    await db.rest('notifications', { method: 'POST', prefer: 'return=minimal', body: { user_id: row.referrer_id, kind: 'referral', title: `Recibiste ${sol(Number(row.amount_lamports))} SOL de tus referidos`, body: 'Pago automático de tu parte de las comisiones de trading.' } }).catch(() => undefined);
  }
  return done.length > 0;
}

async function notifyAdmins(env: Env, db: Supabase, title: string, body: string) {
  const admins = (env.ADMIN_PRIVY_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  for (const id of admins) {
    const dup = await db.rest<unknown[]>(`notifications?select=id&user_id=eq.${enc(id)}&kind=eq.system&title=eq.${enc(title)}&created_at=gte.${enc(since)}&limit=1`).catch(() => []);
    if (!dup.length) await db.rest('notifications', { method: 'POST', prefer: 'return=minimal', body: { user_id: id, kind: 'system', title, body } }).catch(() => undefined);
  }
}

export async function runPayouts(env: Env, db: Supabase): Promise<PayoutSummary> {
  const cfg = payoutConfig(env);
  const hot = payoutAddress(env);
  const summary: PayoutSummary = { paid: 0, paidLamports: 0, failed: 0, reconciled: 0, skipped: [], balanceLamports: null, underfunded: false };
  if (!hot || !env.PAYOUT_WALLET_SECRET) { summary.skipped.push('wallet de pagos no configurada'); return summary; }
  const signer = await loadPayoutSigner(env);

  summary.reconciled = await reconcile(env, db);

  const balance = (await rpcWithFallback<{ value: number }>(env, 'getBalance', [hot, { commitment: 'confirmed' }]))?.value ?? 0;
  summary.balanceLamports = balance;
  const since24 = new Date(Date.now() - 24 * 3600_000).toISOString();
  const recent = await db.rest<{ amount_lamports: number | string }[]>(`referral_payouts?select=amount_lamports&status=in.(pending,sent)&created_at=gte.${enc(since24)}&limit=1000`);
  let dayLeft = cfg.maxPerDayLamports - recent.reduce((a, r) => a + Number(r.amount_lamports), 0);
  let runLeft = cfg.maxPerRunLamports;
  let spendable = balance - cfg.reserveLamports;

  const owed = (await owedByReferrer(env, db)).filter((o) => o.owedLamports >= cfg.minLamports);
  const failedRecently = new Set((await db.rest<{ referrer_id: string }[]>(`referral_payouts?select=referrer_id&status=eq.failed&created_at=gte.${enc(new Date(Date.now() - 3600_000).toISOString())}&limit=1000`).catch(() => [])).map((r) => r.referrer_id));
  const totalOwed = owed.reduce((a, o) => a + o.owedLamports, 0);
  const treasury = env.TREASURY_WALLET?.trim();

  for (const o of owed.slice(0, 40)) {
    if (failedRecently.has(o.referrerId)) { summary.skipped.push(`${o.referrerId.slice(-6)}: fallo reciente, reintento en 1 h`); continue; }
    let amount = Math.min(o.owedLamports, runLeft, dayLeft);
    if (amount < cfg.minLamports) { summary.skipped.push('tope por ejecución/día alcanzado'); break; }
    // Paga solo con lo que hay: si no alcanza para todo, paga una parte (lo que falte queda como deuda y se paga luego).
    if (spendable < amount + TX_FEE_LAMPORTS) amount = Math.min(amount, spendable - TX_FEE_LAMPORTS);
    if (amount < cfg.minLamports) { summary.underfunded = true; summary.skipped.push(`${o.referrerId.slice(-6)}: wallet de pagos sin fondos`); continue; }
    const dest = await destinationWallet(env, db, o.referrerId, treasury, hot);
    if (!dest) { summary.skipped.push(`${o.referrerId.slice(-6)}: sin wallet de destino`); continue; }

    // 1) Reservar en el ledger (el índice único impide dos pagos en curso al mismo referidor).
    let row: PayoutRow;
    try {
      row = (await db.rest<PayoutRow[]>('referral_payouts', { method: 'POST', prefer: 'return=representation', body: { referrer_id: o.referrerId, wallet: dest, amount_lamports: amount, status: 'pending' } }))[0];
    } catch { summary.skipped.push(`${o.referrerId.slice(-6)}: ya hay un pago en curso`); continue; }
    try {
      // 2) Armar y firmar; guardar la firma ANTES de transmitir.
      const bh = await latestBlockhash(env);
      const message = pipe(
        createTransactionMessage({ version: 0 }),
        (m) => setTransactionMessageFeePayerSigner(signer, m),
        (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: toBlockhash(bh.blockhash), lastValidBlockHeight: BigInt(bh.lastValidBlockHeight) }, m),
        (m) => appendTransactionMessageInstructions([
          getTransferSolInstruction({ source: signer, destination: address(dest), amount: toLamports(BigInt(amount)) }),
          { programAddress: address(MEMO_PROGRAM), data: new TextEncoder().encode(`cleopad:payout:${row.id}`) },
        ], m),
      );
      const signed = await signTransactionMessageWithSigners(message);
      const signature = getSignatureFromTransaction(signed);
      await db.rest(`referral_payouts?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { signature, last_valid_block_height: bh.lastValidBlockHeight } });
      // 3) Transmitir.
      await rpcWithFallback<string>(env, 'sendTransaction', [getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed', maxRetries: 3 }]);
      spendable -= amount + TX_FEE_LAMPORTS; runLeft -= amount; dayLeft -= amount;
      // 4) Confirmar (si tarda, la conciliación de la próxima ejecución lo cierra).
      const waitMs = Number(env.PAYOUT_CONFIRM_WAIT_MS ?? 20_000); const step = Math.max(100, Math.min(2500, waitMs / 4));
      for (let waited = 0; waited <= waitMs; waited += step) {
        await sleep(step);
        const st = await rpcWithFallback<{ value: ({ confirmationStatus?: string; err?: unknown } | null)[] }>(env, 'getSignatureStatuses', [[signature]]).catch(() => null);
        const s = st?.value?.[0];
        if (s?.err) { await settle(db, row, 'failed', `Falló en la red: ${JSON.stringify(s.err).slice(0, 120)}`); summary.failed++; break; }
        if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) {
          await settle(db, row, 'sent', null);
          summary.paid++; summary.paidLamports += amount;
          break;
        }
      }
    } catch (e) {
      // No se pudo transmitir: la fila queda 'pending' con su firma y la conciliación decide (nunca se paga dos veces).
      console.error('payout error', row.id, e instanceof Error ? e.message : e);
      summary.failed++;
      await db.rest(`referral_payouts?id=eq.${row.id}&status=eq.pending`, { method: 'PATCH', prefer: 'return=minimal', body: { error: (e instanceof Error ? e.message : 'error').slice(0, 200) } }).catch(() => undefined);
    }
  }

  const lowThreshold = Math.max(cfg.reserveLamports * 3, Math.min(totalOwed, 0.5 * LAMPORTS_PER_SOL) + cfg.reserveLamports);
  if (summary.underfunded || (totalOwed > 0 && balance < lowThreshold)) {
    await notifyAdmins(env, db, 'Wallet de pagos con poco saldo', `Envía SOL a ${hot}. Saldo: ${sol(balance)} SOL · pendiente a referidores: ${sol(totalOwed)} SOL.`);
  }
  return summary;
}
