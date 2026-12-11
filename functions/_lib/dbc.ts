// Lanzamientos REALES en la blockchain con Meteora Dynamic Bonding Curve (DBC), vía el SDK oficial
// (@meteora-ag/dynamic-bonding-curve-sdk v2, programa dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN).
//
// Modelo: CLEOPAD es un "partner" de Meteora. Una config DBC (creada UNA vez por el fundador) define la curva, las comisiones y
// la migración. Cada moneda es un pool nuevo de esa config. Todo lo que arma el servidor se firma en el teléfono del usuario;
// el servidor nunca guarda claves (la clave del mint se genera, firma la transacción y se descarta).
import BN from 'bn.js';
import { ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import {
  ActivationType, BaseFeeMode, CollectFeeMode, DynamicBondingCurveClient, MigrationFeeOption, MigrationOption, SwapMode, TokenAuthorityOption,
  TokenDecimal, TokenType, buildCurve, deriveDbcPoolAddress, getPriceFromSqrtPrice,
} from '@meteora-ag/dynamic-bonding-curve-sdk';
import { HttpError, type Env } from './env';
import { endpoints, MEMO_PROGRAM, LAMPORTS_PER_SOL, payoutWalletOf, requireTreasury, treasuryOf } from './fees';
import { feePlan } from './split';
import { referralShareBps, swapFeeBps } from './jupiter';
import { cached } from './cache';
import type { Supabase } from './supabase';

export const DBC_PROGRAM = 'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN';
export const WSOL = NATIVE_MINT.toBase58();
const TOKEN_DECIMALS = 6;
export const MAX_TX_BYTES = 1232;
/** Si Meteora no migró una curva completa en este tiempo, el cron puede hacerlo (si DBC_AUTO_MIGRATE=1 y hay SOL). */
export const MIGRATION_GRACE_MS = 10 * 60_000;

// ───────── Ajustes de la curva (se leen al CREAR la config; después la config on-chain es inmutable) ─────────
const num = (raw: string | undefined, d: number, lo: number, hi: number) => { const v = raw === undefined || raw.trim() === '' ? NaN : Number(raw); return Number.isFinite(v) && v >= lo && v <= hi ? v : d; };
const int = (raw: string | undefined, d: number, lo: number, hi: number) => Math.round(num(raw, d, lo, hi));

export type CurveSettings = { migrationSol: number; pctOnMigration: number; startFeeBps: number; endFeeBps: number; creatorFeePct: number; poolCreationFeeSol: number; supply: number };
export function curveSettings(env: Env): CurveSettings {
  const startFeeBps = int(env.DBC_START_FEE_BPS, 500, 25, 5000);
  return {
    migrationSol: num(env.DBC_MIGRATION_SOL, 85, 10, 1000),
    pctOnMigration: num(env.DBC_PCT_ON_MIGRATION, 20.7, 5, 50),
    startFeeBps,
    endFeeBps: Math.min(startFeeBps, int(env.DBC_END_FEE_BPS, 150, 25, 500)),
    creatorFeePct: int(env.DBC_CREATOR_FEE_PCT, 30, 0, 100),
    poolCreationFeeSol: num(env.DBC_POOL_CREATION_FEE_SOL, 0.01, 0.001, 1),
    supply: 1_000_000_000,
  };
}

/** Curva estilo Pump.fun: 1 000 000 000 de tokens (6 decimales), mcap inicial ≈ 28 SOL, graduación al reunir `migrationSol` SOL,
 *  comisión anti-sniper que baja de `startFeeBps` a `endFeeBps` en 150 s, parte del creador, y TODA la liquidez bloqueada para siempre
 *  (50 % CLEOPAD / 50 % creador: ambos siguen ganando comisiones del pool DAMM v2, nadie puede retirar la liquidez = sin rug de LP). */
export function buildCurveConfig(s: CurveSettings) {
  return buildCurve({
    token: { tokenType: TokenType.SPLToken, tokenBaseDecimal: TokenDecimal.SIX, tokenQuoteDecimal: TokenDecimal.NINE, tokenAuthorityOption: TokenAuthorityOption.Immutable, totalTokenSupply: s.supply, leftover: 0 },
    fee: {
      baseFeeParams: { baseFeeMode: BaseFeeMode.FeeSchedulerExponential, feeSchedulerParam: { startingFeeBps: s.startFeeBps, endingFeeBps: s.endFeeBps, numberOfPeriod: 30, totalDuration: 150 } },
      dynamicFeeEnabled: false, collectFeeMode: CollectFeeMode.QuoteToken, creatorTradingFeePercentage: s.creatorFeePct, poolCreationFee: s.poolCreationFeeSol, enableFirstSwapWithMinFee: false,
    },
    migration: { migrationOption: MigrationOption.MET_DAMM_V2, migrationFeeOption: MigrationFeeOption.FixedBps100, migrationFee: { feePercentage: 0, creatorFeePercentage: 0 } },
    liquidityDistribution: { partnerPermanentLockedLiquidityPercentage: 50, partnerLiquidityPercentage: 0, creatorPermanentLockedLiquidityPercentage: 50, creatorLiquidityPercentage: 0 },
    lockedVesting: { totalLockedVestingAmount: 0, numberOfVestingPeriod: 0, cliffUnlockAmount: 0, totalVestingDuration: 0, cliffDurationFromMigrationTime: 0 },
    activationType: ActivationType.Timestamp,
    percentageSupplyOnMigration: s.pctOnMigration,
    migrationQuoteThreshold: s.migrationSol,
  });
}

// ───────── Conexión y cliente (con RPC de respaldo) ─────────
function fallbackFetch(env: Env): typeof fetch {
  const urls = [...new Set(endpoints(env))];
  return (async (_input: RequestInfo | URL, init?: RequestInit) => {
    let last: unknown = new Error('sin RPC');
    // Dos vueltas: los RPC públicos limitan por ráfagas (429) a las IP de Cloudflare; una pausa corta suele bastar.
    for (const [n, url] of [...urls, ...urls].entries()) {
      if (n === urls.length) await new Promise((r) => setTimeout(r, 700));
      try {
        const r = await fetch(url, { ...init, signal: AbortSignal.timeout(8_000) });
        // 401/403: algunos RPC públicos bloquean las IP de Cloudflare → se prueba el siguiente (antes se devolvía y rompía la curva).
        if (r.status === 401 || r.status === 403 || r.status === 429 || r.status >= 500) { last = new Error(`RPC HTTP ${r.status}`); console.error('dbc rpc', new URL(url).host, r.status); continue; }
        return r;
      } catch (e) { last = e; console.error('dbc rpc', new URL(url).host, e instanceof Error ? e.message : e); }
    }
    throw last;
  }) as typeof fetch;
}
export function connectionFor(env: Env): Connection {
  return new Connection(endpoints(env)[0], { commitment: 'confirmed', fetch: fallbackFetch(env), disableRetryOnRateLimit: true });
}
export function clientFor(env: Env, connection = connectionFor(env)) {
  return { connection, client: new DynamicBondingCurveClient(connection, 'confirmed') };
}

const pk = (a: string) => { try { return new PublicKey(a); } catch { throw new HttpError(400, 'Dirección no válida.'); } };
const solToLamports = (sol: number) => Math.round(sol * LAMPORTS_PER_SOL);

// ───────── Config guardada (env DBC_CONFIG manda; si no, la tabla dbc_settings) ─────────
class NoConfig extends Error {}
export async function configAddress(env: Env, db: Supabase | null): Promise<string | null> {
  const fromEnv = env.DBC_CONFIG?.trim();
  if (fromEnv) return fromEnv;
  if (env.SOLANA_CLUSTER === 'devnet') return null; // devnet nunca usa la config de mainnet guardada en Supabase
  if (!db) return null;
  // Solo se cachea cuando existe: así, apenas el cron crea la config, "Lanzar" se activa sin esperar a que caduque una caché negativa.
  try {
    return await cached('dbc:config-address', 30, async () => {
      const v = (await db.rest<{ value: string }[]>('dbc_settings?select=value&key=eq.config&limit=1'))[0]?.value;
      if (!v) throw new NoConfig();
      return v;
    });
  } catch { return null; }
}
export async function requireConfig(env: Env, db: Supabase | null): Promise<string> {
  const c = await configAddress(env, db);
  if (!c && env.SOLANA_CLUSTER === 'devnet') throw new HttpError(503, 'Devnet: la config DBC de pruebas aún no está activa.');
  if (!c) throw new HttpError(503, 'Estamos activando los lanzamientos (se configuran solos en unos minutos). Vuelve a intentarlo en un rato.');
  return c;
}

type PoolConfigState = NonNullable<Awaited<ReturnType<DynamicBondingCurveClient['state']['getPoolConfig']>>>;
const bn = (v: unknown) => new BN(String(v ?? 0));
const lam = (v: unknown) => Number(bn(v).toString());

export type ConfigView = { address: string; feeClaimer: string; leftoverReceiver: string; quoteMint: string; thresholdLamports: number; decimals: number; totalSupply: number; poolCreationFeeLamports: number; creatorFeePct: number; migrationOption: number };
const viewConfig = (address: string, c: PoolConfigState): ConfigView => ({
  address, feeClaimer: c.feeClaimer.toBase58(), leftoverReceiver: c.leftoverReceiver.toBase58(), quoteMint: c.quoteMint.toBase58(),
  thresholdLamports: lam(c.migrationQuoteThreshold), decimals: c.tokenDecimal, totalSupply: lam(c.preMigrationTokenSupply) / 10 ** c.tokenDecimal,
  poolCreationFeeLamports: lam(c.poolCreationFee), creatorFeePct: c.creatorTradingFeePercentage, migrationOption: c.migrationOption,
});

export async function readConfig(env: Env, address: string): Promise<{ view: ConfigView; state: PoolConfigState } | null> {
  const { client } = clientFor(env);
  const state = await client.state.getPoolConfig(address).catch((e) => { console.error('readConfig', e instanceof Error ? e.message : e); return null; });
  return state ? { view: viewConfig(address, state), state } : null;
}
/** Config de CLEOPAD ya validada on-chain (dueño = programa DBC, quote = SOL). Cache de 5 min. */
export async function loadConfig(env: Env, db: Supabase | null): Promise<ConfigView> {
  const address = await requireConfig(env, db);
  return cached(`dbc:config:${address}`, 300, async () => {
    const r = await readConfig(env, address);
    if (!r) throw new HttpError(503, 'La config DBC configurada no existe on-chain todavía.');
    if (r.view.quoteMint !== WSOL) throw new HttpError(503, 'La config DBC no usa SOL como moneda de cotización.');
    return r.view;
  });
}

// ───────── Utilidades de transacciones ─────────
const memoIx = (text: string) => new TransactionInstruction({ programId: new PublicKey(MEMO_PROGRAM), keys: [], data: Buffer.from(text) });

async function assemble(connection: Connection, feePayer: PublicKey, ixs: TransactionInstruction[], signers: Keypair[], opts: { units?: number; priorityMicroLamports?: number } = {}) {
  const tx = new Transaction();
  const budget = [ComputeBudgetProgram.setComputeUnitLimit({ units: opts.units ?? 400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: opts.priorityMicroLamports ?? 50_000 })];
  const bh = await connection.getLatestBlockhash('confirmed');
  tx.feePayer = feePayer; tx.recentBlockhash = bh.blockhash; tx.lastValidBlockHeight = bh.lastValidBlockHeight;
  tx.add(...budget, ...ixs.filter((ix) => ix.programId.toBase58() !== ComputeBudgetProgram.programId.toBase58()));
  if (signers.length) tx.partialSign(...signers);
  const raw = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
  if (raw.length > MAX_TX_BYTES) throw new HttpError(400, 'La transacción es demasiado grande para Solana. Prueba con menos opciones.');
  return { transaction: Buffer.from(raw).toString('base64'), bytes: raw.length, lastValidBlockHeight: bh.lastValidBlockHeight };
}

/** Transferencias de la comisión de la plataforma, repartidas (referidos → wallet de pagos, resto → tesorería) respetando la renta mínima. */
async function feeTransfers(env: Env, db: Supabase | null, userId: string | null, payer: PublicKey, lamports: number) {
  if (lamports <= 0) return { ixs: [] as TransactionInstruction[], plan: null };
  requireTreasury(env);
  const plan = await feePlan(env, db, userId, lamports, referralShareBps(env));
  return { ixs: plan.transfers.map((t) => SystemProgram.transfer({ fromPubkey: payer, toPubkey: new PublicKey(t.to), lamports: t.lamports })), plan };
}

// ───────── Admin: crear la config de CLEOPAD (una sola vez) ─────────
export type ClaimerChoice = 'treasury' | 'payout';
export function claimerAddress(env: Env, choice: ClaimerChoice): string {
  const a = choice === 'payout' ? payoutWalletOf(env) : treasuryOf(env);
  if (!a) throw new HttpError(503, choice === 'payout' ? 'Falta PAYOUT_WALLET_ADDRESS.' : 'Falta TREASURY_WALLET.');
  return a;
}

export async function buildConfigTransaction(env: Env, p: { admin: string; claimer: ClaimerChoice }) {
  const feeClaimer = pk(claimerAddress(env, p.claimer));
  const leftover = pk(requireTreasury(env));
  const admin = pk(p.admin);
  const settings = curveSettings(env);
  const curve = buildCurveConfig(settings);
  const { client, connection } = clientFor(env);
  const configKp = Keypair.generate();
  const tx = await client.partner.createConfig2({ ...curve, config: configKp.publicKey, feeClaimer, leftoverReceiver: leftover, payer: admin, quoteMint: NATIVE_MINT });
  const built = await assemble(connection, admin, tx.instructions, [configKp], { units: 300_000 });
  return { ...built, config: configKp.publicKey.toBase58(), feeClaimer: feeClaimer.toBase58(), settings };
}

/** Perfil público de CLEOPAD como "partner" en Meteora (nombre, web, logo). Lo firman pagador Y feeClaimer (si son la misma wallet, un solo toque). */
export async function buildPartnerMetadataTransaction(env: Env, p: { admin: string }, db: Supabase | null) {
  const cfg = await loadConfig(env, db);
  const site = siteUrl(env);
  const { client, connection } = clientFor(env);
  const tx = await client.partner.createPartnerMetadata({ name: 'CLEOPAD', website: site, logo: `${site}/pwa-512.png`, feeClaimer: pk(cfg.feeClaimer), payer: pk(p.admin) });
  return { ...(await assemble(connection, pk(p.admin), tx.instructions, [], { units: 120_000 })), feeClaimer: cfg.feeClaimer };
}

export const siteUrl = (env: Env) => (env.SITE_URL?.trim() || 'https://cleopad.pages.dev').replace(/\/$/, '');

/** Tras firmar: comprueba on-chain que la config existe, es de CLEOPAD y tiene lo esperado; devuelve sus datos para guardarlos. */
export async function verifyConfigOnChain(env: Env, address: string, expectClaimer: string) {
  const r = await readConfig(env, address);
  if (!r) throw new HttpError(409, 'La config todavía no aparece en Solana. Espera unos segundos y reintenta.');
  if (r.view.quoteMint !== WSOL) throw new HttpError(400, 'La config no usa SOL como cotización.');
  if (r.view.feeClaimer !== expectClaimer) throw new HttpError(400, 'La config no tiene la wallet esperada como cobradora de comisiones.');
  if (r.view.leftoverReceiver !== treasuryOf(env)) throw new HttpError(400, 'La config no envía los sobrantes a la tesorería.');
  return r.view;
}

// ───────── Vista de un pool (progreso, precio, estado) ─────────
type PoolState = NonNullable<Awaited<ReturnType<DynamicBondingCurveClient['state']['getPool']>>>['poolState'];
export type PoolView = {
  pool: string; mint: string; config: string; creator: string;
  quoteReserveLamports: number; thresholdLamports: number; progress: number; curveComplete: boolean; migrated: boolean; migrationProgress: number;
  priceSol: number; marketCapSol: number; finishedAt: number | null;
  partnerUnclaimedLamports: number; creatorUnclaimedLamports: number; totalTradingFeeLamports: number;
};

export function viewPool(address: string, s: PoolState, cfg: ConfigView): PoolView {
  const reserve = lam(s.quoteReserve);
  const threshold = cfg.thresholdLamports;
  const priceSol = Number(getPriceFromSqrtPrice(s.sqrtPrice, cfg.decimals, 9).toString());
  const finished = Number(bn(s.finishCurveTimestamp).toString());
  const migrated = s.isMigrated === 1;
  return {
    pool: address, mint: s.baseMint.toBase58(), config: s.config.toBase58(), creator: s.creator.toBase58(),
    quoteReserveLamports: reserve, thresholdLamports: threshold, progress: migrated ? 1 : Math.min(1, threshold > 0 ? reserve / threshold : 0),
    curveComplete: migrated || reserve >= threshold || finished > 0, migrated, migrationProgress: s.migrationProgress,
    priceSol, marketCapSol: priceSol * cfg.totalSupply, finishedAt: finished > 0 ? finished * 1000 : null,
    partnerUnclaimedLamports: lam(s.partnerQuoteFee), creatorUnclaimedLamports: lam(s.creatorQuoteFee), totalTradingFeeLamports: lam(s.metrics.totalTradingQuoteFee),
  };
}

/** Lee varios pools de una vez (una sola llamada RPC). */
export async function readPools(env: Env, db: Supabase | null, pools: string[]): Promise<Map<string, PoolView>> {
  const out = new Map<string, PoolView>();
  if (pools.length === 0) return out;
  const cfg = await loadConfig(env, db);
  const { client, connection } = clientFor(env);
  for (let i = 0; i < pools.length; i += 90) {
    const slice = pools.slice(i, i + 90);
    const infos = await connection.getMultipleAccountsInfo(slice.map(pk), 'confirmed');
    infos.forEach((info, j) => {
      if (!info || info.owner.toBase58() !== DBC_PROGRAM) return;
      try {
        const state = (client.program.coder.accounts.decode('virtualPool', info.data) as { poolState: PoolState }).poolState;
        out.set(slice[j], viewPool(slice[j], state, cfg));
      } catch { /* no es un VirtualPool */ }
    });
  }
  return out;
}

/** ¿Este mint nació de la config de CLEOPAD? Se deriva la dirección del pool y se mira si existe (no depende de nuestra base de datos). */
const NO_POOL = new Map<string, number>(); // mint → hasta cuándo se recuerda que NO es de CLEOPAD (3 s: una moneda recién lanzada debe verse enseguida)
class NoPool extends Error {}
export async function poolOfMint(env: Env, db: Supabase | null, mint: string): Promise<PoolView | null> {
  const configAddr = await configAddress(env, db);
  if (!configAddr) return null;
  if ((NO_POOL.get(mint) ?? 0) > Date.now()) return null;
  try {
    return await cached(`dbc:pool-of:${mint}`, 15, async () => {
      const pool = deriveDbcPoolAddress(NATIVE_MINT, pk(mint), pk(configAddr)).toBase58();
      const views = await readPools(env, db, [pool]);
      const v = views.get(pool) ?? null;
      if (!v || v.config !== configAddr) throw new NoPool();
      return v;
    });
  } catch (e) {
    if (!(e instanceof NoPool)) throw e;
    if (NO_POOL.size > 500) NO_POOL.clear();
    NO_POOL.set(mint, Date.now() + 3000);
    return null;
  }
}

// ───────── Lanzar una moneda ─────────
export const launchFeeLamports = (env: Env) => { const sol = num(env.FEE_DBC_LAUNCH_SOL, 0.01, 0.01, 10); return solToLamports(sol); };
export const maxDevBuyLamports = (env: Env) => solToLamports(num(env.DBC_MAX_DEV_BUY_SOL, 5, 0, 100));
export const launchMemo = (mint: string, userHash: string) => `cleopad:launch:dbc:${mint}:${userHash}`;

export async function buildLaunchTransaction(env: Env, db: Supabase | null, p: { wallet: string; userId: string; userHash: string; name: string; symbol: string; uri: string; devBuyLamports: number }) {
  const cfg = await loadConfig(env, db);
  const wallet = pk(p.wallet);
  const { client, connection } = clientFor(env);
  const baseMint = Keypair.generate();
  const createPoolParam = { baseMint: baseMint.publicKey, config: pk(cfg.address), name: p.name, symbol: p.symbol, uri: p.uri, payer: wallet, poolCreator: wallet };
  const pool = deriveDbcPoolAddress(NATIVE_MINT, baseMint.publicKey, pk(cfg.address));
  const tx = p.devBuyLamports > 0
    ? await client.creator.createPoolWithFirstBuy({ createPoolParam, firstBuyParam: { buyer: wallet, buyAmount: new BN(p.devBuyLamports), minimumAmountOut: new BN(0), referralTokenAccount: null } })
    : await client.creator.createPool(createPoolParam);

  // Comisión de CLEOPAD: por defecto 0 (FEE_DBC_LAUNCH_SOL = tarifa on-chain de la curva). Si FEE_DBC_LAUNCH_SOL es mayor, el resto es recorte de la app + comisión de swap del dev buy.
  const appLaunch = Math.max(0, launchFeeLamports(env) - cfg.poolCreationFeeLamports);
  const devBuyFee = Math.floor((p.devBuyLamports * swapFeeBps(env)) / 10_000);
  const appFee = appLaunch + devBuyFee;
  const fee = await feeTransfers(env, db, p.userId, wallet, appFee);
  const ixs = [...tx.instructions, ...fee.ixs, memoIx(launchMemo(baseMint.publicKey.toBase58(), p.userHash))];
  const built = await assemble(connection, wallet, ixs, [baseMint], { units: 500_000 });
  return {
    ...built, mint: baseMint.publicKey.toBase58(), pool: pool.toBase58(), config: cfg.address,
    costs: { appFeeLamports: appFee, appLaunchLamports: appLaunch, devBuyFeeLamports: devBuyFee, onchainCreationFeeLamports: cfg.poolCreationFeeLamports, devBuyLamports: p.devBuyLamports, split: fee.plan ? { treasuryLamports: fee.plan.treasuryLamports, payoutLamports: fee.plan.payoutLamports } : null },
  };
}

// ───────── Operar en la curva (antes de graduarse) ─────────
export type DbcQuote = { inAmount: string; outAmount: string; minOut: string; priceImpactPct: number; feeLamports: string; partial: boolean };

async function loadPoolAndConfig(env: Env, db: Supabase | null, mint: string) {
  const cfgAddr = await requireConfig(env, db);
  const { client, connection } = clientFor(env);
  const pool = deriveDbcPoolAddress(NATIVE_MINT, pk(mint), pk(cfgAddr));
  const [virtualPool, config] = await Promise.all([client.state.getPool(pool), client.state.getPoolConfig(cfgAddr)]);
  if (!virtualPool || !config) throw new HttpError(404, 'Esta moneda no está en la curva de CLEOPAD.');
  return { client, connection, pool, virtualPool, config, cfgAddr };
}

/** Cotización exacta del programa (misma matemática que on-chain). Compra → SOL que entra; venta → tokens que entran. */
export async function dbcQuote(env: Env, db: Supabase | null, p: { mint: string; side: 'buy' | 'sell'; amount: string; slippageBps: number }): Promise<DbcQuote & { migrated: boolean; complete: boolean }> {
  const { client, virtualPool, config } = await loadPoolAndConfig(env, db, p.mint);
  const ps = virtualPool.poolState;
  if (ps.isMigrated === 1) return { inAmount: p.amount, outAmount: '0', minOut: '0', priceImpactPct: 0, feeLamports: '0', partial: false, migrated: true, complete: true };
  // Con la curva completa el programa rechaza todo swap hasta que se gradúa: no se cotiza (la app muestra «graduando»).
  if (Number(bn(ps.finishCurveTimestamp).toString()) > 0) return { inAmount: p.amount, outAmount: '0', minOut: '0', priceImpactPct: 0, feeLamports: '0', partial: false, migrated: false, complete: true };
  const amountIn = new BN(p.amount);
  const swapBaseForQuote = p.side === 'sell';
  const currentPoint = config.activationType === ActivationType.Slot ? new BN(await connectionFor(env).getSlot('confirmed')) : new BN(Math.floor(Date.now() / 1000));
  let quote: ReturnType<typeof client.pool.swapQuote2>;
  try {
    quote = client.pool.swapQuote2({ virtualPool, config, swapBaseForQuote, swapMode: p.side === 'buy' ? SwapMode.PartialFill : SwapMode.ExactIn, amountIn, slippageBps: p.slippageBps, hasReferral: false, eligibleForFirstSwapWithMinFee: false, currentPoint });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/insufficient/i.test(msg)) throw new HttpError(400, p.side === 'sell' ? 'No hay suficiente liquidez en la curva para esta venta.' : 'No hay suficiente liquidez en la curva para esta compra.');
    throw e;
  }
  const out = bn(quote.excludedTransferFeeAmountOut);
  const used = bn(quote.includedTransferFeeAmountIn ?? amountIn);
  const spot = Number(getPriceFromSqrtPrice(ps.sqrtPrice, config.tokenDecimal, 9).toString());
  const humanIn = Number(used.toString()) / (p.side === 'buy' ? 1e9 : 10 ** config.tokenDecimal);
  const humanOut = Number(out.toString()) / (p.side === 'buy' ? 10 ** config.tokenDecimal : 1e9);
  const exec = p.side === 'buy' ? (humanOut > 0 ? humanIn / humanOut : 0) : (humanIn > 0 ? humanOut / humanIn : 0);
  const impact = spot > 0 && exec > 0 ? Math.abs(exec / spot - 1) * 100 : 0;
  const solSide = p.side === 'buy' ? used : out;
  const feeBps = swapFeeBps(env);
  return {
    inAmount: used.toString(), outAmount: out.toString(), minOut: bn(quote.minimumAmountOut ?? out).toString(), priceImpactPct: impact,
    feeLamports: treasuryOf(env) ? solSide.muln(feeBps).divn(10_000).toString() : '0', partial: used.lt(amountIn),
    migrated: false, complete: Number(bn(ps.finishCurveTimestamp).toString()) > 0,
  };
}

