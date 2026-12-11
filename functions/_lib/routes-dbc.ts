// Rutas de lanzamientos reales (Meteora DBC): configuración pública, "Lanzar", feed "Lanzados en CLEOPAD", cobro del creador y panel del fundador.
import { HttpError, type Env } from './env';
import { verifyPrivyUser } from './privy';
import { Supabase } from './supabase';
import { cached } from './cache';
import { json, MAX_JSON_BYTES, readJson, sha, str } from './http';
import { privyLinkedWallets, isAdminUser } from './admin';
import { founderIdsOf, profilesOf, publicDisplayName } from './public-profile';
import { staffOf } from './roles';
import { LAMPORTS_PER_SOL, SIGNATURE_RE, payoutWalletOf, requireTreasury, rpcWithFallback, treasuryOf, verifyFeeTransaction } from './fees';
import { SOL_MINT, referralShareBps, swapFeeBps, usdPrices } from './jupiter';
import {
  buildClaimTransactions, buildConfigTransaction, buildCreatorClaimTransactions, buildLaunchTransaction, buildPartnerMetadataTransaction, claimerAddress,
  configAddress, curveSettings, launchedMintRows, launchFeeLamports, launchMemo, loadConfig, maxDevBuyLamports, poolOfMint, readPools, siteUrl, verifyConfigOnChain,
  type ClaimerChoice, type ConfigView, type PoolView,
} from './dbc';

const enc = encodeURIComponent;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_IMAGE_BYTES = 900_000;

export type LaunchRow = {
  id: number; user_id: string; wallet: string; mint: string; pool: string; config: string; name: string; symbol: string; description: string | null;
  image_url: string | null; metadata_uri: string; twitter: string | null; telegram: string | null; website: string | null; dev_buy_lamports: number | string;
  status: 'pending' | 'live' | 'failed'; created_at: string; confirmed_at: string | null; creation_fee_claimed: boolean; image_hidden?: boolean;
  quote_reserve_lamports: number | string; threshold_lamports: number | string; curve_complete: boolean; migrated: boolean; completed_at: string | null; migrated_at: string | null;
  price_sol: number | string | null; market_cap_sol: number | string | null; partner_unclaimed_lamports: number | string; creator_unclaimed_lamports: number | string;
};
const COLUMNS = 'id,user_id,wallet,mint,pool,config,name,symbol,description,image_url,metadata_uri,twitter,telegram,website,dev_buy_lamports,status,created_at,confirmed_at,creation_fee_claimed,image_hidden,quote_reserve_lamports,threshold_lamports,curve_complete,migrated,completed_at,migrated_at,price_sol,market_cap_sol,partner_unclaimed_lamports,creator_unclaimed_lamports';

const n = (v: unknown) => Number(v ?? 0);
const solOf = (l: number) => l / LAMPORTS_PER_SOL;

export type LaunchInfo = {
  pool: string; progress: number; migrated: boolean; curveComplete: boolean; creator: string; quoteReserveSol: number; thresholdSol: number; priceSol: number; marketCapSol: number;
  description: string | null; twitter: string | null; telegram: string | null; website: string | null; createdAt: string; mine?: boolean; imageHidden?: boolean;
  creatorUserId?: string | null; creatorHandle?: string | null; creatorAvatar?: string | null; creatorIsFounder?: boolean;
};

/** Una fila + (si hay) el estado on-chain en vivo → ficha compatible con las listas de tokens de la app + datos de la curva. */
export function launchItem(row: LaunchRow, view: PoolView | undefined, solUsd: number) {
  const priceSol = view?.priceSol ?? n(row.price_sol);
  const mcapSol = view?.marketCapSol ?? n(row.market_cap_sol);
  const reserve = view?.quoteReserveLamports ?? n(row.quote_reserve_lamports);
  const threshold = view?.thresholdLamports ?? n(row.threshold_lamports);
  const migrated = view?.migrated ?? row.migrated;
  const complete = view?.curveComplete ?? row.curve_complete;
  const progress = migrated ? 1 : Math.min(1, threshold > 0 ? reserve / threshold : 0);
  return {
    address: row.mint, pairAddress: migrated ? '' : row.pool, name: row.name, symbol: row.symbol, priceUsd: priceSol * solUsd, change24h: 0, volume24h: 0,
    liquidityUsd: solOf(reserve) * solUsd, marketCap: mcapSol * solUsd || null, imageUrl: row.image_hidden ? null : row.image_url, pairCreatedAt: Date.parse(row.created_at),
    launchpad: {
      pool: row.pool, progress, migrated, curveComplete: complete, creator: row.wallet, quoteReserveSol: solOf(reserve), thresholdSol: solOf(threshold), priceSol, marketCapSol: mcapSol,
      description: row.description, twitter: row.twitter, telegram: row.telegram, website: row.website, createdAt: row.created_at, imageHidden: Boolean(row.image_hidden),
    } satisfies LaunchInfo,
  };
}

