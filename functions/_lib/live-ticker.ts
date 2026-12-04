// Precio on-chain para la pantalla de operar. Usa SOLANA_RPC_URL (Helius) en el servidor
// y nunca expone la clave. Cubre curva pump.fun, Meteora DBC y PumpSwap (vaults).
import { PublicKey } from '@solana/web3.js';
import type { Env } from './env';
import { rpcWithFallback } from './fees';
import { UA_HEADERS } from './market';

const DEX = 'https://api.dexscreener.com';
const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const PUMP_AMM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const DBC = 'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN';
const DBC_DISC = [213, 224, 5, 209, 98, 69, 119, 92];
const DBC_OFF = { sqrtPrice: 280, isMigrated: 305 } as const;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type LiveTicker = {
  priceUsd: number;
  change24h: number | null;
  volume24h: number | null;
  liquidityUsd: number | null;
  marketCap: number | null;
  pair: string | null;
  dexId: string | null;
  solUsd: number | null;
  source: 'chain' | 'dex' | 'jup';
};

type Acc = { owner: string; data: Uint8Array };

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const signed = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const u64 = (d: Uint8Array, o: number) => {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  return v.getBigUint64(o, true);
};
const u128 = (d: Uint8Array, o: number) => u64(d, o) + (u64(d, o + 8) << 64n);

