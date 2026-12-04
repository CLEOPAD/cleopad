// Precio en vivo en la pantalla de operar. El navegador se suscribe al pool/curva
// (WebSocket público, IP del usuario, sin la clave de Helius) y calcula el precio
// por reservas (pump.fun y Meteora DBC). Si no se puede, pide DexScreener o Jupiter cada ~2 s.
import { useEffect, useState } from 'react';
import type { Candle, Frame } from '@/lib/chart-client';

const RPC_HTTP = ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'];
const RPC_WS = ['wss://solana-rpc.publicnode.com', 'wss://api.mainnet-beta.solana.com'];
const DEX = 'https://api.dexscreener.com';
const JUP_V3 = 'https://lite-api.jup.ag/price/v3';
const JUP_V2 = 'https://lite-api.jup.ag/price/v2';
const SOL = 'So11111111111111111111111111111111111111112';
const PUMP = '6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const DBC = 'dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN';
const DBC_DISC = [213, 224, 5, 209, 98, 69, 119, 92];
// VirtualPool (Anchor disc 8 + poolState bytemuck/repr C): ver IDL de Meteora DBC.
const DBC_OFF = { quoteReserve: 240, sqrtPrice: 280, isMigrated: 305 } as const;
const B58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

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
  source: 'ws' | 'poll' | null;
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

async function getJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

type DexStats = { priceUsd: number; change24h: number | null; volume24h: number | null; liquidityUsd: number | null; marketCap: number | null; pair: string | null; solUsd: number | null; dexId: string | null };

function pickDexPair(body: unknown): DexStats | null {
  const rows = Array.isArray(body) ? body
    : (body as { pairs?: unknown[] } | null)?.pairs;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const sol = rows
    .map((p) => p as { chainId?: string; chain?: string; dexId?: string; pairAddress?: string; priceUsd?: string | number; priceNative?: string | number; priceChange?: { h24?: number }; volume?: { h24?: number }; liquidity?: { usd?: number }; marketCap?: number; fdv?: number })
    .filter((p) => (p.chainId === 'solana' || p.chain === 'solana' || !p.chainId) && num(p.priceUsd));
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
    solUsd: native ? priceUsd / native : null,
    dexId: p.dexId ?? null,
  };
}

async function fetchDex(mint: string): Promise<DexStats | null> {
  const a = pickDexPair(await getJson(`${DEX}/latest/dex/tokens/${mint}`));
  if (a) return a;
  return pickDexPair(await getJson(`${DEX}/tokens/v1/solana/${mint}`));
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

function b64(data: string): Uint8Array {
  const bin = atob(data);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const u64 = (v: DataView, o: number) => v.getBigUint64(o, true);
const u128 = (v: DataView, o: number) => u64(v, o) + (u64(v, o + 8) << 64n);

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
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const virtualToken = u64(v, 8);
    const virtualSol = u64(v, 16);
    const supply = u64(v, 40);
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
    const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const migrated = data[DBC_OFF.isMigrated] === 1;
    const priceSol = priceFromSqrtQ64(u128(v, DBC_OFF.sqrtPrice), baseDecimals);
    if (!(priceSol > 0)) return migrated ? { priceSol: 0, marketCapSol: null, migrated: true, kind: 'dbc' } : null;
    return { priceSol, marketCapSol: null, migrated, kind: 'dbc' };
  }
  return null;
}

type Acc = { owner: string; data: Uint8Array } | null;

