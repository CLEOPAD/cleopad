// Tareas del cron para los lanzamientos DBC (solo las ejecuta workers/cron):
//   1. Sincroniza el estado de cada curva (progreso, precio, graduada) y avisa al creador cuando se llena o se gradúa.
//   2. Cobra SOLA las comisiones del partner SOLO si la wallet cobradora de la config es la wallet de pagos (cuya clave tiene el cron).
//      Si la cobradora es la tesorería (clave que nunca tenemos), no puede firmar: el fundador cobra con un botón en Admin.
//   3. Respaldo de graduación: si el keeper de Meteora no migró una curva completa en 10 min y DBC_AUTO_MIGRATE=1, el cron la migra
//      (la migración no necesita permiso; la paga la wallet de pagos: ≈ rent de las posiciones). Activo por defecto (DBC_AUTO_MIGRATE=0 lo apaga).
//   4. Limpia lanzamientos "pendientes" abandonados (>24 h).
import { Keypair, PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import type { Env } from './env';
import type { Supabase } from './supabase';
import { LAMPORTS_PER_SOL, payoutWalletOf, rpcWithFallback, treasuryOf } from './fees';
import {
  CLAIMS_PER_TX, MIGRATION_GRACE_MS, buildClaimInstructions, buildConfigTransaction, buildMigrationTransactions, buildPartnerMetadataTransaction, clientFor, configAddress, loadConfig, readConfig,
  readPools, verifyConfigOnChain, type PoolView,
} from './dbc';
import { TX_FEE_BUFFER, forwardable, hotTargetLamports } from './split';
import { owedByReferrer, payoutConfig } from './payouts';
import { MEMO_PROGRAM } from './fees';
import { TransactionInstruction } from '@solana/web3.js';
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
  skipped?: string; synced: number; completed: number; graduated: number; claimedLamports: number; claims: number; migrations: number; cleaned: number; errors: string[]; claimable?: number; configCreated?: string; sweptLamports?: number;
};

const hotBalance = async (env: Env, address: string) => (await rpcWithFallback<{ value: number }>(env, 'getBalance', [address, { commitment: 'confirmed' }]))?.value ?? 0;

/** Lo que la wallet de pagos debe conservar: su colchón operativo + lo que debe a referidores. Todo lo demás es de la tesorería. */
export async function keepLamports(env: Env, db: Supabase): Promise<number> {
  const owed = (await owedByReferrer(env, db).catch(() => [])).reduce((a, o) => a + o.owedLamports, 0);
  return Math.max(hotTargetLamports(env), payoutConfig(env).reserveLamports) + owed;
}

