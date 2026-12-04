// Precio en vivo en la pantalla de operar.
// 1) Poll siempre ~2 s: primero /api/tokens/:mint/live (Helius en el servidor, sin exponer la clave),
//    si falla DexScreener o Jupiter desde el navegador.
// 2) WS público (IP del usuario) para ticks más rápidos: curva pump.fun, Meteora DBC y vaults de PumpSwap.
import { useEffect, useState } from 'react';
import type { Candle, Frame } from '@/lib/chart-client';

const RPC_HTTP = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];
const RPC_WS = ['wss://solana-rpc.publicnode.com', 'wss://api.mainnet-beta.solana.com'];
const DEX = 'https://api.dexscreener.com';
const JUP_V3 = 'https://lite-api.jup.ag/price/v3';
const JUP_V2 = 'https://lite-api.jup.ag/price/v2';
const SOL = 'So11111111111111111111111111111111111111112';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const USDT = 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB';
const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const PUMP_AMM = 'pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA';
const DBC = 'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN';
const DBC_DISC = [213, 224, 5, 209, 98, 69, 119, 92];
const DBC_OFF = { sqrtPrice: 280, isMigrated: 305 } as const;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const B58_ABC = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export const FRAME_STEP: Record<Frame, number> = {
  '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400,
};

export type LiveQuote = {
  priceUsd: number | null;
  change24h: number | null;
  volume24h: number | null;
  liquidityUsd: number | null;
  marketCap: number | null;
  at: number;
  live: boolean;
  source: 'ws' | 'poll' | 'chain' | null;
  pair: string | null;
};

const EMPTY: LiveQuote = { priceUsd: null, change24h: null, volume24h: null, liquidityUsd: null, marketCap: null, at: 0, live: false, source: null, pair: null };

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const signed = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

function abortIn(ms: number): { signal: AbortSignal; done: () => void } {
  const c = new AbortController();
  const t = window.setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => window.clearTimeout(t) };
}

async function getJson(url: string): Promise<unknown | null> {
  const ac = abortIn(8_000);
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: ac.signal });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  } finally {
    ac.done();
  }
}

function b58enc(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i]!;
    for (let j = 0; j < digits.length; j++) {
      const x = digits[j]! * 256 + carry;
      digits[j] = x % 58;
      carry = (x / 58) | 0;
    }
    while (carry) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = '1'.repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += B58_ABC[digits[i]!];
  return out;
}