async function getAccount(pubkey: string): Promise<Acc> {
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getAccountInfo', params: [pubkey, { encoding: 'base64', commitment: 'confirmed' }] });
  for (const url of RPC_HTTP) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(8_000) });
      if (!res.ok) continue;
      const json = await res.json() as { result?: { value?: { owner?: string; data?: [string, string] } | null } };
      const val = json.result?.value;
      if (!val?.data?.[0] || !val.owner) return null;
      return { owner: val.owner, data: b64(val.data[0]) };
    } catch { /* siguiente RPC */ }
  }
  return null;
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
    let wsLive = false;
    let solUsd = 0;
    let pair = pairHint || poolHint;
    let supplyMcSol: number | null = null;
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
        return next;
      });
    };

    const applyCurve = (owner: string, data: Uint8Array) => {
      const c = priceFromAccount(owner, data, decimals);
      if (!c || c.migrated || !(c.priceSol > 0) || !(solUsd > 0)) return false;
      if (c.marketCapSol) supplyMcSol = c.marketCapSol;
      bump({
        priceUsd: c.priceSol * solUsd,
        marketCap: supplyMcSol ? supplyMcSol * solUsd : undefined,
        live: true,
        source: 'ws',
        at: Date.now(),
      });
      return true;
    };

    const pollDex = async (forPrice: boolean) => {
      const dex = await fetchDex(mint);
      if (stop) return false;
      if (dex) {
        pollDelay = 2_000;
        if (dex.solUsd && dex.solUsd > 0) solUsd = dex.solUsd;
        if (dex.pair) pair = pair || dex.pair;
        bump({
          priceUsd: forPrice || !wsLive ? dex.priceUsd : undefined,
          change24h: dex.change24h,
          volume24h: dex.volume24h,
          liquidityUsd: dex.liquidityUsd,
          marketCap: dex.marketCap,
          live: true,
          source: wsLive ? 'ws' : 'poll',
          pair: dex.pair ?? pair ?? null,
          at: Date.now(),
        });
        return true;
      }
      if (!forPrice && wsLive) return false;
      const prices = await fetchJupPrice([mint, SOL]);
      if (stop) return false;
      const p = prices.get(mint);
      const s = prices.get(SOL);
      if (s) solUsd = s;
      if (p) {
        pollDelay = 2_000;
        bump({ priceUsd: p, live: true, source: 'poll', at: Date.now() });
        return true;
      }
      pollDelay = Math.min(15_000, Math.round(pollDelay * 1.8));
      return false;
    };

    const openWs = (pubkey: string) => {
      if (stop || document.hidden) return;
      let urlIndex = Math.min(wsRetry, RPC_WS.length - 1);
      const url = RPC_WS[urlIndex]!;
      try { ws?.close(); } catch { /* */ }
      const sock = new WebSocket(url);
      ws = sock;
      let subSent = false;
      const sendSub = () => {
        if (sock.readyState !== WebSocket.OPEN || subSent) return;
        subSent = true;
        sock.send(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'accountSubscribe', params: [pubkey, { encoding: 'base64', commitment: 'confirmed' }] }));
      };
      sock.onopen = () => { wsRetry = 0; sendSub(); };
      sock.onmessage = (ev) => {
        if (stop) return;
        try {
          const msg = JSON.parse(String(ev.data)) as { method?: string; params?: { result?: { value?: { owner?: string; data?: [string, string] } } } };
          if (msg.method !== 'accountNotification') return;
          const val = msg.params?.result?.value;
          if (!val?.data?.[0] || !val.owner) return;
          if (applyCurve(val.owner, b64(val.data[0]))) wsLive = true;
        } catch { /* paquete inválido */ }
      };
      sock.onerror = () => { /* onclose reintenta */ };
      sock.onclose = () => {
        if (stop || document.hidden || ws !== sock) return;
        wsLive = false;
        wsRetry += 1;
        const wait = Math.min(15_000, 800 * 2 ** Math.min(wsRetry, 4));
        retryTimer = window.setTimeout(() => { if (!stop && !document.hidden) openWs(pubkey); }, wait);
      };
    };

    const attachWs = async () => {
      const candidates = [poolHint, pairHint, pair].filter((x, i, a): x is string => Boolean(x) && a.indexOf(x) === i);
      for (const key of candidates) {
        if (stop) return;
        const acc = await getAccount(key);
        if (!acc) continue;
        if (acc.owner !== PUMP && acc.owner !== DBC) continue;
        const c = priceFromAccount(acc.owner, acc.data, decimals);
        if (!c || c.migrated) continue;
        if (solUsd <= 0) {
          const prices = await fetchJupPrice([SOL]);
          const s = prices.get(SOL);
          if (s) solUsd = s;
        }
        applyCurve(acc.owner, acc.data);
        openWs(key);
        return;
      }
    };

    const start = () => {
      if (stop) return;
      void (async () => {
        await pollDex(true);
        if (stop || document.hidden) return;
        await attachWs();
      })();
      const schedulePoll = () => {
        pollTimer = window.setTimeout(async () => {
          if (stop || document.hidden) return;
          await pollDex(!wsLive);
          if (!stop && !document.hidden) schedulePoll();
        }, wsLive ? 10_000 : pollDelay);
      };
      schedulePoll();
      // Las stats 24h se refrescan en el mismo ciclo: 10 s con WS, o con cada poll rápido si no hay WS.
    };

    const onVis = () => {
      if (document.hidden) {
        window.clearTimeout(pollTimer);
        window.clearTimeout(retryTimer);
        try { ws?.close(); } catch { /* */ }
        ws = null;
        wsLive = false;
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