const setSetting = (db: Supabase, key: string, value: string) =>
  db.rest('dbc_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: [{ key, value, updated_by: 'cron', updated_at: new Date().toISOString() }] });
const getSetting = async (db: Supabase, key: string) => (await db.rest<{ value: string }[]>(`dbc_settings?select=value&key=eq.${enc(key)}&limit=1`).catch(() => []))[0]?.value ?? null;
const delSetting = (db: Supabase, key: string) => db.rest(`dbc_settings?key=eq.${enc(key)}`, { method: 'DELETE', prefer: 'return=minimal' }).catch(() => undefined);

export type BootstrapResult = { status: 'exists' | 'created' | 'waiting' | 'skipped'; detail?: string; config?: string };

/**
 * Crea SOLA la config DBC de CLEOPAD (una vez): pagador y feeClaimer = wallet de pagos, sobrantes → tesorería. Se guarda en dbc_settings.
 * Necesita que la wallet de pagos tenga ≈0.015 SOL (se rellena sola con las comisiones, ver planSplit). Un candado en dbc_settings evita duplicados
 * si dos ejecuciones del cron coinciden; si una transacción queda sin confirmar, la siguiente ejecución adopta la config si llegó a crearse.
 */
export async function ensureConfig(env: Env, db: Supabase): Promise<BootstrapResult> {
  if (await configAddress(env, db)) return { status: 'exists' };
  const treasury = treasuryOf(env);
  if (!env.PAYOUT_WALLET_SECRET || !treasury) return { status: 'skipped', detail: 'faltan PAYOUT_WALLET_SECRET o TREASURY_WALLET en el cron' };
  const hot = hotKeypair(env);
  const hotAddr = hot.publicKey.toBase58();

  const adopt = async (address: string): Promise<boolean> => {
    const r = await readConfig(env, address);
    if (!r || r.view.feeClaimer !== hotAddr || r.view.leftoverReceiver !== treasury) return false;
    await setSetting(db, 'config', address);
    await delSetting(db, 'config_lock');
    return true;
  };

  const lock = await getSetting(db, 'config_lock');
  if (lock) {
    const [ts, address] = lock.split('|');
    if (address && (await adopt(address))) return { status: 'created', config: address, detail: 'adoptada la config de un intento anterior' };
    if (Date.now() - Date.parse(ts) < 5 * 60_000) return { status: 'waiting', detail: 'otra ejecución está creando la config' };
    await delSetting(db, 'config_lock');
  }
  const need = Math.round(Number(env.DBC_BOOTSTRAP_MIN_SOL ?? '0.015') * LAMPORTS_PER_SOL);
  const balance = await hotBalance(env, hotAddr);
  if (balance < need) return { status: 'waiting', detail: `la wallet de pagos tiene ${(balance / LAMPORTS_PER_SOL).toFixed(4)} SOL y necesita ${(need / LAMPORTS_PER_SOL).toFixed(3)} (se rellena sola con las comisiones)` };

  const got = await db.rest<unknown[]>('dbc_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=representation', body: [{ key: 'config_lock', value: new Date().toISOString(), updated_by: 'cron' }] }).catch(() => []);
  if (!got.length) return { status: 'waiting', detail: 'otra ejecución está creando la config' };
  let config = '';
  try {
    const built = await buildConfigTransaction(env, { admin: hotAddr, claimer: 'payout' });
    config = built.config;
    await setSetting(db, 'config_lock', `${new Date().toISOString()}|${config}`);
    const tx = Transaction.from(Buffer.from(built.transaction, 'base64'));
    tx.partialSign(hot);
    const signature = await simulateSendConfirm(env, tx);
    let ok = false;
    for (let i = 0; i < 4 && !ok; i++) { ok = await adopt(config); if (!ok) await sleep(2000); }
    if (!ok) { await verifyConfigOnChain(env, config, hotAddr); }
    await db.rest('dbc_claims?on_conflict=signature', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ signature, kind: 'config', pools: [], lamports: 0 }] }).catch(() => undefined);
    return { status: 'created', config };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!msg.startsWith('sin confirmar')) await delSetting(db, 'config_lock'); // nunca se envió: se reintenta en la próxima ejecución
    throw new Error(`crear la config DBC: ${msg}`);
  }
}

/** Perfil público de CLEOPAD en Meteora (nombre, web, logo), una vez, firmado por la wallet de pagos. Reintenta como mucho cada hora. */
async function ensurePartnerMetadata(env: Env, db: Supabase, hot: Keypair): Promise<string | null> {
  const state = await getSetting(db, 'partner_metadata');
  if (state === 'done') return null;
  if (state?.startsWith('tried:') && Date.now() - Date.parse(state.slice(6)) < 3600_000) return null;
  if ((await hotBalance(env, hot.publicKey.toBase58())) < 0.02 * LAMPORTS_PER_SOL) return null;
  await setSetting(db, 'partner_metadata', `tried:${new Date().toISOString()}`);
  const built = await buildPartnerMetadataTransaction(env, { admin: hot.publicKey.toBase58() }, db);
  const tx = Transaction.from(Buffer.from(built.transaction, 'base64'));
  tx.partialSign(hot);
  await simulateSendConfirm(env, tx);
  await setSetting(db, 'partner_metadata', 'done');
  return null;
}

/** Manda a la tesorería todo lo que la wallet de pagos tenga por encima de su colchón y de lo adeudado a referidores. */
export async function sweepSurplus(env: Env, db: Supabase): Promise<{ swept: number; signature?: string }> {
  const treasury = treasuryOf(env);
  if (!env.PAYOUT_WALLET_SECRET || !treasury) return { swept: 0 };
  const hot = hotKeypair(env);
  const balance = await hotBalance(env, hot.publicKey.toBase58());
  const keep = await keepLamports(env, db);
  const surplus = balance - keep - TX_FEE_BUFFER;
  const min = Math.round(Number(env.SWEEP_MIN_SOL ?? '0.01') * LAMPORTS_PER_SOL);
  if (surplus < min) return { swept: 0 };
  const { connection } = clientFor(env);
  const bh = await connection.getLatestBlockhash('confirmed');
  const tx = new Transaction();
  tx.feePayer = hot.publicKey; tx.recentBlockhash = bh.blockhash; tx.lastValidBlockHeight = bh.lastValidBlockHeight;
  tx.add(SystemProgram.transfer({ fromPubkey: hot.publicKey, toPubkey: new PublicKey(treasury), lamports: surplus }),
    new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), keys: [], data: Buffer.from('cleopad:sweep') }));
  tx.sign(hot);
  const signature = await simulateSendConfirm(env, tx);
  await db.rest('dbc_claims?on_conflict=signature', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ signature, kind: 'sweep', pools: [], lamports: surplus }] }).catch(() => undefined);
  return { swept: surplus, signature };
}