function b64(data: string): Uint8Array {
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const u64 = (d: Uint8Array, o: number) => new DataView(d.buffer, d.byteOffset, d.byteLength).getBigUint64(o, true);
const u128 = (d: Uint8Array, o: number) => u64(d, o) + (u64(d, o + 8) << 64n);

function asFloat(x: bigint): number {
  if (x <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(x);
  const hex = x.toString(16);
  const keep = hex.slice(0, 13);
  return parseInt(keep, 16) * 2 ** ((hex.length - keep.length) * 4);
}

function priceFromSqrtQ64(sqrt: bigint, baseDecimals: number, quoteDecimals = 9): number {
  const ratio = asFloat(sqrt) / asFloat(2n ** 64n);
  const p = ratio * ratio * 10 ** (baseDecimals - quoteDecimals);
  return Number.isFinite(p) && p > 0 ? p : 0;
}

export type CurvePrice = { priceSol: number; marketCapSol: number | null; migrated: boolean; kind: 'pump' | 'dbc' };

export function priceFromAccount(owner: string, data: Uint8Array, baseDecimals = 6): CurvePrice | null {
  if (data.length < 49) return null;
  if (owner === PUMP) {
    const virtualToken = u64(data, 8);
    const virtualSol = u64(data, 16);
    const supply = u64(data, 40);
    const complete = data[48] === 1;
    if (virtualToken === 0n || virtualSol === 0n) return complete ? { priceSol: 0, marketCapSol: null, migrated: true, kind: 'pump' } : null;
    const priceSol = asFloat(virtualSol) / asFloat(virtualToken) * 10 ** (baseDecimals - 9);
    if (!(priceSol > 0)) return null;
    const tokens = supply > 0n ? asFloat(supply) / 10 ** baseDecimals : null;
    return { priceSol, marketCapSol: tokens ? priceSol * tokens : null, migrated: complete, kind: 'pump' };
  }
  if (owner === DBC) {
    if (data.length <= DBC_OFF.isMigrated) return null;
    for (let i = 0; i < 8; i++) if (data[i] !== DBC_DISC[i]) return null;
    const migrated = data[DBC_OFF.isMigrated] === 1;
    const priceSol = priceFromSqrtQ64(u128(data, DBC_OFF.sqrtPrice), baseDecimals);
    if (!(priceSol > 0)) return migrated ? { priceSol: 0, marketCapSol: null, migrated: true, kind: 'dbc' } : null;
    return { priceSol, marketCapSol: null, migrated, kind: 'dbc' };
  }
  return null;
}

export function parsePumpAmm(data: Uint8Array): { baseMint: string; quoteMint: string; baseVault: string; quoteVault: string } | null {
  if (data.length < 203) return null;
  try {
    return {
      baseMint: b58enc(data.slice(43, 75)),
      quoteMint: b58enc(data.slice(75, 107)),
      baseVault: b58enc(data.slice(139, 171)),
      quoteVault: b58enc(data.slice(171, 203)),
    };
  } catch {
    return null;
  }
}

function tokenAmount(data: Uint8Array): bigint | null {
  return data.length >= 72 ? u64(data, 64) : null;
}
function mintDecimals(data: Uint8Array, fallback: number): number {
  if (data.length < 45) return fallback;
  const d = data[44]!;
  return d >= 0 && d <= 18 ? d : fallback;
}

function ammPriceUsd(baseAmt: bigint, quoteAmt: bigint, baseDec: number, quoteDec: number, quoteMint: string, solUsd: number): number | null {
  if (baseAmt <= 0n || quoteAmt <= 0n) return null;
  const priceQuote = (asFloat(quoteAmt) / 10 ** quoteDec) / (asFloat(baseAmt) / 10 ** baseDec);
  if (!(priceQuote > 0)) return null;
  if (quoteMint === USDC || quoteMint === USDT) return priceQuote;
  if (quoteMint === SOL) return solUsd > 0 ? priceQuote * solUsd : null;
  return null;
}

type Acc = { owner: string; data: Uint8Array } | null;

async function rpcAccounts(keys: string[]): Promise<(Acc)[]> {
  if (keys.length === 0) return [];
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getMultipleAccounts', params: [keys, { encoding: 'base64', commitment: 'confirmed' }] });
  for (const url of RPC_HTTP) {
    const ac = abortIn(8_000);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: ac.signal });
      if (!res.ok) continue;
      const json = await res.json() as { result?: { value?: ({ owner?: string; data?: [string, string] } | null)[] } };
      return keys.map((_, i) => {
        const val = json.result?.value?.[i];
        if (!val?.data?.[0] || !val.owner) return null;
        return { owner: val.owner, data: b64(val.data[0]) };
      });
    } catch { /* siguiente RPC */ } finally { ac.done(); }
  }
  return keys.map(() => null);
}

type DexStats = { priceUsd: number; change24h: number | null; volume24h: number | null; liquidityUsd: number | null; marketCap: number | null; pair: string | null; solUsd: number | null; dexId: string | null };

function pickDexPair(body: unknown, mint?: string): DexStats | null {
  const rows = Array.isArray(body) ? body : (body as { pairs?: unknown[] } | null)?.pairs;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const sol = rows
    .map((p) => p as { chainId?: string; chain?: string; dexId?: string; pairAddress?: string; priceUsd?: string | number; priceNative?: string | number; priceChange?: { h24?: number }; volume?: { h24?: number }; liquidity?: { usd?: number }; marketCap?: number; fdv?: number; baseToken?: { address?: string } })
    .filter((p) => (p.chainId === 'solana' || p.chain === 'solana' || !p.chainId) && num(p.priceUsd) && (!mint || !p.baseToken?.address || p.baseToken.address === mint));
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
}

async function fetchDex(mint: string): Promise<DexStats | null> {
  const a = pickDexPair(await getJson(`${DEX}/latest/dex/tokens/${mint}`), mint);
  if (a) return a;
  return pickDexPair(await getJson(`${DEX}/tokens/v1/solana/${mint}`), mint);
}

async function fetchJupPrice(ids: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const q = ids.join(',');
  const v3 = await getJson(`${JUP_V3}?ids=${q}`) as Record<string, { usdPrice?: number; price?: number }> | null;
  if (v3 && typeof v3 === 'object') {
    for (const id of ids) {
      const p = num(v3[id]?.usdPrice ?? v3[id]?.price);
      if (p) out.set(id, p);
    }
    if (out.size) return out;
  }
  const v2 = await getJson(`${JUP_V2}?ids=${q}`) as { data?: Record<string, { price?: string | number }> } | null;
  for (const id of ids) {
    const p = num(v2?.data?.[id]?.price);
    if (p) out.set(id, p);
  }
  return out;
}

