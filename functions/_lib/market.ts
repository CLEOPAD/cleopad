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

export const UA_HEADERS = { 'user-agent': 'Mozilla/5.0 (compatible; CLEOPAD/1.0; +https://cleopad.pages.dev)' };

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000), headers: { accept: 'application/json', ...UA_HEADERS } });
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

type JupToken = { id?: string; name?: string; symbol?: string; icon?: string; usdPrice?: number; liquidity?: number; mcap?: number; fdv?: number; firstPool?: { id?: string; createdAt?: string }; stats1h?: { priceChange?: number; numBuys?: number; numSells?: number }; stats24h?: { priceChange?: number; buyVolume?: number; sellVolume?: number; numBuys?: number; numSells?: number } };

async function jupiterMarket(kind: 'explore' | 'live'): Promise<MarketToken[]> {
  const paths = kind === 'live' ? ['toptrending/1h?limit=40'] : ['recent?limit=30', 'toptrending/1h?limit=30'];
  const lists = await Promise.all(paths.map((path) => getJson<JupToken[]>(`https://lite-api.jup.ag/tokens/v2/${path}`).catch(() => [] as JupToken[])));
  const seen = new Set<string>();
  return lists.flat().flatMap((t): MarketToken[] => {
    if (!t.id || seen.has(t.id) || !t.name || !t.symbol || !(num(t.usdPrice) > 0)) return [];
    seen.add(t.id);
    const created = t.firstPool?.createdAt ? Date.parse(t.firstPool.createdAt) : NaN;
    const s24 = t.stats24h;
    return [{
      address: t.id, pairAddress: t.firstPool?.id ?? '', name: t.name, symbol: t.symbol, priceUsd: num(t.usdPrice),
      change24h: num(s24?.priceChange), volume24h: num(s24?.buyVolume) + num(s24?.sellVolume), liquidityUsd: num(t.liquidity),
      marketCap: Number.isFinite(num(t.mcap)) && num(t.mcap) > 0 ? num(t.mcap) : Number.isFinite(num(t.fdv)) && num(t.fdv) > 0 ? num(t.fdv) : null,
      imageUrl: t.icon ?? null, pairCreatedAt: Number.isFinite(created) ? created : null,
      change1h: typeof t.stats1h?.priceChange === 'number' ? t.stats1h.priceChange : null,
      buys24h: typeof s24?.numBuys === 'number' ? s24.numBuys : null, sells24h: typeof s24?.numSells === 'number' ? s24.numSells : null,
    }];
  }).slice(0, 45);
}

async function fetchMarket(kind: 'explore' | 'live'): Promise<MarketToken[]> {
  const paths = kind === 'live' ? ['/token-boosts/top/v1'] : ['/token-profiles/latest/v1', '/token-boosts/top/v1'];
  let refs: DexTokenRef[];
  try {
    refs = (await Promise.all(paths.map((path) => getJson<DexTokenRef[]>(`${DEX_API}${path}`)))).flat();
  } catch (error) {
    // DexScreener limita (error 1015 / 429) las IP compartidas de Cloudflare Workers: la lista completa sale de Jupiter (precio, liquidez, volumen, pool).
    const fallback = await jupiterMarket(kind);
    if (fallback.length === 0) throw error;
    return fallback;
  }
  const addresses = [...new Set(refs.filter((r) => r.chainId === 'solana' && r.tokenAddress).map((r) => r.tokenAddress as string))].slice(0, 45);
  if (addresses.length === 0) return [];

  let pairs: DexPair[];
  try { pairs = await loadPairs(addresses); } catch (error) {
    const fallback = await jupiterMarket(kind);
    if (fallback.length === 0) throw error;
    return fallback;
  }
  const best = new Map<string, DexPair>();
  for (const pair of pairs) {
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
export async function getSolBalance(address: string, rpcOverride?: string, cluster?: string) {
  if (!BASE58.test(address)) throw new HttpError(400, 'La dirección de wallet Solana no es válida.');
  return cached(`balance:${address}`, 15, async () => {
    const endpoints = [...(rpcOverride ? [rpcOverride] : []), ...(cluster === 'devnet' ? ['https://api.devnet.solana.com'] : PUBLIC_RPCS)];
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