export const swapMemoText = (userHash: string) => `cleopad:swap:${userHash}`;

export async function buildDbcSwapTransaction(env: Env, db: Supabase | null, p: { mint: string; side: 'buy' | 'sell'; amount: string; slippageBps: number; wallet: string; userId: string; userHash: string }) {
  const quote = await dbcQuote(env, db, p);
  if (quote.migrated) throw new HttpError(409, 'Esta moneda ya se graduó: opera por Jupiter.');
  if (quote.complete) throw new HttpError(409, 'La curva está completa y la moneda se está graduando a DAMM v2. Intenta en unos minutos.');
  const { client, connection, pool } = await loadPoolAndConfig(env, db, p.mint);
  const wallet = pk(p.wallet);
  const tx = await client.pool.swap2({
    owner: wallet, pool, swapBaseForQuote: p.side === 'sell', referralTokenAccount: null,
    ...(p.side === 'buy' ? { swapMode: SwapMode.PartialFill as const, amountIn: new BN(p.amount), minimumAmountOut: new BN(quote.minOut) } : { swapMode: SwapMode.ExactIn as const, amountIn: new BN(p.amount), minimumAmountOut: new BN(quote.minOut) }),
  });
  const fee = await feeTransfers(env, db, p.userId, wallet, Number(quote.feeLamports));
  const built = await assemble(connection, wallet, [...tx.instructions, ...fee.ixs, memoIx(swapMemoText(p.userHash))], [], { units: 350_000 });
  return { ...built, quote, split: fee.plan ? { treasuryLamports: fee.plan.treasuryLamports, payoutLamports: fee.plan.payoutLamports, reason: fee.plan.reason } : null };
}