export function applyLiveCandle(candles: Candle[], price: number | null, atMs: number, tf: Frame): Candle[] {
  if (!price || price <= 0 || !Number.isFinite(price) || !atMs) return candles;
  const step = FRAME_STEP[tf];
  const t = Math.floor(atMs / 1000 / step) * step;
  if (candles.length === 0) {
    return [
      { t: t - step, o: price, h: price, l: price, c: price, v: 0 },
      { t, o: price, h: price, l: price, c: price, v: 0 },
    ];
  }
  const out = candles.slice();
  const last = out[out.length - 1]!;
  if (t < last.t) return out;
  if (t === last.t) {
    out[out.length - 1] = { ...last, h: Math.max(last.h, price), l: Math.min(last.l, price), c: price };
    return out;
  }
  out.push({ t, o: last.c, h: Math.max(last.c, price), l: Math.min(last.c, price), c: price, v: 0 });
  return out;
}

type ApiTick = { priceUsd: number; change24h: number | null; volume24h: number | null; liquidityUsd: number | null; marketCap: number | null; pair: string | null; solUsd: number | null; source: 'chain' | 'dex' | 'jup' };

async function fetchApiLive(mint: string, pair: string | null): Promise<ApiTick | null> {
  const q = pair ? `?pair=${encodeURIComponent(pair)}` : '';
  const body = await getJson(`/api/tokens/${mint}/live${q}`);
  const t = body as Partial<ApiTick> | null;
  const priceUsd = num(t?.priceUsd);
  if (!t || !priceUsd) return null;
  return {
    priceUsd,
    change24h: t.change24h ?? null,
    volume24h: num(t.volume24h),
    liquidityUsd: num(t.liquidityUsd),
    marketCap: num(t.marketCap),
    pair: t.pair && B58.test(t.pair) ? t.pair : null,
    solUsd: num(t.solUsd),
    source: t.source === 'chain' || t.source === 'jup' ? t.source : 'dex',
  };
}

