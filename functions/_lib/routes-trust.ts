// Insignias de seguridad (hechos on-chain) y contadores públicos de confianza. Solo datos reales:
// lo que no se puede verificar o calcular se devuelve como null y la app no lo muestra como "ok".
import { HttpError, type Env } from './env';
import { cached } from './cache';
import { json } from './http';
import { rpcWithFallback } from './fees';
import { Supabase } from './supabase';
import { poolOfMint, readConfig } from './dbc';
import { analyzeMint } from './analyze';

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const hasDb = (env: Env) => Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);

type MintAcc = { value?: { data?: { parsed?: { info?: { mintAuthority?: string | null; freezeAuthority?: string | null } } } } | null };

export type LpFact = { state: 'locked' | 'unknown'; launched: boolean; migrated: boolean; detail: string };
export type TokenBadges = {
  mint: string;
  mintBurned: boolean | null;       // true = autoridad de mint renunciada (null on-chain)
  freezeDisabled: boolean | null;   // true = sin autoridad de congelar
  lp: LpFact;
  checkedAt: number;
};

/** Comprueba si la config DBC de CLEOPAD bloquea el 100 % de la liquidez de forma permanente (leído on-chain). */
async function lpFact(env: Env, mint: string): Promise<LpFact> {
  const unknown: LpFact = { state: 'unknown', launched: false, migrated: false, detail: 'No es un lanzamiento de CLEOPAD: no se puede verificar.' };
  if (!env.DBC_CONFIG && !hasDb(env)) return unknown;
  try {
    const pool = await poolOfMint(env, hasDb(env) ? new Supabase(env) : null, mint);
    if (!pool) return unknown;
    const cfg = await cached(`trust:cfg:${pool.config}`, 300, async () => {
      const r = await readConfig(env, pool.config);
      if (!r) return null;
      const s = r.state as unknown as Record<string, unknown>;
      return {
        locked: Number(s.partnerPermanentLockedLiquidityPercentage ?? 0) + Number(s.creatorPermanentLockedLiquidityPercentage ?? 0),
        free: Number(s.partnerLiquidityPercentage ?? 0) + Number(s.creatorLiquidityPercentage ?? 0),
      };
    });
    if (!cfg) return { ...unknown, launched: true, migrated: pool.migrated, detail: 'No se pudo leer la configuración de la curva.' };
    if (cfg.locked >= 100 && cfg.free === 0) {
      return {
        state: 'locked', launched: true, migrated: pool.migrated,
        detail: pool.migrated ? 'Graduada desde la curva de CLEOPAD: la liquidez quedó bloqueada de forma permanente.' : 'En la curva de CLEOPAD nadie puede retirar la liquidez; al graduarse se bloquea el 100 % para siempre.',
      };
    }
    return { state: 'unknown', launched: true, migrated: pool.migrated, detail: 'La curva no bloquea toda la liquidez.' };
  } catch (e) {
    console.error('badges lp', e instanceof Error ? e.message : e);
    return unknown;
  }
}

export async function tokenBadges(env: Env, mint: string): Promise<TokenBadges> {
  return cached(`trust:badges:${mint}`, 120, async () => {
    const [acc, lp] = await Promise.all([
      rpcWithFallback<MintAcc>(env, 'getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }]).catch(() => null),
      lpFact(env, mint),
    ]);
    const info = acc?.value?.data?.parsed?.info;
    return {
      mint,
      mintBurned: info ? (info.mintAuthority ?? null) === null : null,
      freezeDisabled: info ? (info.freezeAuthority ?? null) === null : null,
      lp, checkedAt: Date.now(),
    };
  });
}

const ROW_CAP = 20_000;

export type PublicStats = { tokensLaunched: number; graduated: number; users: number | null; volumeSol: number | null; trades: number | null; updatedAt: number };

/** Contadores reales de Supabase (caché de 5 min). Lo que no se puede calcular con certeza va como null. */
export async function publicStats(env: Env): Promise<PublicStats> {
  return cached('trust:stats', 300, async () => {
    if (!hasDb(env)) throw new HttpError(503, 'Contadores no disponibles.');
    const db = new Supabase(env);
    const [launches, trades, profiles, refs] = await Promise.all([
      db.rest<{ user_id: string; migrated: boolean }[]>(`dbc_launches?select=user_id,migrated&status=eq.live&limit=${ROW_CAP}`),
      db.rest<{ user_id: string; sol_amount: number | string }[]>(`trades?select=user_id,sol_amount&limit=${ROW_CAP}`),
      db.rest<{ privy_user_id: string }[]>(`usuarios?select=privy_user_id&limit=${ROW_CAP}`),
      db.rest<{ user_id: string }[]>(`referral_codes?select=user_id&limit=${ROW_CAP}`),
    ]);
    const capped = [launches, trades, profiles, refs].some((l) => l.length >= ROW_CAP);
    const ids = new Set<string>();
    for (const r of launches) ids.add(r.user_id);
    for (const r of trades) ids.add(r.user_id);
    for (const r of profiles) ids.add(r.privy_user_id);
    for (const r of refs) ids.add(r.user_id);
    const volume = trades.reduce((a, t) => a + (Number(t.sol_amount) || 0), 0);
    return {
      tokensLaunched: launches.length,
      graduated: launches.filter((l) => l.migrated).length,
      users: capped ? null : ids.size,
      volumeSol: capped || trades.length === 0 ? null : Math.round(volume * 100) / 100,
      trades: capped ? null : trades.length,
      updatedAt: Date.now(),
    };
  });
}

export async function routeTrust(request: Request, env: Env, segments: string[]): Promise<Response | null> {
  const [a, b, c] = segments;
  if (request.method !== 'GET') return null;
  if (a === 'tokens' && b && MINT_RE.test(b) && c === 'badges') return json(await tokenBadges(env, b), 200, { 'cache-control': 'public, max-age=60' });
  if (a === 'analyze' && !b) return json(await analyzeMint(env, (new URL(request.url).searchParams.get('mint') ?? '').trim()), 200, { 'cache-control': 'public, max-age=60' });
  if (a === 'stats' && b === 'public') return json(await publicStats(env), 200, { 'cache-control': 'public, max-age=300' });
  return null;
}