// ───────── Cobrar comisiones del partner (las firma la feeClaimer) ─────────
const U64_MAX = new BN('18446744073709551615');
/** Cobros de comisión de trading por transacción: más de 2 pools no caben en 1232 bytes (medido: 3 pools = 1474 B). */
export const CLAIMS_PER_TX = 2;

/** Instrucciones para cobrar comisiones de trading (SOL, sin envolver) y/o, una sola vez por pool, la tarifa de creación (90 % para CLEOPAD). */
export async function buildClaimInstructions(env: Env, p: { feeClaimer: string; trading?: PoolView[]; creation?: string[] }) {
  const { client } = clientFor(env);
  const feeClaimer = pk(p.feeClaimer);
  const ixs: TransactionInstruction[] = [];
  let tradingLamports = 0;
  for (const v of p.trading ?? []) {
    if (v.partnerUnclaimedLamports <= 0) continue;
    const tx = await client.partner.claimPartnerTradingFee({ feeClaimer, payer: feeClaimer, pool: pk(v.pool), maxBaseAmount: new BN(0), maxQuoteAmount: U64_MAX });
    ixs.push(...tx.instructions); tradingLamports += v.partnerUnclaimedLamports;
  }
  for (const pool of p.creation ?? []) {
    const tx = await client.partner.claimPartnerPoolCreationFee({ pool: pk(pool), feeReceiver: feeClaimer });
    ixs.push(...tx.instructions);
  }
  return { ixs, tradingLamports };
}