export function useLiveToken(mint: string | null, opts: { pair?: string | null; pool?: string | null; decimals?: number | null; enabled?: boolean } = {}): LiveQuote {
  const [q, setQ] = useState<LiveQuote>(EMPTY);
  const pairHint = opts.pair && B58.test(opts.pair) ? opts.pair : null;
  const poolHint = opts.pool && B58.test(opts.pool) ? opts.pool : null;
  const decimals = opts.decimals && opts.decimals >= 0 && opts.decimals <= 18 ? opts.decimals : 6;
  const enabled = (opts.enabled ?? true) && Boolean(mint);

  useEffect(() => {
    if (!mint) { setQ(EMPTY); return; }
    if (!enabled) { setQ((prev) => prev.live ? { ...prev, live: false } : prev); return; }
    let stop = false;
    let ws: WebSocket | null = null;
    let pollTimer = 0;
    let retryTimer = 0;
    let wsRetry = 0;
    let pollDelay = 2_000;
    let solUsd = 0;
    let pair = pairHint || poolHint;
    let lastMcBase: { mc: number; price: number } | null = null;

    const bump = (patch: Partial<LiveQuote>) => {
      if (stop) return;
      setQ((prev) => {
        const next: LiveQuote = { ...prev, at: patch.at ?? Date.now() };
        if (patch.priceUsd !== undefined) next.priceUsd = patch.priceUsd;
        if (patch.change24h !== undefined) next.change24h = patch.change24h;
        if (patch.volume24h !== undefined) next.volume24h = patch.volume24h;
        if (patch.liquidityUsd !== undefined) next.liquidityUsd = patch.liquidityUsd;
        if (patch.marketCap !== undefined) next.marketCap = patch.marketCap;
        if (patch.live !== undefined) next.live = patch.live;
        if (patch.source !== undefined) next.source = patch.source;
        if (patch.pair !== undefined) next.pair = patch.pair;
        if (next.priceUsd && lastMcBase && lastMcBase.price > 0 && next.marketCap == null) {
          next.marketCap = lastMcBase.mc * (next.priceUsd / lastMcBase.price);
        }
        return next;
      });
    };

    const setPrice = (priceUsd: number, source: LiveQuote['source'], extra?: Partial<LiveQuote>) => {
      if (!(priceUsd > 0)) return;
      let marketCap = extra?.marketCap ?? undefined;
      if (marketCap == null && lastMcBase && lastMcBase.price > 0) marketCap = lastMcBase.mc * (priceUsd / lastMcBase.price);
      bump({ priceUsd, live: true, source, marketCap, ...extra, at: Date.now() });
    };

    const pollOnce = async () => {
      const api = await fetchApiLive(mint, pair);
      if (stop) return false;
      if (api) {
        pollDelay = 2_000;
        if (api.solUsd) solUsd = api.solUsd;
        if (api.pair) pair = pair || api.pair;
        if (api.marketCap && api.priceUsd) lastMcBase = { mc: api.marketCap, price: api.priceUsd };
        setPrice(api.priceUsd, api.source === 'chain' ? 'chain' : 'poll', {
          change24h: api.change24h,
          volume24h: api.volume24h,
          liquidityUsd: api.liquidityUsd,
          marketCap: api.marketCap,
          pair: api.pair ?? pair ?? null,
        });
        return true;
      }
      const dex = await fetchDex(mint);
      if (stop) return false;
      if (dex) {
        pollDelay = 2_000;
        if (dex.solUsd) solUsd = dex.solUsd;
        if (dex.pair) pair = pair || dex.pair;
        if (dex.marketCap && dex.priceUsd) lastMcBase = { mc: dex.marketCap, price: dex.priceUsd };
        // DexScreener a menudo va atrasado: no pisa un precio más fresco de WS/cadena.
        setQ((prev) => {
          const stale = prev.source === 'ws' || prev.source === 'chain';
          const priceUsd = stale && prev.priceUsd ? prev.priceUsd : dex.priceUsd;
          const marketCap = dex.marketCap && dex.priceUsd ? dex.marketCap * (priceUsd / dex.priceUsd) : dex.marketCap;
          return {
            ...prev,
            priceUsd,
            change24h: dex.change24h,
            volume24h: dex.volume24h,
            liquidityUsd: dex.liquidityUsd,
            marketCap,
            live: true,
            source: stale ? prev.source : 'poll',
            pair: dex.pair ?? pair ?? null,
            at: Date.now(),
          };
        });
        return true;
      }
      const prices = await fetchJupPrice([mint, SOL]);
      if (stop) return false;
      const p = prices.get(mint);
      const s = prices.get(SOL);
      if (s) solUsd = s;
      if (p) {
        pollDelay = 2_000;
        setPrice(p, 'poll');
        return true;
      }
      pollDelay = Math.min(15_000, Math.round(pollDelay * 1.8));
      return false;
    };

    type AmmState = { baseVault: string; quoteVault: string; baseAmt: bigint; quoteAmt: bigint; baseDec: number; quoteDec: number; quoteMint: string };
    let amm: AmmState | null = null;

    const applyAmm = (vault: string, data: Uint8Array) => {
      if (!amm) return;
      const amt = tokenAmount(data);
      if (amt == null) return;
      if (vault === amm.baseVault) amm.baseAmt = amt;
      else if (vault === amm.quoteVault) amm.quoteAmt = amt;
      else return;
      const usd = ammPriceUsd(amm.baseAmt, amm.quoteAmt, amm.baseDec, amm.quoteDec, amm.quoteMint, solUsd);
      if (usd) setPrice(usd, 'ws', { pair: pair ?? null });
    };

    const applyCurve = (owner: string, data: Uint8Array) => {
      const c = priceFromAccount(owner, data, decimals);
      if (!c || c.migrated || !(c.priceSol > 0) || !(solUsd > 0)) return false;
      setPrice(c.priceSol * solUsd, 'ws', { pair: pair ?? null, marketCap: c.marketCapSol && solUsd ? c.marketCapSol * solUsd : undefined });
      return true;
    };

    const openWs = (keys: string[], kind: 'curve' | 'amm') => {
      if (stop || document.hidden || keys.length === 0) return;
      const url = RPC_WS[Math.min(wsRetry, RPC_WS.length - 1)]!;
      try { ws?.close(); } catch { /* */ }
      const sock = new WebSocket(url);
      ws = sock;
      const subToKey = new Map<number, string>();
      sock.onopen = () => {
        wsRetry = 0;
        keys.forEach((key, i) => {
          sock.send(JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'accountSubscribe', params: [key, { encoding: 'base64', commitment: 'confirmed' }] }));
        });
      };
      sock.onmessage = (ev) => {
        if (stop) return;
        try {
          const msg = JSON.parse(String(ev.data)) as { id?: number; result?: number; method?: string; params?: { subscription?: number; result?: { value?: { owner?: string; data?: [string, string] } } } };
          if (typeof msg.id === 'number' && typeof msg.result === 'number') {
            const key = keys[msg.id - 1];
            if (key) subToKey.set(msg.result, key);
            return;
          }
          if (msg.method !== 'accountNotification') return;
          const val = msg.params?.result?.value;
          const key = msg.params?.subscription != null ? subToKey.get(msg.params.subscription) : undefined;
          if (!val?.data?.[0]) return;
          const data = b64(val.data[0]);
          if (kind === 'amm' && key) applyAmm(key, data);
          else if (val.owner) applyCurve(val.owner, data);
        } catch { /* paquete inválido */ }
      };
      sock.onclose = () => {
        if (stop || document.hidden || ws !== sock) return;
        wsRetry += 1;
        const wait = Math.min(15_000, 800 * 2 ** Math.min(wsRetry, 4));
        retryTimer = window.setTimeout(() => { if (!stop && !document.hidden) openWs(keys, kind); }, wait);
      };
    };

    const attachWs = async () => {
      const candidates = [poolHint, pairHint, pair].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i);
      for (const key of candidates) {
        if (stop) return;
        const [acc] = await rpcAccounts([key]);
        if (!acc) continue;
        if (acc.owner === PUMP || acc.owner === DBC) {
          const c = priceFromAccount(acc.owner, acc.data, decimals);
          if (!c || c.migrated) continue;
          if (solUsd <= 0) {
            const prices = await fetchJupPrice([SOL]);
            const s = prices.get(SOL);
            if (s) solUsd = s;
          }
          applyCurve(acc.owner, acc.data);
          openWs([key], 'curve');
          return;
        }
        if (acc.owner === PUMP_AMM) {
          const parsed = parsePumpAmm(acc.data);
          if (!parsed) continue;
          const [baseV, quoteV, quoteMintAcc] = await rpcAccounts([parsed.baseVault, parsed.quoteVault, parsed.quoteMint]);
          if (!baseV || !quoteV) continue;
          const baseAmt = tokenAmount(baseV.data);
          const quoteAmt = tokenAmount(quoteV.data);
          if (baseAmt == null || quoteAmt == null) continue;
          const quoteDec = mintDecimals(quoteMintAcc?.data ?? new Uint8Array(), parsed.quoteMint === SOL ? 9 : 6);
          if (parsed.quoteMint === SOL && solUsd <= 0) {
            const prices = await fetchJupPrice([SOL]);
            const s = prices.get(SOL);
            if (s) solUsd = s;
          }
          amm = { baseVault: parsed.baseVault, quoteVault: parsed.quoteVault, baseAmt, quoteAmt, baseDec: decimals, quoteDec, quoteMint: parsed.quoteMint };
          const usd = ammPriceUsd(baseAmt, quoteAmt, decimals, quoteDec, parsed.quoteMint, solUsd);
          if (usd) setPrice(usd, 'ws', { pair: key });
          pair = pair || key;
          openWs([parsed.baseVault, parsed.quoteVault], 'amm');
          return;
        }
      }
    };

    const start = () => {
      if (stop) return;
      void (async () => {
        await pollOnce();
        if (stop || document.hidden) return;
        await attachWs();
      })();
      const schedulePoll = () => {
        pollTimer = window.setTimeout(async () => {
          if (stop || document.hidden) return;
          await pollOnce();
          if (!stop && !document.hidden) schedulePoll();
        }, pollDelay);
      };
      schedulePoll();
    };

    const onVis = () => {
      if (document.hidden) {
        window.clearTimeout(pollTimer);
        window.clearTimeout(retryTimer);
        try { ws?.close(); } catch { /* */ }
        ws = null;
        if (!stop) setQ((prev) => ({ ...prev, live: false }));
      } else {
        start();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    if (!document.hidden) start();
    else setQ(EMPTY);

    return () => {
      stop = true;
      document.removeEventListener('visibilitychange', onVis);
      window.clearTimeout(pollTimer);
      window.clearTimeout(retryTimer);
      try { ws?.close(); } catch { /* */ }
    };
  }, [enabled, mint, pairHint, poolHint, decimals]);

  return q;
}
