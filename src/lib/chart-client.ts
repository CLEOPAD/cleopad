// Respaldo en el navegador: las IPs de Cloudflare a menudo reciben 429 de GeckoTerminal / CoinGecko.
// Ambas APIs permiten CORS (*), así que el cliente pide las velas con la IP del usuario.
import { majorOf } from '@/lib/majors';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Frame = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

const GT = 'https://api.geckoterminal.com/api/v2';
const CG = 'https://api.coingecko.com/api/v3';
const FRAMES: Record<Frame, { unit: 'minute' | 'hour' | 'day'; aggregate: number; limit: number; days: number; step: number }> = {
  '1m':  { unit: 'minute', aggregate: 1,  limit: 180, days: 1,  step: 60 },
  '5m':  { unit: 'minute', aggregate: 5,  limit: 96,  days: 1,  step: 300 },
  '15m': { unit: 'minute', aggregate: 15, limit: 96,  days: 1,  step: 900 },
  '1h':  { unit: 'hour',   aggregate: 1,  limit: 96,  days: 14, step: 3600 },
  '4h':  { unit: 'hour',   aggregate: 4,  limit: 90,  days: 30, step: 14400 },
  '1d':  { unit: 'day',    aggregate: 1,  limit: 90,  days: 90, step: 86400 },
};

async function getJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

function parseOhlcv(body: unknown): Candle[] {
  const rows = (body as { data?: { attributes?: { ohlcv_list?: number[][] } } } | null)?.data?.attributes?.ohlcv_list ?? [];
  return rows
    .filter((r) => Array.isArray(r) && r.length >= 6 && r.slice(0, 6).every((n) => Number.isFinite(n)))
    .map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }))
    .sort((x, y) => x.t - y.t);
}

function parseOhlc(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) return [];
  return (rows as number[][])
    .filter((r) => r.length >= 5 && r.slice(0, 5).every((n) => Number.isFinite(n)))
    .map(([ms, o, h, l, c]) => ({ t: Math.floor(ms / 1000), o, h, l, c, v: 0 }))
    .sort((a, b) => a.t - b.t);
}

function bucketPrices(points: { t: number; p: number; v: number }[], step: number): Candle[] {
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

async function geckoPool(pair: string, tf: Frame): Promise<Candle[]> {
  const f = FRAMES[tf];
  const body = await getJson(`${GT}/networks/solana/pools/${pair}/ohlcv/${f.unit}?aggregate=${f.aggregate}&limit=${f.limit}&currency=usd`);
  return parseOhlcv(body);
}

async function resolvePool(mint: string): Promise<string | null> {
  const body = await getJson(`${GT}/networks/solana/tokens/${mint}/pools?page=1`);
  const pools = (body as { data?: { attributes?: { address?: string; reserve_in_usd?: string | number } }[] } | null)?.data ?? [];
  const best = pools
    .map((p) => ({ address: p.attributes?.address, liq: Number(p.attributes?.reserve_in_usd ?? 0) }))
    .filter((p) => p.address)
    .sort((a, b) => b.liq - a.liq)[0];
  return best?.address ?? null;
}

async function coingeckoChart(mint: string, tf: Frame): Promise<Candle[]> {
  const f = FRAMES[tf];
  const major = majorOf(mint);
  if (major && (tf === '4h' || tf === '1d')) {
    const rows = await getJson(`${CG}/coins/${major.coingeckoId}/ohlc?vs_currency=usd&days=${f.days}`);
    const candles = parseOhlc(rows);
    if (candles.length >= 2) return candles;
  }
  const path = major
    ? `${CG}/coins/${major.coingeckoId}/market_chart?vs_currency=usd&days=${f.days}`
    : `${CG}/coins/solana/contract/${mint}/market_chart?vs_currency=usd&days=${f.days}`;
  const body = await getJson(path) as { prices?: number[][]; total_volumes?: number[][] } | null;
  const prices = body?.prices ?? [];
  if (prices.length < 2) return [];
  const vols = new Map<number, number>((body?.total_volumes ?? []).map(([ms, v]) => [ms, v]));
  const points = prices
    .filter((r) => r.length >= 2 && Number.isFinite(r[0]) && Number.isFinite(r[1]))
    .map(([ms, p]) => ({ t: Math.floor(ms / 1000), p, v: vols.get(ms) ?? 0 }));
  return bucketPrices(points, f.step);
}

export async function fetchCandlesClient(mint: string, pair: string | null, tf: Frame): Promise<Candle[]> {
  const tried = new Set<string>();
  const tryPool = async (pool: string | null | undefined) => {
    if (!pool || tried.has(pool)) return [] as Candle[];
    tried.add(pool);
    return geckoPool(pool, tf);
  };
  let candles = await tryPool(pair);
  if (candles.length < 2) {
    const resolved = await resolvePool(mint);
    const more = await tryPool(resolved);
    if (more.length >= 2) candles = more;
  }
  if (candles.length < 2) {
    const cg = await coingeckoChart(mint, tf);
    if (cg.length >= 2) candles = cg;
  }
  return candles;
}