export type ClaimTx = { kind: 'trading' | 'creation'; transaction: string; pools: string[]; lamports: number };
/** Transacciones de cobro agrupadas (pocas por transacción para no pasar 1232 bytes). Trading y creación van separadas: si una ya se cobró, no tumba a la otra. */
export async function buildClaimTransactions(env: Env, p: { feeClaimer: string; trading: PoolView[]; creation: string[]; perTx?: number }): Promise<ClaimTx[]> {
  const { connection } = clientFor(env);
  const perTx = p.perTx ?? CLAIMS_PER_TX; // medido en mainnet: 1 pool = 850 B, 2 = 1162 B, 3 = 1474 B (> 1232: no cabe)
  const out: ClaimTx[] = [];
  for (let i = 0; i < p.trading.length; i += perTx) {
    const group = p.trading.slice(i, i + perTx);
    const { ixs, tradingLamports } = await buildClaimInstructions(env, { feeClaimer: p.feeClaimer, trading: group });
    if (ixs.length) out.push({ kind: 'trading', transaction: (await assemble(connection, pk(p.feeClaimer), ixs, [], { units: 300_000 })).transaction, pools: group.map((g) => g.pool), lamports: tradingLamports });
  }
  for (let i = 0; i < p.creation.length; i += 6) {
    const group = p.creation.slice(i, i + 6); // la tarifa de creación pesa poco: 6 pools = 576 B
    const { ixs } = await buildClaimInstructions(env, { feeClaimer: p.feeClaimer, creation: group });
    if (ixs.length) out.push({ kind: 'creation', transaction: (await assemble(connection, pk(p.feeClaimer), ixs, [], { units: 200_000 })).transaction, pools: group, lamports: 0 });
  }
  return out;
}

