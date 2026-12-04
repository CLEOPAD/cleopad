// Velas/línea 1m–1d: GeckoTerminal (API on-chain de CoinGecko) con respaldo en api.coingecko.com
// (OHLC / market_chart) y, si no hay datos externos, trades propios de un lanzamiento CLEOPAD.
import type { Env } from './env';
import { UA_HEADERS } from './market';
import { Supabase } from './supabase';
import { cgJson, isMajor, majorOf } from './majors';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
export const FRAMES: Record<string, { unit: 'minute' | 'hour' | 'day'; aggregate: number; limit: number; cgDays: number; step: number }> = {
  '1m':  { unit: 'minute', aggregate: 1,  limit: 180, cgDays: 1,  step: 60 },
  '5m':  { unit: 'minute', aggregate: 5,  limit: 96,  cgDays: 1,  step: 300 },
  '15m': { unit: 'minute', aggregate: 15, limit: 96,  cgDays: 1,  step: 900 },
  '1h':  { unit: 'hour',   aggregate: 1,  limit: 96,  cgDays: 14, step: 3600 },
  '4h':  { unit: 'hour',   aggregate: 4,  limit: 90,  cgDays: 30, step: 14400 },
  '1d':  { unit: 'day',    aggregate: 1,  limit: 90,  cgDays: 90, step: 86400 },
};

const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const GT = 'https://api.geckoterminal.com/api/v2';
const DEX = 'https://api.dexscreener.com';
const BROWSER_UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', accept: 'application/json;version=20230302' };

const gtBase = (env: Env) => (env.GECKOTERMINAL_API_URL ?? GT).replace(/\/$/, '');

async function getJson(url: string, headers: Record<string, string>, timeout = 9_000): Promise<{ status: number; body: unknown }> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
    const body = await res.json().catch(() => null);
    return { status: res.status, body };
  } catch {
    return { status: 0, body: null };
  }
}

function parseOhlcv(body: unknown): Candle[] {
  const rows = (body as { data?: { attributes?: { ohlcv_list?: number[][] } } } | null)?.data?.attributes?.ohlcv_list ?? [];
  return rows
    .filter((r) => Array.isArray(r) && r.length >= 6 && r.slice(0, 6).every((n) => Number.isFinite(n)))
    .map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }))
    .sort((x, y) => x.t - y.t);
}

async function geckoOhlcv(env: Env, pool: string, tf: string): Promise<Candle[]> {
  const f = FRAMES[tf];
  const url = `${gtBase(env)}/networks/solana/pools/${pool}/ohlcv/${f.unit}?aggregate=${f.aggregate}&limit=${f.limit}&currency=usd`;
  const first = await getJson(url, { accept: 'application/json;version=20230302', ...UA_HEADERS });
  if (first.status === 200) return parseOhlcv(first.body);
  if (first.status === 404) return [];
  // Algunas IPs de datacenter reciben 403/429: un UA de navegador a veces basta.
  const retry = await getJson(url, BROWSER_UA);
  if (retry.status === 200) return parseOhlcv(retry.body);
  if (first.status || retry.status) console.error('geckoterminal ohlcv', first.status, retry.status, pool.slice(0, 8));
  return [];
}

async function resolvePool(env: Env, mint: string): Promise<string | null> {
  const gt = await getJson(`${gtBase(env)}/networks/solana/tokens/${mint}/pools?page=1`, { accept: 'application/json;version=20230302', ...UA_HEADERS });
  const pools = (gt.body as { data?: { attributes?: { address?: string; reserve_in_usd?: string | number } }[] } | null)?.data ?? [];
  const ranked = pools
    .map((p) => ({ address: p.attributes?.address, liq: Number(p.attributes?.reserve_in_usd ?? 0) }))
    .filter((p) => p.address && B58.test(p.address))
    .sort((a, b) => b.liq - a.liq);
  if (ranked[0]?.address) return ranked[0].address;

  try {
    const res = await fetch(`${env.DEXSCREENER_API_URL ?? DEX}/tokens/v1/solana/${mint}`, { headers: { accept: 'application/json', ...UA_HEADERS }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) return null;
    const rows = (await res.json()) as { pairAddress?: string; baseToken?: { address?: string }; liquidity?: { usd?: number } }[];
    const best = (Array.isArray(rows) ? rows : [])
      .filter((p) => p.baseToken?.address === mint && p.pairAddress && B58.test(p.pairAddress))
      .sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0))[0];
    return best?.pairAddress ?? null;
  } catch {
    return null;
  }
}

function bucketPrices(points: { t: number; p: number; v: number }[], step: number): Candle[] {
  if (points.length === 0) return [];
  const buckets = new Map<number, Candle>();
  for (const pt of points) {
    const t = Math.floor(pt.t / step) * step;
    const cur = buckets.get(t);
    if (!cur) buckets.set(t, { t, o: pt.p, h: pt.p, l: pt.p, c: pt.p, v: pt.v });
    else {
      cur.h = Math.max(cur.h, pt.p);
      cur.l = Math.min(cur.l, pt.p);
      cur.c = pt.p;
      cur.v += pt.v;
    }
  }
  return [...buckets.values()].sort((a, b) => a.t - b.t);
}