function asFloat(x: bigint): number {
  if (x <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(x);
  const hex = x.toString(16);
  const keep = hex.slice(0, 13);
  return parseInt(keep, 16) * 2 ** ((hex.length - keep.length) * 4);
}

function pk(data: Uint8Array, off: number): string {
  return new PublicKey(data.slice(off, off + 32)).toBase58();
}

function priceFromSqrtQ64(sqrt: bigint, baseDecimals: number, quoteDecimals = 9): number {
  const ratio = asFloat(sqrt) / asFloat(2n ** 64n);
  const p = ratio * ratio * 10 ** (baseDecimals - quoteDecimals);
  return Number.isFinite(p) && p > 0 ? p : 0;
}

async function rpcAccounts(env: Env, keys: string[]): Promise<(Acc | null)[]> {
  if (keys.length === 0) return [];
  const result = await rpcWithFallback<{ value?: ({ owner?: string; data?: [string, string] } | null)[] }>(
    env, 'getMultipleAccounts', [keys, { encoding: 'base64', commitment: 'confirmed' }],
    (r) => Array.isArray((r as { value?: unknown }).value),
  );
  const rows = result?.value ?? [];
  return keys.map((_, i) => {
    const val = rows[i];
    if (!val?.data?.[0] || !val.owner) return null;
    const bin = atob(val.data[0]);
    const data = new Uint8Array(bin.length);
    for (let j = 0; j < bin.length; j++) data[j] = bin.charCodeAt(j);
    return { owner: val.owner, data };
  });
}

function mintDecimals(acc: Acc | null, fallback: number): number {
  if (!acc || acc.data.length < 45) return fallback;
  const d = acc.data[44]!;
  return d >= 0 && d <= 18 ? d : fallback;
}

function tokenAmount(acc: Acc | null): bigint | null {
  if (!acc || acc.data.length < 72) return null;
  return u64(acc.data, 64);
}

type DexStats = { priceUsd: number; change24h: number | null; volume24h: number | null; liquidityUsd: number | null; marketCap: number | null; pair: string | null; solUsd: number | null; dexId: string | null };

async function fetchDex(env: Env, mint: string): Promise<DexStats | null> {
  try {
    const r = await fetch(`${env.DEXSCREENER_API_URL ?? DEX}/tokens/v1/solana/${mint}`, { signal: AbortSignal.timeout(6_000), headers: { accept: 'application/json', ...UA_HEADERS } });
    if (!r.ok) return null;
    const rows = (await r.json()) as { chainId?: string; dexId?: string; pairAddress?: string; priceUsd?: string | number; priceNative?: string | number; priceChange?: { h24?: number }; volume?: { h24?: number }; liquidity?: { usd?: number }; marketCap?: number; fdv?: number; baseToken?: { address?: string } }[];
    if (!Array.isArray(rows)) return null;
    const sol = rows.filter((p) => (!p.chainId || p.chainId === 'solana') && p.baseToken?.address === mint && num(p.priceUsd));
    sol.sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
    const p = sol[0];
    if (!p) return null;
    const priceUsd = num(p.priceUsd)!;
    const native = num(p.priceNative);
    return {
      priceUsd,
      change24h: signed(p.priceChange?.h24),
      volume24h: num(p.volume?.h24),
      liquidityUsd: num(p.liquidity?.usd),
      marketCap: num(p.marketCap) ?? num(p.fdv),
      pair: p.pairAddress && B58.test(p.pairAddress) ? p.pairAddress : null,
      solUsd: native && native !== priceUsd ? priceUsd / native : null,
      dexId: p.dexId ?? null,
    };
  } catch {
    return null;
  }
}

async function jupUsd(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  try {
    const r = await fetch(`https://lite-api.jup.ag/price/v3?ids=${ids.join(',')}`, { signal: AbortSignal.timeout(6_000), headers: { accept: 'application/json' } });
    if (!r.ok) return out;
    const body = (await r.json()) as Record<string, { usdPrice?: number; price?: number }>;
    for (const id of ids) {
      const p = num(body?.[id]?.usdPrice ?? body?.[id]?.price);
      if (p) out.set(id, p);
    }
  } catch { /* jup opcional */ }
  return out;
}

function quoteUsd(quoteMint: string, priceQuote: number, solUsd: number): number | null {
  if (quoteMint === USDC || quoteMint === USDT) return priceQuote;
  if (quoteMint === SOL) return solUsd > 0 ? priceQuote * solUsd : null;
  return null;
}

function chainPrice(owner: string, data: Uint8Array, baseDecimals: number, solUsd: number): { priceUsd: number; migrated: boolean } | null {
  if (owner === PUMP && data.length >= 49) {
    const virtualToken = u64(data, 8);
    const virtualSol = u64(data, 16);
    const complete = data[48] === 1;
    if (virtualToken === 0n || virtualSol === 0n) return complete ? { priceUsd: 0, migrated: true } : null;
    const priceSol = asFloat(virtualSol) / asFloat(virtualToken) * 10 ** (baseDecimals - 9);
    if (!(priceSol > 0) || !(solUsd > 0)) return null;
    return { priceUsd: priceSol * solUsd, migrated: complete };
  }
  if (owner === DBC && data.length > DBC_OFF.isMigrated) {
    for (let i = 0; i < 8; i++) if (data[i] !== DBC_DISC[i]) return null;
    const migrated = data[DBC_OFF.isMigrated] === 1;
    const priceSol = priceFromSqrtQ64(u128(data, DBC_OFF.sqrtPrice), baseDecimals);
    if (!(priceSol > 0) || !(solUsd > 0)) return migrated ? { priceUsd: 0, migrated: true } : null;
    return { priceUsd: priceSol * solUsd, migrated };
  }
  return null;
}

function parsePumpAmm(data: Uint8Array): { baseMint: string; quoteMint: string; baseVault: string; quoteVault: string } | null {
  if (data.length < 203) return null;
  try {
    return { baseMint: pk(data, 43), quoteMint: pk(data, 75), baseVault: pk(data, 139), quoteVault: pk(data, 171) };
  } catch {
    return null;
  }
}

export async function liveTicker(env: Env, mint: string, pairHint?: string | null): Promise<LiveTicker | null> {
  const dex = await fetchDex(env, mint);
  const pair = (pairHint && B58.test(pairHint) ? pairHint : null) || dex?.pair || null;
  const prices = await jupUsd([mint, SOL]);
  let solUsd = prices.get(SOL) ?? dex?.solUsd ?? 0;

  let priceUsd: number | null = null;
  let source: LiveTicker['source'] = 'dex';

  if (pair) {
    const [poolAcc, mintAcc] = await rpcAccounts(env, [pair, mint]);
    const baseDec = mintDecimals(mintAcc, 6);
    if (poolAcc?.owner === PUMP_AMM) {
      const amm = parsePumpAmm(poolAcc.data);
      if (amm) {
        const [baseV, quoteV, quoteMintAcc] = await rpcAccounts(env, [amm.baseVault, amm.quoteVault, amm.quoteMint]);
        const baseAmt = tokenAmount(baseV);
        const quoteAmt = tokenAmount(quoteV);
        const quoteDec = mintDecimals(quoteMintAcc, amm.quoteMint === SOL ? 9 : 6);
        if (baseAmt && quoteAmt && baseAmt > 0n && quoteAmt > 0n) {
          const priceQuote = (asFloat(quoteAmt) / 10 ** quoteDec) / (asFloat(baseAmt) / 10 ** baseDec);
          const usd = quoteUsd(amm.quoteMint, priceQuote, solUsd);
          if (usd && usd > 0) { priceUsd = usd; source = 'chain'; }
        }
      }
    } else if (poolAcc && (poolAcc.owner === PUMP || poolAcc.owner === DBC)) {
      const c = chainPrice(poolAcc.owner, poolAcc.data, baseDec, solUsd);
      if (c && !c.migrated && c.priceUsd > 0) { priceUsd = c.priceUsd; source = 'chain'; }
    }
  }

  if (priceUsd == null) {
    const jp = prices.get(mint);
    if (jp) { priceUsd = jp; source = 'jup'; }
    else if (dex) { priceUsd = dex.priceUsd; source = 'dex'; }
  }
  if (priceUsd == null || !(priceUsd > 0)) return null;

  const marketCap = dex?.marketCap && dex.priceUsd
    ? dex.marketCap * (priceUsd / dex.priceUsd)
    : null;

  return {
    priceUsd,
    change24h: dex?.change24h ?? null,
    volume24h: dex?.volume24h ?? null,
    liquidityUsd: dex?.liquidityUsd ?? null,
    marketCap,
    pair: pair ?? null,
    dexId: dex?.dexId ?? null,
    solUsd: solUsd > 0 ? solUsd : null,
    source,
  };
}