/** El creador cobra su parte de la comisión de trading de sus monedas (la firma él mismo). */
export async function buildCreatorClaimTransactions(env: Env, p: { creator: string; pools: PoolView[]; perTx?: number }) {
  const { client, connection } = clientFor(env);
  const creator = pk(p.creator);
  const perTx = p.perTx ?? CLAIMS_PER_TX;
  const todo = p.pools.filter((v) => v.creatorUnclaimedLamports > 0 && v.creator === p.creator);
  const out: { transaction: string; pools: string[]; lamports: number }[] = [];
  for (let i = 0; i < todo.length; i += perTx) {
    const group = todo.slice(i, i + perTx);
    const ixs: TransactionInstruction[] = [];
    for (const v of group) ixs.push(...(await client.creator.claimCreatorTradingFee({ creator, payer: creator, pool: pk(v.pool), maxBaseAmount: new BN(0), maxQuoteAmount: U64_MAX })).instructions);
    out.push({ transaction: (await assemble(connection, creator, ixs, [], { units: 300_000 })).transaction, pools: group.map((g) => g.pool), lamports: group.reduce((a, g) => a + g.creatorUnclaimedLamports, 0) });
  }
  return out;
}

// ───────── Graduación (migración a DAMM v2): sin permiso, la puede ejecutar cualquiera ─────────
export async function buildMigrationTransactions(env: Env, p: { payer: string; pool: string }) {
  const { client, connection } = clientFor(env);
  const { transaction, firstPositionNftKeypair, secondPositionNftKeypair } = await client.migration.migrateToDammV2({ payer: pk(p.payer), pool: pk(p.pool) });
  const built = await assemble(connection, pk(p.payer), transaction.instructions, [firstPositionNftKeypair, secondPositionNftKeypair], { units: 600_000 });
  return built;
}

export { DYNAMIC_BONDING_CURVE_PROGRAM_ID } from '@meteora-ag/dynamic-bonding-curve-sdk';

/** Mints lanzados en CLEOPAD (caché 60 s, compartida por la insignia, el feed y los logos). */
export const launchedMintRows = async (db: Supabase) => {
  // Un resultado vacío no se cachea: así la primera moneda lanzada aparece al instante (y no 60 s después).
  try {
    return await cached('dbc:mints', 60, async () => {
      const rows = await db.rest<{ mint: string; migrated: boolean }[]>('dbc_launches?select=mint,migrated&status=eq.live&order=created_at.desc&limit=2000');
      if (!rows.length) throw new NoConfig();
      return rows;
    });
  } catch { return []; }
};