async function coingeckoChart(env: Env, mint: string, tf: string): Promise<Candle[]> {
  const f = FRAMES[tf];
  const major = majorOf(mint);
  // OHLC nativo de CoinGecko (majors): days=7–30 ≈ 4 h; 90 ≈ diarias. Los marcos cortos van por market_chart.
  if (major && (tf === '4h' || tf === '1d')) {
    const rows = await cgJson<number[][]>(env, `/coins/${major.coingeckoId}/ohlc?vs_currency=usd&days=${f.cgDays}`, 60);
    if (Array.isArray(rows) && rows.length >= 2) {
      const candles = rows
        .filter((r) => r.length >= 5 && r.slice(0, 5).every((n) => Number.isFinite(n)))
        .map(([ms, o, h, l, c]) => ({ t: Math.floor(ms / 1000), o, h, l, c, v: 0 }))
        .sort((a, b) => a.t - b.t);
      if (candles.length >= 2) return candles;
    }
  }

  const path = major
    ? `/coins/${major.coingeckoId}/market_chart?vs_currency=usd&days=${f.cgDays}`
    : `/coins/solana/contract/${mint}/market_chart?vs_currency=usd&days=${f.cgDays}`;
  const body = await cgJson<{ prices?: number[][]; total_volumes?: number[][] }>(env, path, 60);
  const prices = body?.prices ?? [];
  if (prices.length < 2) return [];
  const vols = new Map<number, number>((body?.total_volumes ?? []).map(([ms, v]) => [ms, v]));
  const points = prices
    .filter((r) => r.length >= 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]))
    .map(([ms, p]) => ({ t: Math.floor(ms / 1000), p, v: vols.get(ms) ?? 0 }));
  return bucketPrices(points, f.step);
}

async function tradesChart(env: Env, mint: string, tf: string): Promise<Candle[]> {
  const f = FRAMES[tf];
  if (!f || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return [];
  try {
    const db = new Supabase(env);
    const rows = await db.rest<{ price_sol: number | string | null; sol_amount: number | string | null; created_at: string }[]>(
      `trades?select=price_sol,sol_amount,created_at&mint=eq.${encodeURIComponent(mint)}&order=created_at.asc&limit=2000`,
    );
    if (!rows.length) return [];
    const sol = isMajor('So11111111111111111111111111111111111111112')
      ? (await cgJson<{ solana?: { usd?: number } }>(env, '/simple/price?ids=solana&vs_currencies=usd', 60))?.solana?.usd
      : undefined;
    const solUsd = typeof sol === 'number' && sol > 0 ? sol : 0;
    if (!solUsd) return [];
    const points = rows.flatMap((r) => {
      const priceSol = Number(r.price_sol);
      if (!Number.isFinite(priceSol) || priceSol <= 0) return [];
      const t = Math.floor(new Date(r.created_at).getTime() / 1000);
      if (!Number.isFinite(t)) return [];
      const v = Number(r.sol_amount);
      return [{ t, p: priceSol * solUsd, v: Number.isFinite(v) ? v * solUsd : 0 }];
    });
    return bucketPrices(points, f.step);
  } catch {
    return [];
  }
}

export async function getCandles(env: Env, mint: string, pair: string | null, tf: string): Promise<Candle[]> {
  const f = FRAMES[tf];
  if (!f) return [];
  const key = `chart:${mint}:${pair ?? ''}:${tf}`;
  const mem = (globalThis as { __chartMem?: Map<string, { exp: number; value: Candle[] }> }).__chartMem ?? ((globalThis as { __chartMem?: Map<string, { exp: number; value: Candle[] }> }).__chartMem = new Map());
  const hit = mem.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;
  const tried = new Set<string>();
  const tryPool = async (pool: string | null | undefined) => {
    if (!pool || !B58.test(pool) || tried.has(pool)) return [] as Candle[];
    tried.add(pool);
    return geckoOhlcv(env, pool, tf);
  };
  let candles = await tryPool(pair);
  if (candles.length < 2) {
    const resolved = await resolvePool(env, mint);
    const more = await tryPool(resolved);
    if (more.length >= 2) candles = more;
  }
  if (candles.length < 2) {
    const cg = await coingeckoChart(env, mint, tf);
    if (cg.length >= 2) candles = cg;
  }
  if (candles.length < 2) {
    const own = await tradesChart(env, mint, tf);
    if (own.length >= 2) candles = own;
  }
  if (candles.length >= 2) mem.set(key, { exp: Date.now() + 30_000, value: candles });
  return candles;
}