export async function runDbc(env: Env, db: Supabase): Promise<DbcSummary> {
  const errors: string[] = [];
  let boot: BootstrapResult | null = null;
  try { boot = await ensureConfig(env, db); } catch (e) { errors.push(e instanceof Error ? e.message : String(e)); }
  let out: DbcSummary;
  if (!(await configAddress(env, db)) && boot?.status !== 'created') {
    out = { synced: 0, completed: 0, graduated: 0, claimedLamports: 0, claims: 0, migrations: 0, cleaned: 0, errors, skipped: `la config DBC aún no está creada${boot?.detail ? `: ${boot.detail}` : ''}` };
  } else {
    out = await runDbcLaunches(env, db);
    out.errors.push(...errors);
    if (boot?.status === 'created') out.configCreated = boot.config;
    try { if (env.PAYOUT_WALLET_SECRET && boot?.status === 'exists') await ensurePartnerMetadata(env, db, hotKeypair(env)); } catch (e) { out.errors.push(`perfil de socio: ${e instanceof Error ? e.message : e}`); }
  }
  try { const sw = await sweepSurplus(env, db); if (sw.swept) out.sweptLamports = sw.swept; } catch (e) { out.errors.push(`barrido a tesorería: ${e instanceof Error ? e.message : e}`); }
  return out;
}

async function runDbcLaunches(env: Env, db: Supabase): Promise<DbcSummary> {
  const out: DbcSummary = { synced: 0, completed: 0, graduated: 0, claimedLamports: 0, claims: 0, migrations: 0, cleaned: 0, errors: [] };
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
      const keep = await keepLamports(env, db);
      const claimable = [...views.values()].filter((v) => v.partnerUnclaimedLamports > 0).sort((x, y) => y.partnerUnclaimedLamports - x.partnerUnclaimedLamports);
      const total = claimable.reduce((x, v) => x + v.partnerUnclaimedLamports, 0);
      if (total >= minLamports) {
        const { connection } = clientFor(env);
        // Máx. 2 pools por transacción (3 no caben en 1232 bytes) y hasta 8 pools por ejecución; si un grupo no cupiera, se parte en transacciones de 1.
        const sendGroup = async (group: PoolView[]): Promise<boolean> => {
          const { ixs, tradingLamports } = await buildClaimInstructions(env, { feeClaimer: hot.publicKey.toBase58(), trading: group });
          if (!ixs.length) return true;
          const tx = new Transaction();
          const bh = await connection.getLatestBlockhash('confirmed');
          tx.feePayer = hot.publicKey; tx.recentBlockhash = bh.blockhash; tx.lastValidBlockHeight = bh.lastValidBlockHeight;
          // Lo cobrado va directo a la tesorería, salvo lo necesario para mantener el colchón de la wallet de pagos y lo adeudado a referidores.
          const send = forwardable(await hotBalance(env, hot.publicKey.toBase58()), tradingLamports, keep);
          tx.add(...ixs); if (send > 0) tx.add(SystemProgram.transfer({ fromPubkey: hot.publicKey, toPubkey: new PublicKey(treasury), lamports: send }));
          tx.sign(hot);
          try { tx.serialize(); } catch (e) {
            if (group.length > 1 && /too large/i.test(String(e))) { for (const g of group) if (!(await sendGroup([g]))) return false; return true; }
            throw e;
          }
          try {
            const signature = await simulateSendConfirm(env, tx);
            await db.rest('dbc_claims?on_conflict=signature', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ signature, kind: 'auto', pools: group.map((g) => g.pool), lamports: tradingLamports }] });
            out.claimedLamports += tradingLamports; out.claims++;
            return true;
          } catch (e) { out.errors.push(`cobro: ${e instanceof Error ? e.message : e}`); return false; }
        };
        for (let i = 0; i < claimable.length && i < 8; i += CLAIMS_PER_TX) { if (!(await sendGroup(claimable.slice(i, i + CLAIMS_PER_TX)))) break; }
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
          const creationTotal = Math.floor(cfg.poolCreationFeeLamports * 0.9) * pending.length;
          const sendCreation = forwardable(await hotBalance(env, hot.publicKey.toBase58()), creationTotal, await keepLamports(env, db));
          tx.add(...ixs); if (sendCreation > 0) tx.add(SystemProgram.transfer({ fromPubkey: hot.publicKey, toPubkey: new PublicKey(treasury), lamports: sendCreation }));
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
  if (env.DBC_AUTO_MIGRATE !== '0' && env.PAYOUT_WALLET_SECRET) {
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
