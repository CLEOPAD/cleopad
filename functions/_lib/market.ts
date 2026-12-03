import { cached } from './cache';
import { HttpError } from './env';

const DEX_API = 'https://api.dexscreener.com';

type DexTokenRef = { chainId?: string; tokenAddress?: string };
type DexPair = {
  chainId?: string;
  pairAddress?: string;
  baseToken?: { address?: string; name?: string; symbol?: string };
  priceUsd?: string;
  priceChange?: { h1?: number; h24?: number };
  volume?: { h24?: number };
  txns?: { h24?: { buys?: number; sells?: number } };
  pairCreatedAt?: number;
  liquidity?: { usd?: number };
  marketCap?: number;
  fdv?: number;
  info?: { imageUrl?: string };
};

export type MarketToken = {
  address: string;
  pairAddress: string;
  name: string;
  symbol: string;
  priceUsd: number;
  change24h: number;
  volume24h: number;
  liquidityUsd: number;
  marketCap: number | null;
  imageUrl: string | null;
  /** Momento de creación del par (ms epoch) y señales rápidas para el feed de nuevos/tendencia. */
  pairCreatedAt?: number | null;
  change1h?: number | null;
  buys24h?: number | null;
  sells24h?: number | null;
};

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000), headers: { accept: 'application/json' } });
  if (!response.ok) throw new HttpError(502, `DexScreener respondió HTTP ${response.status}.`);
  return (await response.json()) as T;
}

const num = (value: unknown): number => {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

async function loadPairs(addresses: string[]): Promise<DexPair[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < addresses.length; i += 30) chunks.push(addresses.slice(i, i + 30));
  const results = await Promise.all(chunks.map((chunk) => getJson<DexPair[]>(`${DEX_API}/tokens/v1/solana/${chunk.join(',')}`)));
  return results.flat();
}

async function fetchMarket(kind: 'explore' | 'live'): Promise<MarketToken[]> {
  const paths = kind === 'live' ? ['/token-boosts/top/v1'] : ['/token-profiles/latest/v1', '/token-boosts/top/v1'];
  const refs = (await Promise.all(paths.map((path) => getJson<DexTokenRef[]>(`${DEX_API}${path}`)))).flat();
  const addresses = [
    ...new Set(refs.filter((r) => r.chainId === 'solana' && r.tokenAddress).map((r) => r.tokenAddress as string)),
  ].slice(0, 45);
  if (addresses.length === 0) return [];

  const best = new Map<string, DexPair>();
  for (const pair of await loadPairs(addresses)) {
    const address = pair.baseToken?.address;
    if (!address || pair.chainId !== 'solana') continue;
    const current = best.get(address);
    if (!current || num(pair.liquidity?.usd) > num(current.liquidity?.usd)) best.set(address, pair);
  }

  const ordered = kind === 'live' ? addresses.slice().reverse() : addresses;
  return ordered.flatMap((address): MarketToken[] => {
    const pair = best.get(address);
    if (!pair?.baseToken?.name || !pair.baseToken.symbol || !pair.pairAddress || num(pair.priceUsd) <= 0) return [];
    const cap = pair.marketCap ?? pair.fdv;
    return [
      {
        address,
        pairAddress: pair.pairAddress,
        name: pair.baseToken.name,
        symbol: pair.baseToken.symbol,
        priceUsd: num(pair.priceUsd),
        change24h: num(pair.priceChange?.h24),
        volume24h: num(pair.volume?.h24),
        liquidityUsd: num(pair.liquidity?.usd),
        marketCap: typeof cap === 'number' && Number.isFinite(cap) ? cap : null,
        imageUrl: pair.info?.imageUrl ?? null,
        pairCreatedAt: typeof pair.pairCreatedAt === 'number' ? pair.pairCreatedAt : null,
        change1h: typeof pair.priceChange?.h1 === 'number' ? pair.priceChange.h1 : null,
        buys24h: typeof pair.txns?.h24?.buys === 'number' ? pair.txns.h24.buys : null,
        sells24h: typeof pair.txns?.h24?.sells === 'number' ? pair.txns.h24.sells : null,
      },
    ];
  });
}

export const getMarket = (kind: 'explore' | 'live') => cached(`market:${kind}`, 25, () => fetchMarket(kind));

export const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const PUBLIC_RPCS = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com', 'https://api.mainnet.solana.com'];

async function rpcGetBalance(rpc: string, address: string): Promise<number> {
  const response = await fetch(rpc, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'cleopad-balance', method: 'getBalance', params: [address, { commitment: 'confirmed' }] }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`RPC HTTP ${response.status}`);
  const payload = (await response.json()) as { result?: { value?: number }; error?: { message?: string } };
  const lamports = payload.result?.value;
  if (payload.error || typeof lamports !== 'number' || !Number.isSafeInteger(lamports) || lamports < 0) {
    throw new Error(payload.error?.message ?? 'Respuesta inválida del RPC');
  }
  return lamports;
}

/** Saldo SOL real. Usa SOLANA_RPC_URL si existe (p. ej. Helius gratis) y si no, RPC públicos con respaldo. */
export async function getSolBalance(address: string, rpcOverride?: string) {
  if (!BASE58.test(address)) throw new HttpError(400, 'La dirección de wallet Solana no es válida.');
  return cached(`balance:${address}`, 15, async () => {
    const endpoints = [...(rpcOverride ? [rpcOverride] : []), ...PUBLIC_RPCS];
    for (const rpc of endpoints) {
      try {
        const lamports = await rpcGetBalance(rpc, address);
        return { address, lamports, sol: lamports / 1_000_000_000 };
      } catch (error) {
        console.error('solana rpc failed', new URL(rpc).host, error instanceof Error ? error.message : error);
      }
    }
    throw new HttpError(502, 'No se pudo consultar el saldo en Solana mainnet. Inténtalo de nuevo.');
  });
}
