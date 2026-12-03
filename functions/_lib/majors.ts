// Activos principales de Solana (BTC, ETH, stables, LSTs…) verificados de origen.
// Precios y logos: API pública de CoinGecko (api.coingecko.com). Sin clave por defecto.
import type { Env } from './env';
import { UA_HEADERS } from './market';

export type Major = { mint: string; symbol: string; name: string; coingeckoId: string; aliases: string[] };

export const MAJORS: Major[] = [
  { mint: 'So11111111111111111111111111111111111111112', symbol: 'SOL', name: 'Solana', coingeckoId: 'solana', aliases: ['sol', 'wsol', 'solana', 'wrapped sol'] },
  { mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC', name: 'USD Coin', coingeckoId: 'usd-coin', aliases: ['usdc'] },
  { mint: 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', symbol: 'USDT', name: 'Tether', coingeckoId: 'tether', aliases: ['usdt', 'tether'] },
  { mint: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', coingeckoId: 'coinbase-wrapped-btc', aliases: ['btc', 'bitcoin', 'cbbtc', 'cb btc'] },
  { mint: '3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh', symbol: 'wBTC', name: 'Wrapped BTC (Wormhole)', coingeckoId: 'wrapped-btc-wormhole', aliases: ['btc', 'bitcoin', 'wbtc', 'wrapped btc', 'wrapped bitcoin'] },
  { mint: '7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs', symbol: 'wETH', name: 'Wrapped ETH (Wormhole)', coingeckoId: 'weth', aliases: ['eth', 'ethereum', 'weth', 'ether', 'wrapped eth', 'wrapped ether'] },
  { mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP', name: 'Jupiter', coingeckoId: 'jupiter-exchange-solana', aliases: ['jup', 'jupiter'] },
  { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', symbol: 'BONK', name: 'Bonk', coingeckoId: 'bonk', aliases: ['bonk'] },
  { mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', symbol: 'WIF', name: 'dogwifhat', coingeckoId: 'dogwifcoin', aliases: ['wif', 'dogwifhat', 'dogwif'] },
  { mint: 'jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL', symbol: 'JTO', name: 'Jito', coingeckoId: 'jito-governance-token', aliases: ['jto', 'jito'] },
  { mint: 'HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3', symbol: 'PYTH', name: 'Pyth Network', coingeckoId: 'pyth-network', aliases: ['pyth'] },
  { mint: '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R', symbol: 'RAY', name: 'Raydium', coingeckoId: 'raydium', aliases: ['ray', 'raydium'] },
  { mint: 'mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So', symbol: 'mSOL', name: 'Marinade Staked SOL', coingeckoId: 'msol', aliases: ['msol', 'marinade'] },
  { mint: 'J1toso1uCk3RLmjj8TicxupWuzVkVLsUsuF2YNc6dxo', symbol: 'jitoSOL', name: 'Jito Staked SOL', coingeckoId: 'jito-staked-sol', aliases: ['jitosol', 'jito sol'] },
];

export const MAJOR_MINTS = new Set(MAJORS.map((m) => m.mint));
export const isMajor = (mint: string) => MAJOR_MINTS.has(mint);
export const majorOf = (mint: string) => MAJORS.find((m) => m.mint === mint);

export function majorsMatching(query: string): Major[] {
  const raw = query.trim();
  if (!raw) return [];
  const byMint = MAJORS.filter((m) => m.mint === raw);
  if (byMint.length) return byMint;
  const q = raw.toLowerCase().replace(/^\$/, '').replace(/\s+/g, ' ');
  const exact = MAJORS.filter((m) => m.symbol.toLowerCase() === q || m.coingeckoId === q || m.aliases.includes(q) || m.name.toLowerCase() === q);
  if (exact.length) return exact;
  if (q.length < 3) return [];
  return MAJORS.filter((m) => m.name.toLowerCase().includes(q) || m.aliases.some((a) => a.includes(q)));
}

export function coinGeckoBase(env: Env) {
  return (env.COINGECKO_API_URL ?? 'https://api.coingecko.com/api/v3').replace(/\/$/, '');
}

export function coinGeckoHeaders(env: Env): Record<string, string> {
  const headers: Record<string, string> = { accept: 'application/json', ...UA_HEADERS };
  const key = env.COINGECKO_API_KEY?.trim();
  if (key) headers[(coinGeckoBase(env).includes('pro-api') ? 'x-cg-pro-api-key' : 'x-cg-demo-api-key')] = key;
  return headers;
}

const CG_BROWSER = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', accept: 'application/json' };

export async function cgJson<T>(env: Env, path: string, ttl = 60): Promise<T | null> {
  const url = `${coinGeckoBase(env)}${path.startsWith('/') ? path : `/${path}`}`;
  const key = `cg:${url}`;
  // Solo se cachean respuestas válidas: un 429 no debe “congelar” el gráfico durante el TTL.
  const mem = (globalThis as { __cgMem?: Map<string, { exp: number; value: unknown }> }).__cgMem ?? ((globalThis as { __cgMem?: Map<string, { exp: number; value: unknown }> }).__cgMem = new Map());
  const hit = mem.get(key);
  if (hit && hit.exp > Date.now()) return hit.value as T;
  try {
    let res = await fetch(url, { headers: { ...coinGeckoHeaders(env), ...CG_BROWSER }, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) {
      // Reintento con la cabecera “bot” por si el UA de navegador se rechaza.
      res = await fetch(url, { headers: coinGeckoHeaders(env), signal: AbortSignal.timeout(12_000) });
    }
    if (!res.ok) {
      console.error('coingecko', res.status, path.split('?')[0]);
      return null;
    }
    const value = (await res.json()) as T;
    mem.set(key, { exp: Date.now() + ttl * 1000, value });
    return value;
  } catch (error) {
    console.error('coingecko', error instanceof Error ? error.message : error, path.split('?')[0]);
    return null;
  }
}

/** Precio USD de los majors vía /simple/price (ids de CoinGecko). */
export async function majorUsdPrices(env: Env): Promise<Map<string, number>> {
  const ids = [...new Set(MAJORS.map((m) => m.coingeckoId))].join(',');
  const data = await cgJson<Record<string, { usd?: number }>>(env, `/simple/price?ids=${ids}&vs_currencies=usd`, 60);
  const out = new Map<string, number>();
  if (!data) return out;
  for (const m of MAJORS) {
    const usd = data[m.coingeckoId]?.usd;
    if (typeof usd === 'number' && Number.isFinite(usd) && usd > 0) out.set(m.mint, usd);
  }
  return out;
}

export async function majorLogoUrl(env: Env, mint: string): Promise<string | null> {
  const major = majorOf(mint);
  if (!major) return null;
  const body = await cgJson<{ image?: { small?: string; thumb?: string } }>(env, `/coins/${major.coingeckoId}?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false`, 3600);
  const url = body?.image?.small || body?.image?.thumb;
  return typeof url === 'string' && url.startsWith('https://') ? url : null;
}
