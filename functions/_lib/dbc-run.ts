// Tareas del cron para los lanzamientos DBC (solo las ejecuta workers/cron):
//   1. Sincroniza el estado de cada curva (progreso, precio, graduada) y avisa al creador cuando se llena o se gradúa.
//   2. Cobra SOLA las comisiones del partner SOLO si la wallet cobradora de la config es la wallet de pagos (cuya clave tiene el cron).
//      Si la cobradora es la tesorería (clave que nunca tenemos), no puede firmar: el fundador cobra con un botón en Admin.
//   3. Respaldo de graduación: si el keeper de Meteora no migró una curva completa en 10 min y DBC_AUTO_MIGRATE=1, el cron la migra
//      (la migración no necesita permiso; la paga la wallet de pagos: ≈ rent de las posiciones).
//   4. Limpia lanzamientos "pendientes" abandonados (>24 h).
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import type { Env } from './env';
import type { Supabase } from './supabase';
import { LAMPORTS_PER_SOL, payoutWalletOf, rpcWithFallback, treasuryOf } from './fees';
import {
  MIGRATION_GRACE_MS, buildClaimInstructions, buildMigrationTransactions, clientFor, configAddress, loadConfig, readPools, type PoolView,
} from './dbc';
import { type LaunchRow } from './routes-dbc';

const enc = encodeURIComponent;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const COLS = 'id,user_id,wallet,mint,pool,config,name,symbol,description,image_url,metadata_uri,twitter,telegram,website,dev_buy_lamports,status,created_at,confirmed_at,creation_fee_claimed,quote_reserve_lamports,threshold_lamports,curve_complete,migrated,completed_at,migrated_at,price_sol,market_cap_sol,partner_unclaimed_lamports,creator_unclaimed_lamports';

export function hotKeypair(env: Env): Keypair {
  const raw = env.PAYOUT_WALLET_SECRET?.trim();
  if (!raw) throw new Error('PAYOUT_WALLET_SECRET no está configurado.');
  const bytes = raw.startsWith('[') ? Uint8Array.from(JSON.parse(raw) as number[]) : Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
  if (bytes.length !== 64) throw new Error('PAYOUT_WALLET_SECRET debe tener 64 bytes.');
  const kp = Keypair.fromSecretKey(bytes);
  const expected = payoutWalletOf(env);
  if (expected && kp.publicKey.toBase58() !== expected) throw new Error('PAYOUT_WALLET_SECRET no corresponde a PAYOUT_WALLET_ADDRESS.');
  return kp;
}