async function attachCreators<T extends { launchpad: LaunchInfo }>(env: Env, db: Supabase, rows: LaunchRow[], items: T[]): Promise<T[]> {
  if (!rows.length) return items;
  const profiles = await profilesOf(db, rows.map((r) => r.user_id));
  const founders = founderIdsOf(env);
  return items.map((item, i) => {
    const row = rows[i];
    if (!row) return item;
    const profile = profiles.get(row.user_id);
    return {
      ...item,
      launchpad: {
        ...item.launchpad,
        creatorUserId: row.user_id,
        creatorHandle: publicDisplayName({ username: profile?.username }),
        creatorAvatar: profile?.avatar_url ?? null,
        creatorIsFounder: founders.has(row.user_id),
      },
    };
  });
}

async function publicLaunchItem(env: Env, db: Supabase, row: LaunchRow, view: PoolView | undefined, solUsd: number) {
  const [item] = await attachCreators(env, db, [row], [launchItem(row, view, solUsd)]);
  return item;
}

async function solUsdPrice(env: Env): Promise<number> {
  return cached('dbc:sol-usd', 60, async () => (await usdPrices(env, [SOL_MINT]).catch(() => new Map<string, number>())).get(SOL_MINT) ?? 0);
}

async function liveRows(db: Supabase, limit = 300): Promise<LaunchRow[]> {
  return db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&status=eq.live&order=created_at.desc&limit=${limit}`);
}

/** Estado on-chain en vivo de varias monedas (una sola llamada RPC); si el RPC falla se usan los datos que guardó el cron. */
async function viewsFor(env: Env, db: Supabase, rows: LaunchRow[]): Promise<Map<string, PoolView>> {
  if (!rows.length) return new Map();
  try {
    const key = `dbc:views:${rows.length}:${rows[0].pool}:${rows[rows.length - 1].pool}`;
    const list = await cached(key, 15, async () => [...(await readPools(env, db, rows.map((r) => r.pool))).values()]);
    return new Map(list.map((v) => [v.pool, v]));
  } catch (e) { console.error('dbc views', e instanceof Error ? e.message : e); return new Map(); }
}

export async function dbcFeed(env: Env, db: Supabase) {
  return cached('dbc:feed', 15, async () => {
    const rows = await liveRows(db);
    const [views, solUsd] = await Promise.all([viewsFor(env, db, rows), solUsdPrice(env)]);
    const items = await attachCreators(env, db, rows, rows.map((r) => launchItem(r, views.get(r.pool), solUsd)));
    const active = items.filter((i) => !i.launchpad.migrated);
    const king = [...active].sort((a, b) => b.launchpad.marketCapSol - a.launchpad.marketCapSol)[0] ?? null;
    return {
      king,
      new: [...items].sort((a, b) => (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0)).filter((i) => !i.launchpad.migrated).slice(0, 30),
      graduating: [...active].sort((a, b) => b.launchpad.progress - a.launchpad.progress).filter((i) => i.launchpad.progress >= 0.25 || i.launchpad.curveComplete).slice(0, 30),
      graduated: items.filter((i) => i.launchpad.migrated).slice(0, 30),
      total: items.length, solUsd,
    };
  });
}

/** Ficha de un token lanzado en CLEOPAD (para la hoja del token y como respaldo cuando Jupiter aún no lo conoce). */
export async function dbcTokenItem(env: Env, db: Supabase | null, mint: string) {
  if (!db) return null;
  const rows = await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&mint=eq.${enc(mint)}&status=eq.live&limit=1`).catch(() => []);
  const row = rows[0];
  if (!row) return null;
  const view = await poolOfMint(env, db, mint).catch(() => null);
  return { ...await publicLaunchItem(env, db, row, view ?? undefined, await solUsdPrice(env)), decimals: 6, holders: null };
}