/** Simula, envía y espera la confirmación. Devuelve la firma o lanza con el motivo. */
async function simulateSendConfirm(env: Env, tx: Transaction): Promise<string> {
  const raw = tx.serialize();
  const b64 = Buffer.from(raw).toString('base64');
  const sim = await rpcWithFallback<{ value?: { err: unknown; logs?: string[] } }>(env, 'simulateTransaction', [b64, { encoding: 'base64', commitment: 'confirmed', sigVerify: true }]);
  if (sim?.value?.err) throw new Error(`la simulación falló: ${JSON.stringify(sim.value.err)} ${(sim.value.logs ?? []).slice(-2).join(' | ').slice(0, 160)}`);
  const signature = await rpcWithFallback<string>(env, 'sendTransaction', [b64, { encoding: 'base64', skipPreflight: true, maxRetries: 3 }]);
  if (!signature) throw new Error('no se pudo enviar la transacción');
  for (let i = 0; i < 12; i++) {
    await sleep(2500);
    const st = await rpcWithFallback<{ value?: ({ confirmationStatus?: string; err: unknown } | null)[] }>(env, 'getSignatureStatuses', [[signature]]).catch(() => null);
    const s = st?.value?.[0];
    if (s?.err) throw new Error(`la transacción falló en la red: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) return signature;
  }
  throw new Error(`sin confirmar todavía (${signature}); se reconcilia en la siguiente ejecución`);
}

async function notify(db: Supabase, userId: string, title: string, body: string, mint: string) {
  await db.rest('notifications', { method: 'POST', prefer: 'return=minimal', body: { user_id: userId, kind: 'launch', title, body, mint } }).catch((e) => console.error('notify', e instanceof Error ? e.message : e));
}

export type DbcSummary = {
  skipped?: string; synced: number; completed: number; graduated: number; claimedLamports: number; claims: number; migrations: number; cleaned: number; errors: string[]; claimable?: number;
};

export async function runDbc(env: Env, db: Supabase): Promise<DbcSummary> {
  const out: DbcSummary = { synced: 0, completed: 0, graduated: 0, claimedLamports: 0, claims: 0, migrations: 0, cleaned: 0, errors: [] };
  if (!(await configAddress(env, db))) return { ...out, skipped: 'la config DBC aún no está creada' };
  const cfg = await loadConfig(env, db);

  // 4) limpieza
  await db.rest(`dbc_launches?status=eq.pending&created_at=lt.${enc(new Date(Date.now() - 24 * 3600_000).toISOString())}`, { method: 'DELETE', prefer: 'return=minimal' }).then(() => { out.cleaned++; }).catch(() => undefined);

  // 1) sincronización
  const rows = await db.rest<LaunchRow[]>(`dbc_launches?select=${COLS}&status=eq.live&migrated=eq.false&order=created_at.desc&limit=200`);
  if (!rows.length) return out;
  const views = await readPools(env, db, rows.map((r) => r.pool));
  const now = new Date().toISOString();
  const touched: LaunchRow[] = [];
  for (const r of rows) {
    const v = views.get(r.pool);
    if (!v) continue;
    const patch: Record<string, unknown> = {
      quote_reserve_lamports: v.quoteReserveLamports, threshold_lamports: v.thresholdLamports, price_sol: v.priceSol, market_cap_sol: v.marketCapSol,
      partner_unclaimed_lamports: v.partnerUnclaimedLamports, creator_unclaimed_lamports: v.creatorUnclaimedLamports, curve_complete: v.curveComplete, synced_at: now,
    };
    if (v.curveComplete && !r.curve_complete) { patch.completed_at = now; out.completed++; await notify(db, r.user_id, `🔥 $${r.symbol} llenó la curva`, 'Tu moneda alcanzó la meta y se está graduando a DAMM v2.', r.mint); }
    if (v.migrated) { patch.migrated = true; patch.migrated_at = now; out.graduated++; await notify(db, r.user_id, `🎓 $${r.symbol} se graduó`, 'Ya tiene su pool en DAMM v2 con la liquidez bloqueada para siempre.', r.mint); }
    await db.rest(`dbc_launches?id=eq.${r.id}`, { method: 'PATCH', prefer: 'return=minimal', body: patch }).catch((e) => out.errors.push(`sync ${r.symbol}: ${e instanceof Error ? e.message : e}`));
    out.synced++;
    touched.push({ ...r, ...(patch as Partial<LaunchRow>) } as LaunchRow);
  }
  out.claimable = [...views.values()].reduce((x, v) => x + v.partnerUnclaimedLamports, 0);

  // 2) cobro automático (solo si la cobradora es la wallet de pagos)
  const hotAddr = payoutWalletOf(env);
  const treasury = treasuryOf(env);
  if (cfg.feeClaimer === hotAddr && env.PAYOUT_WALLET_SECRET && treasury) {
    try {
      const hot = hotKeypair(env);
      const minLamports = Math.round(Number(env.DBC_AUTO_CLAIM_MIN_SOL ?? '0.02') * LAMPORTS_PER_SOL);
      const claimable = [...views.values()].filter((v) => v.partnerUnclaimedLamports > 0).sort((x, y) => y.partnerUnclaimedLamports - x.partnerUnclaimedLamports);
      const total = claimable.reduce((x, v) => x + v.partnerUnclaimedLamports, 0);
      if (total >= minLamports) {
        const { connection } = clientFor(env);
        for (let i = 0; i < claimable.length && i < 9; i += 3) {
          const group = claimable.slice(i, i + 3);
          const { ixs, tradingLamports } = await buildClaimInstructions(env, { feeClaimer: hot.publicKey.toBase58(), trading: group });
          if (!ixs.length) continue;
          const tx = new Transaction();
          const bh = await connection.getLatestBlockhash('confirmed');
          tx.feePayer = hot.publicKey; tx.recentBlockhash = bh.blockhash; tx.lastValidBlockHeight = bh.lastValidBlockHeight;
          tx.add(...ixs, SystemProgram.transfer({ fromPubkey: hot.publicKey, toPubkey: new PublicKey(treasury), lamports: tradingLamports })); // lo cobrado va directo a la tesorería
          tx.sign(hot);
          try {
            const signature = await simulateSendConfirm(env, tx);
            await db.rest('dbc_claims?on_conflict=signature', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ signature, kind: 'auto', pools: group.map((g) => g.pool), lamports: tradingLamports }] });
            out.claimedLamports += tradingLamports; out.claims++;
          } catch (e) { out.errors.push(`cobro: ${e instanceof Error ? e.message : e}`); break; }
        }
      }
      // tarifa de creación on-chain (una vez por pool): 90 % para el partner
      if (cfg.poolCreationFeeLamports > 0) {
        const pending = touched.filter((r) => !r.creation_fee_claimed).slice(0, 4);
        if (pending.length) {
          const { connection } = clientFor(env);
          const { ixs } = await buildClaimInstructions(env, { feeClaimer: hot.publicKey.toBase58(), creation: pending.map((r) => r.pool) });
          const tx = new Transaction();
          const bh = await connection.getLatestBlockhash('confirmed');
          tx.feePayer = hot.publicKey; tx.recentBlockhash = bh.blockhash; tx.lastValidBlockHeight = bh.lastValidBlockHeight;
          tx.add(...ixs, SystemProgram.transfer({ fromPubkey: hot.publicKey, toPubkey: new PublicKey(treasury), lamports: Math.floor(cfg.poolCreationFeeLamports * 0.9) * pending.length }));
          tx.sign(hot);
          try {
            const signature = await simulateSendConfirm(env, tx);
            await db.rest('dbc_claims?on_conflict=signature', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ signature, kind: 'auto', pools: pending.map((r) => r.pool), lamports: 0 }] });
            await db.rest(`dbc_launches?id=in.(${pending.map((r) => r.id).join(',')})`, { method: 'PATCH', prefer: 'return=minimal', body: { creation_fee_claimed: true } });
            out.claims++;
          } catch (e) { out.errors.push(`tarifa de creación: ${e instanceof Error ? e.message : e}`); }
        }
      }
    } catch (e) { out.errors.push(`cobro automático: ${e instanceof Error ? e.message : e}`); }
  }

  // 3) respaldo de graduación
  if (env.DBC_AUTO_MIGRATE === '1' && env.PAYOUT_WALLET_SECRET) {
    const stuck = touched.filter((r) => r.curve_complete && !r.migrated && r.completed_at && Date.now() - Date.parse(r.completed_at) > MIGRATION_GRACE_MS
      && (!(r as unknown as { migration_attempted_at?: string | null }).migration_attempted_at || Date.now() - Date.parse((r as unknown as { migration_attempted_at: string }).migration_attempted_at) > 30 * 60_000)).slice(0, 1);
    for (const r of stuck) {
      try {
        const hot = hotKeypair(env);
        const bal = (await rpcWithFallback<{ value: number }>(env, 'getBalance', [hot.publicKey.toBase58(), { commitment: 'confirmed' }]))?.value ?? 0;
        if (bal < 0.1 * LAMPORTS_PER_SOL) { out.errors.push(`migración de ${r.symbol}: la wallet de pagos tiene menos de 0.1 SOL`); continue; }
        await db.rest(`dbc_launches?id=eq.${r.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { migration_attempted_at: new Date().toISOString() } });
        const built = await buildMigrationTransactions(env, { payer: hot.publicKey.toBase58(), pool: r.pool });
        const tx = Transaction.from(Buffer.from(built.transaction, 'base64'));
        tx.partialSign(hot);
        const signature = await simulateSendConfirm(env, tx);
        await db.rest('dbc_claims?on_conflict=signature', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ signature, kind: 'migration', pools: [r.pool], lamports: 0 }] });
        out.migrations++;
      } catch (e) { out.errors.push(`migración de ${r.symbol}: ${e instanceof Error ? e.message : e}`); }
    }
  }
  return out;
}

export type { PoolView };