// ───────── Metadatos del token (JSON estilo Metaplex / Pump) ─────────
const IMAGE_TYPES: Record<string, { ext: string; magic: (b: Uint8Array) => boolean }> = {
  'image/png': { ext: 'png', magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  'image/webp': { ext: 'webp', magic: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 },
  'image/gif': { ext: 'gif', magic: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
};

function decodeImage(dataUrl: unknown): { bytes: Uint8Array; type: string; ext: string } {
  if (typeof dataUrl !== 'string') throw new HttpError(400, 'Sube una imagen para tu moneda.');
  const m = dataUrl.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new HttpError(400, 'La imagen debe ser PNG, JPG, WebP o GIF.');
  const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  if (bytes.length > MAX_IMAGE_BYTES) throw new HttpError(400, 'La imagen pesa demasiado (máx. 900 KB).');
  const info = IMAGE_TYPES[m[1]];
  if (!info.magic(bytes)) throw new HttpError(400, 'El archivo no es una imagen válida.');
  return { bytes, type: m[1], ext: info.ext };
}

const clean = (v: unknown, field: string, max: number) => str(v, field, { max }).replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
function link(v: unknown, field: string, kind: 'x' | 'telegram' | 'web'): string | null {
  const raw = clean(v, field, 120);
  if (!raw) return null;
  const handle = raw.replace(/^@/, '');
  if (kind === 'x') {
    if (/^[A-Za-z0-9_]{1,15}$/.test(handle)) return `https://x.com/${handle}`;
    if (/^https:\/\/(x|twitter)\.com\/[A-Za-z0-9_/?=&.-]{1,100}$/.test(raw)) return raw;
  } else if (kind === 'telegram') {
    if (/^[A-Za-z0-9_]{4,32}$/.test(handle)) return `https://t.me/${handle}`;
    if (/^https:\/\/t\.me\/[A-Za-z0-9_+/-]{1,100}$/.test(raw)) return raw;
  } else if (/^https:\/\/[A-Za-z0-9.-]+\.[a-z]{2,}(\/[^\s<>"']{0,150})?$/i.test(raw)) return raw;
  throw new HttpError(400, `El enlace de "${field}" no es válido.`);
}

type TokenInput = { name: string; symbol: string; description: string; twitter: string | null; telegram: string | null; website: string | null };
function readTokenInput(body: Record<string, unknown>): TokenInput {
  const name = clean(body.name, 'nombre', 32);
  const symbol = clean(body.symbol, 'símbolo', 11).replace(/^\$/, '').toUpperCase();
  if (name.length < 1) throw new HttpError(400, 'Ponle un nombre a tu moneda.');
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) throw new HttpError(400, 'El símbolo debe tener de 1 a 10 letras o números (sin espacios).');
  return { name, symbol, description: clean(body.description, 'descripción', 600), twitter: link(body.twitter, 'X / Twitter', 'x'), telegram: link(body.telegram, 'Telegram', 'telegram'), website: link(body.website, 'web', 'web') };
}

function metadataJson(env: Env, t: TokenInput, imageUrl: string, imageType: string) {
  return {
    name: t.name, symbol: t.symbol, description: t.description || `${t.name} — lanzada en CLEOPAD`, image: imageUrl, showName: true, createdOn: siteUrl(env),
    ...(t.twitter ? { twitter: t.twitter } : {}), ...(t.telegram ? { telegram: t.telegram } : {}), ...(t.website ? { website: t.website } : {}),
    properties: { category: 'image', files: [{ uri: imageUrl, type: imageType }] },
    attributes: [{ trait_type: 'Launchpad', value: 'CLEOPAD' }],
  };
}

const lamportsOf = (sol: unknown, max: number): number => {
  const v = Number(sol ?? 0);
  if (!Number.isFinite(v) || v < 0) throw new HttpError(400, 'La compra inicial no es válida.');
  const l = Math.round(v * LAMPORTS_PER_SOL);
  if (l > max) throw new HttpError(400, `La compra inicial máxima es ${solOf(max)} SOL.`);
  return l;
};

export async function launchConfigPublic(env: Env, db: Supabase | null) {
  const addr = await configAddress(env, db);
  const s = curveSettings(env);
  const total = launchFeeLamports(env);
  let cfg: ConfigView | null = null;
  if (addr) cfg = await loadConfig(env, db).catch(() => null);
  const curveFee = cfg?.poolCreationFeeLamports ?? Math.round(s.poolCreationFeeSol * LAMPORTS_PER_SOL);
  const treasury = treasuryOf(env), payout = payoutWalletOf(env);
  return {
    enabled: Boolean(cfg), config: cfg?.address ?? addr ?? null, configOnChain: Boolean(cfg),
    feeClaimer: cfg?.feeClaimer ?? null, claimMode: !cfg ? null : cfg.feeClaimer === treasury ? 'treasury' : cfg.feeClaimer === payout ? 'payout' : 'other',
    launchFee: { totalSol: solOf(total), appSol: solOf(Math.max(0, total - curveFee)), curveSol: solOf(curveFee) },
    swapFeeBps: swapFeeBps(env), referralShareBps: referralShareBps(env), maxDevBuySol: solOf(maxDevBuyLamports(env)),
    curve: {
      supply: cfg?.totalSupply ?? s.supply, migrationSol: cfg ? solOf(cfg.thresholdLamports) : s.migrationSol, startFeeBps: s.startFeeBps, endFeeBps: s.endFeeBps,
      creatorFeePct: cfg?.creatorFeePct ?? s.creatorFeePct, decimals: cfg?.decimals ?? 6, pctOnMigration: s.pctOnMigration, lockedLiquidityPct: 100,
    },
    wallets: { treasury, payout }, // direcciones públicas (solo lectura) para la página de Transparencia
    site: siteUrl(env),
  };
}

const tokenWallet = async (env: Env, userId: string, body: Record<string, unknown>) => {
  const wallet = str(body.wallet, 'wallet', { min: 1, max: 64 });
  if (!B58.test(wallet)) throw new HttpError(400, 'Wallet no válida.');
  const linked = await privyLinkedWallets(userId, env);
  if (linked.length > 0 && !linked.includes(wallet)) throw new HttpError(403, 'Esa wallet no pertenece a tu cuenta de Privy.');
  return wallet;
};

async function txOk(env: Env, signature: string): Promise<{ signer: string | null }> {
  if (!SIGNATURE_RE.test(signature)) throw new HttpError(400, 'La firma de la transacción no es válida.');
  const tx = await rpcWithFallback<{ meta?: { err: unknown } | null; transaction?: { message?: { accountKeys?: ({ pubkey: string; signer?: boolean } | string)[] } } }>(env, 'getTransaction', [signature, { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
  if (!tx) throw new HttpError(409, 'La transacción todavía no aparece confirmada en Solana. Espera unos segundos y reintenta.');
  if (tx.meta?.err) throw new HttpError(400, 'La transacción falló en la red.');
  const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) => (typeof k === 'string' ? { pubkey: k, signer: false } : k));
  return { signer: keys.find((k) => k.signer)?.pubkey ?? null };
}


const STORAGE_MARK = '/storage/v1/object/public/launch-assets/';
const MIME_OF_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
/** Reescribe el JSON de metadatos (misma URL, la que está guardada on-chain) para que wallets y exploradores vean la imagen y los textos nuevos. No crítico. */
async function rewriteMetadata(env: Env, db: Supabase, row: LaunchRow, patch: { description?: string | null; twitter?: string | null; telegram?: string | null; website?: string | null; image_url?: string | null }, hidden: boolean) {
  const i = row.metadata_uri.indexOf(STORAGE_MARK);
  if (i < 0) return false;
  const path = row.metadata_uri.slice(i + STORAGE_MARK.length);
  const merged = { ...row, ...patch };
  const imageUrl = hidden || !merged.image_url ? `${siteUrl(env)}/pwa-512.png` : merged.image_url;
  const ext = (imageUrl.split('?')[0].split('.').pop() ?? 'png').toLowerCase();
  const meta = metadataJson(env, { name: row.name, symbol: row.symbol, description: merged.description ?? '', twitter: merged.twitter, telegram: merged.telegram, website: merged.website }, imageUrl, MIME_OF_EXT[ext] ?? 'image/png');
  try { await db.uploadObject('launch-assets', path, new TextEncoder().encode(JSON.stringify(meta)), 'application/json', true); return true; } catch (e) { console.error('rewriteMetadata', e instanceof Error ? e.message : e); return false; }
}

/** Estado del auto-arranque (lo ve el fundador): ¿cuánto tiene la wallet de pagos y cuánto necesita para crear sola la config? */
async function bootstrapStatus(env: Env, db: Supabase, enabled: boolean) {
  const hot = payoutWalletOf(env);
  const needSol = Number(env.DBC_BOOTSTRAP_MIN_SOL ?? '0.015') || 0.015;
  let balanceSol: number | null = null;
  if (hot && !enabled) { try { balanceSol = ((await rpcWithFallback<{ value: number }>(env, 'getBalance', [hot, { commitment: 'confirmed' }]))?.value ?? 0) / LAMPORTS_PER_SOL; } catch { balanceSol = null; } }
  const lock = await db.rest<{ value: string }[]>('dbc_settings?select=value&key=eq.config_lock&limit=1').then((r) => r[0]?.value ?? null).catch(() => null);
  return { auto: Boolean(hot), needSol, balanceSol, creating: Boolean(lock), payoutWallet: hot };
}

export async function routeDbc(request: Request, env: Env, segments: string[]): Promise<Response | null> {
  const method = request.method;
  const [a, b, c] = segments;
  if (a !== 'dbc' && !(a === 'admin' && b === 'dbc')) return null;
  const hasDb = Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);

  // ======================= Público =======================
  if (a === 'dbc' && b === 'config' && method === 'GET') {
    return json(await launchConfigPublic(env, hasDb ? new Supabase(env) : null), 200, { 'cache-control': 'public, max-age=30' });
  }
  if (a === 'dbc' && b === 'feed' && method === 'GET') {
    if (!hasDb) return json({ king: null, new: [], graduating: [], graduated: [], total: 0, solUsd: 0 });
    const db = new Supabase(env);
    if (!(await configAddress(env, db))) return json({ king: null, new: [], graduating: [], graduated: [], total: 0, solUsd: 0, enabled: false }, 200, { 'cache-control': 'public, max-age=30' });
    return json({ ...(await dbcFeed(env, db)), enabled: true }, 200, { 'cache-control': 'public, max-age=10' });
  }
  // Lista corta de mints lanzados en CLEOPAD (para la insignia en cualquier lista de la app).
  if (a === 'dbc' && b === 'mints' && method === 'GET') {
    if (!hasDb) return json([]);
    const db = new Supabase(env);
    const rows = await launchedMintRows(db);
    return json(rows.map((r) => r.mint), 200, { 'cache-control': 'public, max-age=60' });
  }
  if (a === 'dbc' && b === 'token' && c && B58.test(c) && method === 'GET') {
    if (!hasDb) throw new HttpError(404, 'Token no encontrado.');
    const db = new Supabase(env);
    const item = await dbcTokenItem(env, db, c);
    if (item) return json(item, 200, { 'cache-control': 'public, max-age=10' });
    // Respaldo: un pool de nuestra config creado fuera de la app (la config es pública): se reconoce por mint + config.
    const view = await poolOfMint(env, db, c).catch(() => null);
    if (!view) throw new HttpError(404, 'Esa moneda no se lanzó en CLEOPAD.');
    return json({ address: c, pairAddress: view.pool, name: 'Token CLEOPAD', symbol: '?', priceUsd: view.priceSol * (await solUsdPrice(env)), change24h: 0, volume24h: 0, liquidityUsd: 0, marketCap: null, imageUrl: null, external: true, decimals: 6, holders: null,
      launchpad: { pool: view.pool, progress: view.progress, migrated: view.migrated, curveComplete: view.curveComplete, creator: view.creator, quoteReserveSol: solOf(view.quoteReserveLamports), thresholdSol: solOf(view.thresholdLamports), priceSol: view.priceSol, marketCapSol: view.marketCapSol, description: null, twitter: null, telegram: null, website: null, createdAt: '' } }, 200, { 'cache-control': 'public, max-age=10' });
  }

  // ======================= Lanzar (sesión) =======================
  if (a === 'dbc' && b === 'prepare' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    requireTreasury(env);
    const body = await readJson(request, MAX_JSON_BYTES);
    const token = readTokenInput(body);
    const wallet = await tokenWallet(env, userId, body);
    const devBuyLamports = lamportsOf(body.devBuySol, maxDevBuyLamports(env));
    const image = decodeImage(body.image);
    // Freno anti-abuso: pocos intentos pendientes por hora y por día.
    const since = (ms: number) => enc(new Date(Date.now() - ms).toISOString());
    const recent = await db.rest<{ id: number }[]>(`dbc_launches?select=id&user_id=eq.${enc(userId)}&created_at=gte.${since(3600_000)}&limit=20`);
    if (recent.length >= 8) throw new HttpError(429, 'Demasiados intentos de lanzamiento seguidos. Espera un rato.');
    await loadConfig(env, db); // lanza 503 claro si la config aún no existe

    const userHash = await sha(userId);
    const folder = `${userHash}/${crypto.randomUUID()}`;
    const imageUrl = await db.uploadObject('launch-assets', `${folder}.${image.ext}`, image.bytes, image.type);
    const meta = new TextEncoder().encode(JSON.stringify(metadataJson(env, token, imageUrl, image.type)));
    const metadataUri = await db.uploadObject('launch-assets', `${folder}.json`, meta, 'application/json');
    if (metadataUri.length > 200) throw new HttpError(500, 'La dirección de metadatos es demasiado larga.');

    const built = await buildLaunchTransaction(env, db, { wallet, userId, userHash, name: token.name, symbol: token.symbol, uri: metadataUri, devBuyLamports });
    // En devnet no se guarda en la base de producción (las monedas de prueba no deben aparecer en mainnet).
    if (env.SOLANA_CLUSTER !== 'devnet') await db.rest('dbc_launches', {
      method: 'POST', prefer: 'return=minimal',
      body: { user_id: userId, wallet, mint: built.mint, pool: built.pool, config: built.config, name: token.name, symbol: token.symbol, description: token.description || null, image_url: imageUrl, metadata_uri: metadataUri, twitter: token.twitter, telegram: token.telegram, website: token.website, dev_buy_lamports: devBuyLamports },
    });
    return json({ transaction: built.transaction, mint: built.mint, pool: built.pool, metadataUri, imageUrl, costs: built.costs, lastValidBlockHeight: built.lastValidBlockHeight }, 200, { 'cache-control': 'no-store' });
  }


  // El creador edita su moneda: imagen, descripción y redes (nombre y símbolo son inmutables on-chain). El logo se sirve por /api/logo con prioridad sobre cualquier otra fuente.
  if (a === 'dbc' && b === 'update' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const body = await readJson(request, MAX_JSON_BYTES);
    const mint = str(body.mint, 'mint', { min: 1, max: 64 });
    if (!B58.test(mint)) throw new HttpError(400, 'Moneda no válida.');
    const row = (await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS},edited_at&mint=eq.${enc(mint)}&user_id=eq.${enc(userId)}&status=eq.live&limit=1`))[0] as (LaunchRow & { edited_at?: string | null }) | undefined;
    if (!row) throw new HttpError(404, 'No encontramos esa moneda en tu cuenta.');
    if (row.edited_at && Date.now() - Date.parse(row.edited_at) < 20_000) throw new HttpError(429, 'Espera unos segundos antes de volver a editar.');
    const patch: Record<string, unknown> = {};
    if (body.description !== undefined) patch.description = clean(body.description, 'descripción', 600) || null;
    if (body.twitter !== undefined) patch.twitter = link(body.twitter, 'X / Twitter', 'x');
    if (body.telegram !== undefined) patch.telegram = link(body.telegram, 'Telegram', 'telegram');
    if (body.website !== undefined) patch.website = link(body.website, 'web', 'web');
    if (body.image !== undefined && body.image !== null && body.image !== '') {
      const image = decodeImage(body.image);
      patch.image_url = await db.uploadObject('launch-assets', `${await sha(userId)}/${crypto.randomUUID()}.${image.ext}`, image.bytes, image.type);
    }
    if (!Object.keys(patch).length) throw new HttpError(400, 'No hay nada que cambiar.');
    patch.edited_at = new Date().toISOString();
    await db.rest(`dbc_launches?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: patch });
    const metadataUpdated = await rewriteMetadata(env, db, row, patch as never, Boolean(row.image_hidden));
    const fresh = (await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&id=eq.${row.id}&limit=1`))[0];
    return json({ ...await publicLaunchItem(env, db, fresh, undefined, await solUsdPrice(env)), metadataUpdated, imageHidden: Boolean(fresh.image_hidden) }, 200, { 'cache-control': 'no-store' });
  }

  // Moderación básica: un admin o moderador oculta (o vuelve a mostrar) la imagen de una moneda lanzada. La app deja de mostrarla en todas partes (iniciales de color) y los metadatos pasan al logo de CLEOPAD.
  if (a === 'dbc' && b === 'image' && c === 'hide' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const staff = await staffOf(env, db, userId, request);
    if (!staff.permissions.includes('verify')) throw new HttpError(403, 'Solo el fundador o un moderador puede ocultar imágenes.');
    const body = await readJson(request);
    const mint = str(body.mint, 'mint', { min: 1, max: 64 });
    if (!B58.test(mint)) throw new HttpError(400, 'Moneda no válida.');
    const hidden = body.hidden !== false;
    const row = (await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&mint=eq.${enc(mint)}&limit=1`))[0];
    if (!row) throw new HttpError(404, 'Esa moneda no se lanzó en CLEOPAD.');
    await db.rest(`dbc_launches?id=eq.${row.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { image_hidden: hidden, image_hidden_by: hidden ? userId : null, image_hidden_at: hidden ? new Date().toISOString() : null } });
    await rewriteMetadata(env, db, row, {}, hidden);
    return json({ ok: true, mint, hidden });
  }

  if (a === 'dbc' && b === 'confirm' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const body = await readJson(request);
    const signature = str(body.signature, 'firma', { min: 1, max: 100 });
    const mint = str(body.mint, 'mint', { min: 1, max: 64 });
    if (!SIGNATURE_RE.test(signature) || !B58.test(mint)) throw new HttpError(400, 'Datos del lanzamiento no válidos.');
    const row = (await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&mint=eq.${enc(mint)}&user_id=eq.${enc(userId)}&limit=1`))[0];
    if (!row) throw new HttpError(404, 'No encontramos ese lanzamiento en tu cuenta.');
    if (row.status === 'live') return json({ ...await publicLaunchItem(env, db, row, undefined, await solUsdPrice(env)), already: true });
    const cfg = await loadConfig(env, db);
    const treasury = requireTreasury(env);
    const appMin = Math.max(0, launchFeeLamports(env) - cfg.poolCreationFeeLamports);
    const { paid, payoutPaid } = await verifyFeeTransaction(env, { signature, wallet: row.wallet, treasury, payout: payoutWalletOf(env), minLamports: appMin, memo: launchMemo(mint, await sha(userId)) });
    // La moneda debe existir on-chain, de NUESTRA config y creada por esta wallet.
    const views = await readPools(env, db, [row.pool]);
    const view = views.get(row.pool);
    if (!view) throw new HttpError(409, 'La moneda todavía no aparece en la curva. Espera unos segundos y reintenta.');
    if (view.config !== cfg.address || view.mint !== row.mint || view.creator !== row.wallet) throw new HttpError(400, 'La moneda on-chain no coincide con este lanzamiento.');
    let paymentId: number | null = null;
    if (paid > 0) {
      const existing = (await db.rest<{ id: number }[]>(`fee_payments?select=id&signature=eq.${enc(signature)}&limit=1`))[0];
      paymentId = existing?.id ?? (await db.rest<{ id: number }[]>('fee_payments', { method: 'POST', prefer: 'return=representation', body: { signature, user_id: userId, wallet: row.wallet, kind: 'launch', ref: `dbc:${mint}`, lamports: paid, treasury, hot_lamports: payoutPaid, applied: true } }))[0].id;
    }
    const patch = { status: 'live', signature, confirmed_at: new Date().toISOString(), fee_payment_id: paymentId, quote_reserve_lamports: view.quoteReserveLamports, threshold_lamports: view.thresholdLamports, price_sol: view.priceSol, market_cap_sol: view.marketCapSol, synced_at: new Date().toISOString() };
    await db.rest(`dbc_launches?id=eq.${row.id}&status=eq.pending`, { method: 'PATCH', prefer: 'return=minimal', body: patch });
    return json({ ...await publicLaunchItem(env, db, { ...row, ...patch, status: 'live' } as LaunchRow, view, await solUsdPrice(env)), paidLamports: paid }, 201);
  }

  if (a === 'dbc' && b === 'mine' && method === 'GET') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const rows = await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&user_id=eq.${enc(userId)}&status=eq.live&order=created_at.desc&limit=50`);
    const [views, solUsd] = await Promise.all([viewsFor(env, db, rows), solUsdPrice(env)]);
    const items = (await attachCreators(env, db, rows, rows.map((r) => launchItem(r, views.get(r.pool), solUsd)))).map((item, i) => ({ ...item, creatorUnclaimedSol: solOf(views.get(rows[i].pool)?.creatorUnclaimedLamports ?? n(rows[i].creator_unclaimed_lamports)), wallet: rows[i].wallet }));
    return json({ items, creatorUnclaimedSol: items.reduce((x, i) => x + i.creatorUnclaimedSol, 0) }, 200, { 'cache-control': 'no-store' });
  }
  // El creador cobra su parte de las comisiones de trading (la firma él mismo con su wallet).
  if (a === 'dbc' && b === 'claim-creator' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const body = await readJson(request);
    const wallet = await tokenWallet(env, userId, body);
    const rows = await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&user_id=eq.${enc(userId)}&wallet=eq.${enc(wallet)}&status=eq.live&limit=100`);
    const views = await readPools(env, db, rows.map((r) => r.pool));
    const txs = await buildCreatorClaimTransactions(env, { creator: wallet, pools: [...views.values()] });
    return json({ transactions: txs, totalSol: solOf(txs.reduce((x, t) => x + t.lamports, 0)) }, 200, { 'cache-control': 'no-store' });
  }

  // ======================= Fundador / admin =======================
  if (a === 'admin' && b === 'dbc') {
    const adminId = await verifyPrivyUser(request, env, true);
    if (!(await isAdminUser(adminId, env, request))) throw new HttpError(403, 'Solo el fundador de CLEOPAD puede hacer esto.');
    const db = new Supabase(env);

    if (!c && method === 'GET') {
      const pub = await launchConfigPublic(env, db);
      const rows = await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&status=eq.live&order=created_at.desc&limit=500`).catch(() => []);
      const views = pub.enabled ? await viewsFor(env, db, rows) : new Map<string, PoolView>();
      const claimable = rows.reduce((x, r) => x + (views.get(r.pool)?.partnerUnclaimedLamports ?? n(r.partner_unclaimed_lamports)), 0);
      const cfgFee = pub.enabled ? Math.round(pub.launchFee.curveSol * LAMPORTS_PER_SOL) : 0;
      const creationUnclaimed = rows.filter((r) => !r.creation_fee_claimed).length;
      return json({
        ...pub, treasury: treasuryOf(env), payoutWallet: payoutWalletOf(env), curveSettings: curveSettings(env),
        launches: rows.length, graduated: rows.filter((r) => views.get(r.pool)?.migrated ?? r.migrated).length,
        claimableTradingSol: solOf(claimable), claimableCreationSol: pub.enabled ? solOf(Math.floor(cfgFee * 0.9) * creationUnclaimed) : 0, creationUnclaimed,
        autoClaim: pub.claimMode === 'payout', autoMigrate: env.DBC_AUTO_MIGRATE !== '0',
        bootstrap: await bootstrapStatus(env, db, pub.enabled),
      }, 200, { 'cache-control': 'no-store' });
    }

    // 1) Crear la config de CLEOPAD (una sola vez). El fundador firma con la wallet que elija (paga ≈ 0.006 SOL).
    if (c === 'config' && segments[3] === 'build' && method === 'POST') {
      const body = await readJson(request);
      const wallet = str(body.wallet, 'wallet', { min: 1, max: 64 });
      if (!B58.test(wallet)) throw new HttpError(400, 'Wallet no válida.');
      const linked = await privyLinkedWallets(adminId, env);
      if (linked.length > 0 && !linked.includes(wallet)) throw new HttpError(403, 'Esa wallet no pertenece a tu cuenta de Privy.');
      if ((await configAddress(env, db)) && body.force !== true) throw new HttpError(409, 'Ya existe una config de CLEOPAD. Crear otra dejaría las monedas actuales en la config vieja.');
      const claimer: ClaimerChoice = body.claimer === 'treasury' ? 'treasury' : 'payout';
      return json(await buildConfigTransaction(env, { admin: wallet, claimer }), 200, { 'cache-control': 'no-store' });
    }
    if (c === 'config' && segments[3] === 'confirm' && method === 'POST') {
      const body = await readJson(request);
      const config = str(body.config, 'config', { min: 32, max: 44 });
      const claimer: ClaimerChoice = body.claimer === 'treasury' ? 'treasury' : 'payout';
      if (!B58.test(config)) throw new HttpError(400, 'Dirección de config no válida.');
      if (env.SOLANA_CLUSTER === 'devnet') throw new HttpError(400, 'En devnet la config se fija con la variable DEVNET_DBC_CONFIG.');
      if ((await configAddress(env, db)) && body.force !== true) throw new HttpError(409, 'Ya existe una config de CLEOPAD.');
      const view = await verifyConfigOnChain(env, config, claimerAddress(env, claimer));
      await db.rest('dbc_settings?on_conflict=key', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: [{ key: 'config', value: config, updated_by: adminId, updated_at: new Date().toISOString() }] });
      return json({ ok: true, config: view.address, feeClaimer: view.feeClaimer, note: 'Guárdala también como variable DBC_CONFIG en Pages y en el cron para no depender de la base de datos.' }, 201);
    }
    // 1b) Perfil público de CLEOPAD en Meteora (lo firma la feeClaimer: si es la tesorería, hay que conectar esa wallet).
    if (c === 'partner-metadata' && segments[3] === 'build' && method === 'POST') {
      const body = await readJson(request);
      const wallet = str(body.wallet, 'wallet', { min: 1, max: 64 });
      return json(await buildPartnerMetadataTransaction(env, { admin: wallet }, db), 200, { 'cache-control': 'no-store' });
    }
    // 2) Cobrar comisiones del partner (la firma la feeClaimer on-chain).
    if (c === 'claim' && segments[3] === 'build' && method === 'POST') {
      const body = await readJson(request);
      const cfg = await loadConfig(env, db);
      const wallet = body.wallet === undefined ? cfg.feeClaimer : str(body.wallet, 'wallet', { min: 1, max: 64 }); // sin wallet: la cobradora de la config
      if (wallet !== cfg.feeClaimer) throw new HttpError(403, `Solo la wallet cobradora de la config puede cobrar (${cfg.feeClaimer.slice(0, 4)}…${cfg.feeClaimer.slice(-4)}). Conéctala en tu perfil y vuelve a intentar.`);
      const rows = await db.rest<LaunchRow[]>(`dbc_launches?select=${COLUMNS}&status=eq.live&order=created_at.desc&limit=300`);
      const views = await readPools(env, db, rows.map((r) => r.pool));
      const trading = [...views.values()].filter((v) => v.partnerUnclaimedLamports >= 10_000).sort((x, y) => y.partnerUnclaimedLamports - x.partnerUnclaimedLamports).slice(0, 18);
      const creation = cfg.poolCreationFeeLamports > 0 ? rows.filter((r) => !r.creation_fee_claimed && views.has(r.pool)).map((r) => r.pool).slice(0, 18) : [];
      const txs = await buildClaimTransactions(env, { feeClaimer: cfg.feeClaimer, trading, creation });
      return json({ transactions: txs, tradingSol: solOf(trading.reduce((x, v) => x + v.partnerUnclaimedLamports, 0)), creationFees: creation.length }, 200, { 'cache-control': 'no-store' });
    }
    if (c === 'claim' && segments[3] === 'confirm' && method === 'POST') {
      const body = await readJson(request);
      const signature = str(body.signature, 'firma', { min: 1, max: 100 });
      const kind = body.kind === 'creation' ? 'creation' : 'trading';
      const pools = Array.isArray(body.pools) ? body.pools.filter((p): p is string => typeof p === 'string' && B58.test(p)).slice(0, 30) : [];
      const cfg = await loadConfig(env, db);
      const { signer } = await txOk(env, signature);
      if (signer !== cfg.feeClaimer) throw new HttpError(400, 'La transacción no la firmó la wallet cobradora.');
      await db.rest('dbc_claims?on_conflict=signature', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: [{ signature, kind, pools, lamports: Math.max(0, Math.round(n(body.lamports))), by_user: adminId }] });
      if (kind === 'creation' && pools.length) await db.rest(`dbc_launches?pool=in.(${pools.map(enc).join(',')})`, { method: 'PATCH', prefer: 'return=minimal', body: { creation_fee_claimed: true } });
      return json({ ok: true, kind, pools: pools.length });
    }
    throw new HttpError(404, 'Ruta no encontrada.');
  }
  return null;
}
