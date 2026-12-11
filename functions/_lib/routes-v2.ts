import { UA_HEADERS } from './market';
// Rutas v2: trading (Jupiter), cartera/PnL, seguridad de tokens, seguir traders, ranking de callers,
// alertas + notificaciones y referidos. Devuelve null si la ruta no es suya.
import { HttpError, type Env } from './env';
import { verifyPrivyUser } from './privy';
import { Supabase } from './supabase';
import { cached } from './cache';
import { evaluateAlerts, type AlertRow } from './alerts';
import { owedByReferrer } from './payouts';
import { json, readJson, sha, str } from './http';
import { rpcWithFallback, LAMPORTS_PER_SOL, SIGNATURE_RE } from './fees';
import { privyLinkedWallets } from './admin';
import { founderIdsOf, profilesOf, publicAuthor, publicHandle, redactPublicText } from './public-profile';
import { buildDbcSwapTransaction, dbcQuote, poolOfMint } from './dbc';
import { dbcTokenItem } from './routes-dbc';
import {
  SOL_MINT, buildSwapTransaction, feeLamportsFor, feeMode, getQuote, referralShareBps, searchTokens, swapFeeBps, swapMemo,
  tokenInfos, usdPrices, validateSwap, verifySwap, type JupToken,
} from './jupiter';
import { majorUsdPrices, majorsMatching } from './majors';
import { notifyFollowersOfBuy } from './routes-v4';
import { liveTicker } from './live-ticker';

const enc = encodeURIComponent;
const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const DEX = 'https://api.dexscreener.com';

type DexPair = { pairAddress?: string; dexId?: string; url?: string; liquidity?: { usd?: number }; volume?: { h24?: number }; priceChange?: { h24?: number }; priceUsd?: string; pairCreatedAt?: number; baseToken?: { address?: string; name?: string; symbol?: string }; info?: { imageUrl?: string; socials?: unknown[]; websites?: unknown[] }; marketCap?: number; fdv?: number };

export async function dexPairs(env: Env, mint: string): Promise<DexPair[]> {
  return cached(`dex:pairs:${mint}`, 30, async () => {
    const r = await fetch(`${env.DEXSCREENER_API_URL ?? DEX}/tokens/v1/solana/${mint}`, { signal: AbortSignal.timeout(10_000), headers: UA_HEADERS });
    if (!r.ok) return [];
    const rows = (await r.json()) as DexPair[];
    return Array.isArray(rows) ? rows.filter((p) => p.baseToken?.address === mint) : [];
  });
}

const mapToken = (t: JupToken, pair?: DexPair) => ({
  address: t.id,
  pairAddress: pair?.pairAddress ?? t.firstPool?.id ?? '',
  name: t.name,
  symbol: t.symbol,
  priceUsd: t.usdPrice ?? Number(pair?.priceUsd ?? 0),
  change24h: t.stats24h?.priceChange ?? pair?.priceChange?.h24 ?? 0,
  volume24h: (t.stats24h?.buyVolume ?? 0) + (t.stats24h?.sellVolume ?? 0) || pair?.volume?.h24 || 0,
  liquidityUsd: t.liquidity ?? pair?.liquidity?.usd ?? 0,
  marketCap: t.mcap ?? t.fdv ?? pair?.marketCap ?? null,
  imageUrl: t.icon ?? pair?.info?.imageUrl ?? null,
  decimals: t.decimals,
  holders: t.holderCount ?? null,
});

// ───────── Puntuación de seguridad ("anti-rug") ─────────
type Check = { id: string; label: string; status: 'ok' | 'warn' | 'bad' | 'unknown'; detail: string; weight: number };

export async function tokenSafety(env: Env, mint: string) {
  return cached(`safety:${mint}`, 60, async () => {
    const [info, pairs, mintAcc] = await Promise.all([
      tokenInfos(env, [mint]).then((m) => m.get(mint)).catch(() => undefined),
      dexPairs(env, mint).catch(() => [] as DexPair[]),
      rpcWithFallback<{ value?: { owner?: string; data?: { parsed?: { info?: { mintAuthority?: string | null; freezeAuthority?: string | null; extensions?: { extension: string }[] } } } } }>(
        env, 'getAccountInfo', [mint, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      ).catch(() => null),
    ]);
    const parsed = mintAcc?.value?.data?.parsed?.info;
    const checks: Check[] = [];
    const add = (c: Check) => checks.push(c);
    // Autoridad de mint/freeze: on-chain en tiempo real (RPC), con respaldo en la auditoría de Jupiter.
    const mintAuth = parsed ? parsed.mintAuthority ?? null : info?.audit?.mintAuthorityDisabled === undefined ? undefined : info.audit.mintAuthorityDisabled ? null : 'activa';
    const freezeAuth = parsed ? parsed.freezeAuthority ?? null : info?.audit?.freezeAuthorityDisabled === undefined ? undefined : info.audit.freezeAuthorityDisabled ? null : 'activa';
    add({ id: 'mint', label: 'Autoridad de mint', weight: 25, status: mintAuth === undefined ? 'unknown' : mintAuth ? 'bad' : 'ok', detail: mintAuth === undefined ? 'No se pudo leer' : mintAuth ? 'Activa: pueden crear más tokens' : 'Renunciada' });
    add({ id: 'freeze', label: 'Autoridad de congelar', weight: 20, status: freezeAuth === undefined ? 'unknown' : freezeAuth ? 'bad' : 'ok', detail: freezeAuth === undefined ? 'No se pudo leer' : freezeAuth ? 'Activa: pueden congelar tu saldo' : 'Renunciada' });
    const ext = (parsed?.extensions ?? []).map((e) => e.extension);
    const risky = ext.filter((e) => ['permanentDelegate', 'transferFeeConfig', 'transferHook', 'nonTransferable', 'defaultAccountState'].includes(e));
    if (mintAcc?.value?.owner === 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb') add({ id: 'ext', label: 'Extensiones Token-2022', weight: 15, status: risky.length ? 'bad' : 'ok', detail: risky.length ? `Riesgosas: ${risky.join(', ')}` : 'Sin extensiones peligrosas' });
    const top = info?.audit?.topHoldersPercentage;
    add({ id: 'holders', label: 'Concentración top 10', weight: 20, status: top === undefined ? 'unknown' : top > 50 ? 'bad' : top > 30 ? 'warn' : 'ok', detail: top === undefined ? 'Sin datos' : `${top.toFixed(1)}% en los 10 mayores (puede incluir el pool)` });
    const dev = info?.audit?.devBalancePercentage;
    if (dev !== undefined) add({ id: 'dev', label: 'Saldo del creador', weight: 10, status: dev > 10 ? 'bad' : dev > 3 ? 'warn' : 'ok', detail: `${dev.toFixed(2)}% del supply` });
    const liq = Math.max(info?.liquidity ?? 0, ...pairs.map((p) => p.liquidity?.usd ?? 0));
    add({ id: 'liq', label: 'Liquidez', weight: 20, status: liq >= 50_000 ? 'ok' : liq >= 10_000 ? 'warn' : liq > 0 ? 'bad' : 'unknown', detail: liq ? `$${Math.round(liq).toLocaleString('es-ES')}` : 'Sin datos' });
    const created = info?.firstPool?.createdAt ? Date.parse(info.firstPool.createdAt) : Math.min(...pairs.map((p) => p.pairCreatedAt ?? Infinity));
    const ageH = Number.isFinite(created) ? (Date.now() - created) / 3.6e6 : null;
    add({ id: 'age', label: 'Antigüedad del pool', weight: 10, status: ageH === null ? 'unknown' : ageH >= 72 ? 'ok' : ageH >= 6 ? 'warn' : 'bad', detail: ageH === null ? 'Sin datos' : ageH < 48 ? `${Math.max(1, Math.round(ageH))} h` : `${Math.round(ageH / 24)} días` });
    if (info?.holderCount !== undefined) add({ id: 'count', label: 'Holders', weight: 5, status: info.holderCount >= 1000 ? 'ok' : info.holderCount >= 100 ? 'warn' : 'bad', detail: info.holderCount.toLocaleString('es-ES') });
    if (info?.organicScore !== undefined) add({ id: 'organic', label: 'Actividad orgánica (Jupiter)', weight: 5, status: info.organicScore >= 60 ? 'ok' : info.organicScore >= 25 ? 'warn' : 'bad', detail: `${Math.round(info.organicScore)}/100` });
    const known = checks.filter((c) => c.status !== 'unknown');
    const total = known.reduce((a, c) => a + c.weight, 0);
    const got = known.reduce((a, c) => a + c.weight * (c.status === 'ok' ? 1 : c.status === 'warn' ? 0.5 : 0), 0);
    const score = total ? Math.round((got / total) * 100) : null;
    const hardFail = checks.some((c) => (c.id === 'mint' || c.id === 'freeze' || c.id === 'ext') && c.status === 'bad');
    const finalScore = score === null ? null : hardFail ? Math.min(score, 35) : score;
    return {
      mint, score: finalScore,
      level: finalScore === null ? 'desconocido' : finalScore >= 75 ? 'bajo' : finalScore >= 50 ? 'medio' : 'alto',
      checks, jupiterVerified: info?.isVerified ?? false,
      disclaimer: 'Señales automáticas, no son consejo financiero ni garantía.',
    };
  });
}

// ───────── Cartera ─────────
type Holding = { mint: string; amount: number; raw: string; decimals: number | null };
async function holdingsOf(env: Env, wallet: string): Promise<{ sol: number; tokens: Holding[] }> {
  const base = env.JUPITER_API_KEY ? 'https://api.jup.ag' : (env.JUPITER_API_URL ?? 'https://lite-api.jup.ag');
  try {
    const r = await fetch(`${base.replace(/\/$/, '')}/ultra/v1/holdings/${wallet}`, { signal: AbortSignal.timeout(10_000), headers: env.JUPITER_API_KEY ? { 'x-api-key': env.JUPITER_API_KEY } : {} });
    if (r.ok) {
      const d = (await r.json()) as { uiAmount?: number; tokens?: Record<string, { uiAmount?: number; amount?: string; decimals?: number }[]> };
      return {
        sol: d.uiAmount ?? 0,
        tokens: Object.entries(d.tokens ?? {}).map(([mint, accs]) => ({
          mint, amount: accs.reduce((a, x) => a + (x.uiAmount ?? 0), 0),
          raw: accs.reduce((a, x) => a + (/^\d+$/.test(x.amount ?? '') ? BigInt(x.amount as string) : 0n), 0n).toString(),
          decimals: accs.find((x) => typeof x.decimals === 'number')?.decimals ?? null,
        })).filter((t) => t.amount > 0),
      };
    }
  } catch { /* respaldo RPC */ }
  const [bal, ...progs] = await Promise.all([
    rpcWithFallback<{ value: number }>(env, 'getBalance', [wallet, { commitment: 'confirmed' }]),
    ...['TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb'].map((programId) =>
      rpcWithFallback<{ value: { account: { data: { parsed: { info: { mint: string; tokenAmount: { uiAmount: number | null; amount: string; decimals: number } } } } } }[] }>(
        env, 'getTokenAccountsByOwner', [wallet, { programId }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
      ).catch(() => null)),
  ]);
  const map = new Map<string, Holding>();
  for (const p of progs) for (const a of p?.value ?? []) {
    const i = a.account.data.parsed.info; const cur = map.get(i.mint) ?? { mint: i.mint, amount: 0, raw: '0', decimals: i.tokenAmount.decimals };
    map.set(i.mint, { ...cur, amount: cur.amount + (i.tokenAmount.uiAmount ?? 0), raw: (BigInt(cur.raw) + BigInt(i.tokenAmount.amount || '0')).toString() });
  }
  return { sol: (bal?.value ?? 0) / LAMPORTS_PER_SOL, tokens: [...map.values()].filter((t) => t.amount > 0) };
}

export type TradeRow = { mint: string; side: 'buy' | 'sell'; token_amount: number | string; sol_amount: number | string; fee_lamports: number | string; created_at: string };

/** Costo promedio por token (en SOL) a partir de los swaps hechos en CLEOPAD. */
export function costBasis(trades: TradeRow[]) {
  const per = new Map<string, { qty: number; cost: number; realized: number; bought: number }>();
  for (const t of [...trades].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const s = per.get(t.mint) ?? { qty: 0, cost: 0, realized: 0, bought: 0 };
    const qty = Number(t.token_amount), sol = Number(t.sol_amount);
    if (t.side === 'buy') { s.qty += qty; s.cost += sol; s.bought += sol; }
    else if (s.qty > 0) { const part = Math.min(1, qty / s.qty); const c = s.cost * part; s.realized += sol - c; s.cost -= c; s.qty = Math.max(0, s.qty - qty); }
    else s.realized += sol;
    per.set(t.mint, s);
  }
  return per;
}

// ───────── Ranking de callers ─────────
type LbCall = { id: number; author_id: string; author_handle: string; token_address: string; token_symbol: string | null; price_at_call: number | string; created_at: string };

async function leaderboard(env: Env, days: number) {
  return cached(`leaderboard:${days}`, 60, async () => {
    const since = new Date(Date.now() - days * 864e5).toISOString();
    const db = new Supabase(env);
    const rows = await db.rest<LbCall[]>(`calls?select=id,author_id,author_handle,token_address,token_symbol,price_at_call,created_at&created_at=gte.${enc(since)}&price_at_call=not.is.null&order=created_at.desc&limit=1000`);
    const prices = await usdPrices(env, rows.map((r) => r.token_address)).catch(() => new Map<string, number>());
    const founders = founderIdsOf(env);
    const profiles = await profilesOf(db, rows.map((r) => r.author_id));
    const by = new Map<string, { userId: string; handle: string; avatarUrl: string | null; isFounder: boolean; calls: number; sum: number; wins: number; best: { pct: number; symbol: string | null; mint: string } | null }>();
    for (const r of rows) {
      const now = prices.get(r.token_address); const then = Number(r.price_at_call);
      if (!now || !(then > 0)) continue;
      const pct = ((now - then) / then) * 100;
      const author = publicAuthor({ profile: profiles.get(r.author_id), storedHandle: r.author_handle, userId: r.author_id, founderIds: founders });
      const e = by.get(r.author_id) ?? { userId: r.author_id, handle: author.handle, avatarUrl: author.avatarUrl, isFounder: author.isFounder, calls: 0, sum: 0, wins: 0, best: null };
      e.calls++; e.sum += pct; if (pct > 0) e.wins++;
      if (!e.best || pct > e.best.pct) e.best = { pct, symbol: r.token_symbol, mint: r.token_address };
      by.set(r.author_id, e);
    }
    return [...by.values()]
      .map((e) => ({ userId: e.userId, handle: e.handle, avatarUrl: e.avatarUrl, isFounder: e.isFounder, calls: e.calls, avgReturnPct: e.sum / e.calls, winRate: e.wins / e.calls, best: e.best }))
      .sort((a, b) => b.avgReturnPct - a.avgReturnPct)
      .slice(0, 50)
      .map((e, i) => ({ rank: i + 1, ...e }));
  });
}

/** Precio y símbolo al publicar una call (para medir luego al caller) + aviso a sus seguidores. */
export async function enrichCall(env: Env, db: Supabase, call: { id: number; author_id: string; author_handle: string; token_address: string | null; text: string }) {
  try {
    if (call.token_address) {
      const [prices, infos] = await Promise.all([usdPrices(env, [call.token_address]), tokenInfos(env, [call.token_address])]);
      const price = prices.get(call.token_address);
      const symbol = infos.get(call.token_address)?.symbol ?? null;
      if (price) await db.rest(`calls?id=eq.${call.id}`, { method: 'PATCH', prefer: 'return=minimal', body: { price_at_call: price, token_symbol: symbol?.slice(0, 24) ?? null } });
    }
  } catch (e) {
    console.error('enrichCall price', e instanceof Error ? e.message : e);
  }
  try {
    const followers = await db.rest<{ follower_id: string }[]>(`follows?select=follower_id&followee_id=eq.${enc(call.author_id)}&limit=1000`);
    if (followers.length) {
      await db.rest('notifications', {
        method: 'POST', prefer: 'return=minimal',
        body: followers.map((f) => ({ user_id: f.follower_id, kind: 'follow_call', title: `${publicHandle({ storedHandle: call.author_handle, userId: call.author_id })} publicó una call`, body: call.text.slice(0, 200), mint: call.token_address })),
      });
    }
  } catch (e) {
    console.error('enrichCall notify', e instanceof Error ? e.message : e);
  }
}

export async function followingOf(db: Supabase, userId: string): Promise<string[]> {
  const rows = await db.rest<{ followee_id: string }[]>(`follows?select=followee_id&follower_id=eq.${enc(userId)}&limit=2000`);
  return rows.map((r) => r.followee_id);
}

// ───────── Alertas → notificaciones (también las evalúa el cron en segundo plano) ─────────
const mapAlert = (a: AlertRow) => ({ id: a.id, mint: a.mint, symbol: a.symbol, direction: a.direction, targetUsd: Number(a.target_usd), active: a.active, triggeredAt: a.triggered_at, createdAt: a.created_at });

// ───────── Referidos ─────────
const CODE_RE = /^[A-Z0-9]{4,16}$/;
async function ensureCode(db: Supabase, userId: string): Promise<string> {
  const existing = await db.rest<{ code: string }[]>(`referral_codes?select=code&user_id=eq.${enc(userId)}&limit=1`);
  if (existing[0]) return existing[0].code;
  const h = await sha(userId);
  for (let attempt = 0; attempt < 4; attempt++) {
    const code = (attempt === 0 ? BigInt(`0x${h.slice(0, 12)}`).toString(36) : crypto.randomUUID().replace(/-/g, '')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8).padEnd(6, 'X');
    try {
      await db.rest('referral_codes', { method: 'POST', prefer: 'return=minimal', body: { user_id: userId, code } });
      return code;
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 409)) throw e;
      const again = await db.rest<{ code: string }[]>(`referral_codes?select=code&user_id=eq.${enc(userId)}&limit=1`);
      if (again[0]) return again[0].code;
    }
  }
  throw new HttpError(500, 'No se pudo generar tu código de referido.');
}

const hasDb = (env: Env) => Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY);
/** ¿El mint es una moneda de CLEOPAD que todavía opera en su curva (antes de graduarse a DAMM v2)? */
async function onCurve(env: Env, mint: string): Promise<boolean> {
  if (!env.DBC_CONFIG && !hasDb(env)) return false;
  try { const v = await poolOfMint(env, hasDb(env) ? new Supabase(env) : null, mint); return Boolean(v && !v.migrated); } catch (e) { if (!(e instanceof HttpError && e.status === 503)) console.error('onCurve', e instanceof Error ? e.message : e); return false; }
}

export async function routeV2(request: Request, env: Env, segments: string[]): Promise<Response | null> {
  const method = request.method;
  const [a, b, c] = segments;

  // ---- Configuración pública de trading ----
  if (a === 'swap' && b === 'config' && method === 'GET') {
    const mode = await feeMode(env).catch(() => ({ mode: 'transfer' as const, bps: swapFeeBps(env), feeAccount: null }));
    return json({ feeBps: mode.bps, feeMode: mode.mode, referralShareBps: referralShareBps(env), quickBuySol: [0.1, 0.5, 1], defaultSlippageBps: 100 }, 200, { 'cache-control': 'public, max-age=60' });
  }

  // ---- Cotización (pública) ----
  if (a === 'swap' && b === 'quote' && method === 'POST') {
    const p = validateSwap(await readJson(request));
    // Monedas lanzadas en CLEOPAD que aún están en la curva: cotización exacta del programa DBC (no hay pool en Jupiter todavía).
    const curve = await onCurve(env, p.mint);
    if (curve) {
      const q = await dbcQuote(env, hasDb(env) ? new Supabase(env) : null, p);
      return json({ side: p.side, mint: p.mint, inAmount: q.inAmount, outAmount: q.outAmount, minOut: q.minOut, priceImpactPct: q.priceImpactPct, slippageBps: p.slippageBps, feeLamports: q.feeLamports, feeBps: swapFeeBps(env), feeMode: 'transfer', route: ['Curva CLEOPAD'], onCurve: true, curveComplete: q.complete, partial: q.partial }, 200, { 'cache-control': 'no-store' });
    }
    const mode = await feeMode(env);
    const quote = await getQuote(env, p, mode);
    const fee = feeLamportsFor(p, quote, mode);
    return json({
      side: p.side, mint: p.mint, inAmount: quote.inAmount, outAmount: quote.outAmount, minOut: quote.otherAmountThreshold,
      priceImpactPct: Number(quote.priceImpactPct) * 100, slippageBps: quote.slippageBps, feeLamports: fee.toString(), feeBps: mode.bps,
      feeMode: mode.mode, route: quote.routePlan.map((r) => r.swapInfo.label).filter(Boolean).slice(0, 4),
    }, 200, { 'cache-control': 'no-store' });
  }

  // ---- Armar la transacción del swap (requiere sesión) ----
  if (a === 'swap' && b === 'build' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const body = await readJson(request);
    const p = validateSwap(body);
    const wallet = str(body.wallet, 'wallet', { min: 1, max: 64 });
    if (!MINT_RE.test(wallet)) throw new HttpError(400, 'Wallet no válida.');
    const linked = await privyLinkedWallets(userId, env);
    if (linked.length > 0 && !linked.includes(wallet)) throw new HttpError(403, 'Esa wallet no pertenece a tu cuenta de Privy.');
    if (await onCurve(env, p.mint)) {
      const d = await buildDbcSwapTransaction(env, new Supabase(env), { ...p, wallet, userId, userHash: await sha(userId) });
      return json({ transaction: d.transaction, inAmount: d.quote.inAmount, outAmount: d.quote.outAmount, minOut: d.quote.minOut, feeLamports: d.quote.feeLamports, feeMode: 'transfer', split: d.split, onCurve: true }, 200, { 'cache-control': 'no-store' });
    }
    const built = await buildSwapTransaction(env, { ...p, wallet, userHash: await sha(userId), userId, db: new Supabase(env) });
    return json({ transaction: built.transaction, inAmount: built.quote.inAmount, outAmount: built.quote.outAmount, minOut: built.quote.otherAmountThreshold, feeLamports: built.feeLamports, feeMode: built.feeMode, split: built.split }, 200, { 'cache-control': 'no-store' });
  }

  // ---- Registrar un swap confirmado (verificado on-chain) ----
  if (a === 'trades' && !b && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const body = await readJson(request);
    const signature = str(body.signature, 'firma', { min: 1, max: 100 });
    const wallet = str(body.wallet, 'wallet', { min: 1, max: 64 });
    const mint = str(body.mint, 'mint', { min: 1, max: 64 });
    if (!SIGNATURE_RE.test(signature) || !MINT_RE.test(wallet) || !MINT_RE.test(mint)) throw new HttpError(400, 'Datos del swap no válidos.');
    const db = new Supabase(env);
    if ((await db.rest<unknown[]>(`trades?select=id&signature=eq.${enc(signature)}&limit=1`)).length) throw new HttpError(409, 'Ese swap ya está registrado.');
    const t = await verifySwap(env, { signature, wallet, mint, memo: swapMemo(await sha(userId)) });
    const [row] = await db.rest<{ id: number }[]>('trades', {
      method: 'POST', prefer: 'return=representation',
      body: { signature, user_id: userId, wallet, mint, side: t.side, token_amount: t.tokenAmount, sol_amount: t.solAmount, fee_lamports: t.feeLamports, price_sol: t.priceSol },
    });
    if (t.side === 'buy') await notifyFollowersOfBuy(env, db, userId, mint, Number(t.solAmount));
    return json({ id: row.id, ...t }, 201);
  }
  if (a === 'trades' && !b && method === 'GET') {
    const userId = await verifyPrivyUser(request, env, true);
    const rows = await new Supabase(env).rest<(TradeRow & { id: number; signature: string; price_sol: number | null })[]>(`trades?select=id,signature,mint,side,token_amount,sol_amount,fee_lamports,price_sol,created_at&user_id=eq.${enc(userId)}&order=created_at.desc&limit=100`);
    return json(rows.map((r) => ({ id: r.id, signature: r.signature, mint: r.mint, side: r.side, tokenAmount: Number(r.token_amount), solAmount: Number(r.sol_amount), feeLamports: Number(r.fee_lamports), createdAt: r.created_at })), 200, { 'cache-control': 'no-store' });
  }

  // ---- Cartera con PnL ----
  if (a === 'portfolio' && b && method === 'GET') {
    if (!MINT_RE.test(b)) throw new HttpError(400, 'Wallet no válida.');
    const userId = await verifyPrivyUser(request, env, false);
    const [h, trades] = await Promise.all([
      holdingsOf(env, b),
      userId ? new Supabase(env).rest<TradeRow[]>(`trades?select=mint,side,token_amount,sol_amount,fee_lamports,created_at&user_id=eq.${enc(userId)}&wallet=eq.${enc(b)}&limit=2000`).catch(() => [] as TradeRow[]) : Promise.resolve([] as TradeRow[]),
    ]);
    const basis = costBasis(trades);
    const mints = [...new Set([...h.tokens.map((t) => t.mint), ...basis.keys()])];
    const [infos, prices] = await Promise.all([tokenInfos(env, mints).catch(() => new Map<string, JupToken>()), usdPrices(env, [SOL_MINT, ...mints]).catch(() => new Map<string, number>())]);
    const solUsd = prices.get(SOL_MINT) ?? 0;
    const holdings = mints.map((mint) => {
      const held = h.tokens.find((t) => t.mint === mint); const amount = held?.amount ?? 0;
      const info = infos.get(mint); const priceUsd = prices.get(mint) ?? info?.usdPrice ?? 0;
      const valueUsd = amount * priceUsd; const valueSol = solUsd ? valueUsd / solUsd : 0;
      const s = basis.get(mint);
      const unrealized = s && s.qty > 0 ? valueSol - s.cost : null;
      const pnlSol = s ? (unrealized ?? 0) + s.realized : null;
      return {
        mint, symbol: info?.symbol ?? mint.slice(0, 4), name: info?.name ?? 'Token', icon: info?.icon ?? null, amount, rawAmount: held?.raw ?? '0', decimals: held?.decimals ?? info?.decimals ?? null, priceUsd, valueUsd, valueSol,
        costSol: s ? s.cost : null, unrealizedSol: unrealized, investedSol: s ? s.bought : null, realizedSol: s ? s.realized : null, pnlSol,
        pnlPct: s && s.bought > 0 && pnlSol !== null ? (pnlSol / s.bought) * 100 : null, traded: Boolean(s),
      };
    }).filter((x) => x.valueUsd >= 0.01 || x.traded).sort((x, y) => y.valueUsd - x.valueUsd);
    const tokensUsd = holdings.reduce((acc, x) => acc + x.valueUsd, 0);
    const pnlSol = holdings.reduce((acc, x) => acc + (x.pnlSol ?? 0), 0);
    const invested = holdings.reduce((acc, x) => acc + (x.investedSol ?? 0), 0);
    return json({
      wallet: b, solPriceUsd: solUsd, sol: { amount: h.sol, usd: h.sol * solUsd }, holdings,
      totals: { valueUsd: tokensUsd + h.sol * solUsd, tokensUsd, pnlSol, pnlUsd: pnlSol * solUsd, investedSol: invested, pnlPct: invested > 0 ? (pnlSol / invested) * 100 : null },
    }, 200, { 'cache-control': 'no-store' });
  }

  // ---- Tokens: búsqueda, detalle y seguridad ----
  if (a === 'tokens' && b === 'search' && method === 'GET') {
    const q = (new URL(request.url).searchParams.get('q') ?? '').trim();
    if (q.length < 2 || q.length > 64) throw new HttpError(400, 'Escribe al menos 2 caracteres.');
    const boosted = majorsMatching(q);
    const [rows, infos, prices] = await Promise.all([
      searchTokens(env, q),
      boosted.length ? tokenInfos(env, boosted.map((m) => m.mint)).catch(() => new Map<string, JupToken>()) : Promise.resolve(new Map<string, JupToken>()),
      boosted.length ? majorUsdPrices(env).catch(() => new Map<string, number>()) : Promise.resolve(new Map<string, number>()),
    ]);
    const seen = new Set<string>();
    const out: JupToken[] = [];
    for (const m of boosted) {
      const t = infos.get(m.mint);
      if (!t || seen.has(m.mint)) continue;
      const usd = prices.get(m.mint);
      if (usd) t.usdPrice = usd;
      out.push(t);
      seen.add(m.mint);
    }
    for (const t of rows) if (t.id && !seen.has(t.id)) { out.push(t); seen.add(t.id); }
    return json(out.slice(0, 20).map((t) => mapToken(t)), 200, { 'cache-control': 'public, max-age=20' });
  }
  // Varios tokens a la vez (guardados / favoritos): hasta 30 mints, precios y logo de Jupiter.
  if (a === 'tokens' && b === 'batch' && method === 'GET') {
    const mints = [...new Set((new URL(request.url).searchParams.get('mints') ?? '').split(',').map((m) => m.trim()).filter(Boolean))];
    if (mints.length === 0 || mints.length > 30 || !mints.every((m) => MINT_RE.test(m))) throw new HttpError(400, 'Envía de 1 a 30 mints válidos.');
    const infos = await tokenInfos(env, mints);
    return json(mints.filter((m) => infos.has(m)).map((m) => mapToken(infos.get(m) as JupToken)), 200, { 'cache-control': 'public, max-age=20' });
  }
  if (a === 'tokens' && b && MINT_RE.test(b) && c === 'live' && method === 'GET') {
    const pair = new URL(request.url).searchParams.get('pair');
    const tick = await liveTicker(env, b, pair);
    if (!tick) throw new HttpError(404, 'No se encontró precio para ese token.');
    return json(tick, 200, { 'cache-control': 'no-store' });
  }
  if (a === 'tokens' && b && MINT_RE.test(b) && c === 'safety' && method === 'GET') {
    return json(await tokenSafety(env, b), 200, { 'cache-control': 'public, max-age=60' });
  }
  if (a === 'tokens' && b && MINT_RE.test(b) && !c && method === 'GET') {
    const [infos, pairs] = await Promise.all([tokenInfos(env, [b]), dexPairs(env, b).catch(() => [] as DexPair[])]);
    const info = infos.get(b);
    const best = pairs.sort((x, y) => (y.liquidity?.usd ?? 0) - (x.liquidity?.usd ?? 0))[0];
    if (!info && !best) {
      // Monedas recién lanzadas en CLEOPAD: Jupiter y DexScreener todavía no las indexan; se sirven desde la curva.
      const own = hasDb(env) ? await dbcTokenItem(env, new Supabase(env), b).catch(() => null) : null;
      if (own) return json(own, 200, { 'cache-control': 'public, max-age=10' });
      throw new HttpError(404, 'No se encontró ese token.');
    }
    const t = info ?? { id: b, name: best?.baseToken?.name ?? 'Token', symbol: best?.baseToken?.symbol ?? '?', decimals: 0 };
    return json(mapToken(t as JupToken, best), 200, { 'cache-control': 'public, max-age=20' });
  }

  // ---- Seguir traders ----
  if (a === 'follows' && !b && method === 'GET') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const [following, followers] = await Promise.all([followingOf(db, userId), db.rest<unknown[]>(`follows?select=follower_id&followee_id=eq.${enc(userId)}&limit=5000`)]);
    return json({ following, followersCount: followers.length }, 200, { 'cache-control': 'no-store' });
  }
  if (a === 'follows' && b && (method === 'POST' || method === 'DELETE')) {
    const userId = await verifyPrivyUser(request, env, true);
    const target = b;
    if (!/^did:privy:[A-Za-z0-9_-]{3,64}$/.test(target)) throw new HttpError(400, 'Usuario no válido.');
    if (target === userId) throw new HttpError(400, 'No puedes seguirte a ti mismo.');
    const db = new Supabase(env);
    if (method === 'POST') {
      await db.rest('follows?on_conflict=follower_id,followee_id', { method: 'POST', prefer: 'resolution=ignore-duplicates,return=minimal', body: { follower_id: userId, followee_id: target } });
      await db.rest('notifications', { method: 'POST', prefer: 'return=minimal', body: { user_id: target, kind: 'follower', title: 'Tienes un nuevo seguidor' } }).catch(() => undefined);
    } else {
      await db.rest(`follows?follower_id=eq.${enc(userId)}&followee_id=eq.${enc(target)}`, { method: 'DELETE', prefer: 'return=minimal' });
    }
    return json({ userId: target, following: method === 'POST' });
  }

  // ---- Ranking de callers por rendimiento desde la call ----
  if (a === 'leaderboard' && method === 'GET') {
    const days = Number(new URL(request.url).searchParams.get('days') ?? '7');
    if (![1, 7, 30].includes(days)) throw new HttpError(400, 'Ventana no válida (1, 7 o 30 días).');
    return json(await leaderboard(env, days), 200, { 'cache-control': 'public, max-age=60' });
  }

  // ---- Alertas de precio ----
  if (a === 'alerts') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    if (!b && method === 'GET') {
      const rows = await db.rest<AlertRow[]>(`price_alerts?select=*&user_id=eq.${enc(userId)}&order=created_at.desc&limit=100`);
      return json(rows.map(mapAlert), 200, { 'cache-control': 'no-store' });
    }
    if (!b && method === 'POST') {
      const body = await readJson(request);
      const mint = str(body.mint, 'mint', { min: 1, max: 64 });
      if (!MINT_RE.test(mint)) throw new HttpError(400, 'Token no válido.');
      const direction = body.direction === 'below' ? 'below' : body.direction === 'above' ? 'above' : null;
      if (!direction) throw new HttpError(400, 'Elige "sube a" o "baja a".');
      const target = Number(body.targetUsd);
      if (!Number.isFinite(target) || target <= 0 || target > 1e9) throw new HttpError(400, 'Precio objetivo no válido.');
      const active = await db.rest<unknown[]>(`price_alerts?select=id&user_id=eq.${enc(userId)}&active=eq.true&limit=51`);
      if (active.length >= 50) throw new HttpError(400, 'Máximo 50 alertas activas.');
      const symbol = str(body.symbol, 'símbolo', { max: 24 }) || null;
      const [row] = await db.rest<AlertRow[]>('price_alerts', { method: 'POST', prefer: 'return=representation', body: { user_id: userId, mint, symbol, direction, target_usd: target } });
      return json(mapAlert(row), 201);
    }
    if (b && /^\d+$/.test(b) && method === 'DELETE') {
      await db.rest(`price_alerts?id=eq.${Number(b)}&user_id=eq.${enc(userId)}`, { method: 'DELETE', prefer: 'return=minimal' });
      return new Response(null, { status: 204 });
    }
  }

  // ---- Notificaciones (evalúa alertas al consultar) ----
  if (a === 'notifications') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    if (!b && method === 'GET') {
      await evaluateAlerts(env, db, userId).catch((e) => console.error('alerts', e instanceof Error ? e.message : e));
      const rows = await db.rest<{ id: number; kind: string; title: string; body: string | null; mint: string | null; read_at: string | null; created_at: string }[]>(`notifications?select=id,kind,title,body,mint,read_at,created_at&user_id=eq.${enc(userId)}&order=created_at.desc&limit=50`);
      return json({ unread: rows.filter((r) => !r.read_at).length, items: rows.map((r) => ({ id: r.id, kind: r.kind, title: redactPublicText(r.title), body: r.body ? redactPublicText(r.body) : r.body, mint: r.mint, read: Boolean(r.read_at), createdAt: r.created_at })) }, 200, { 'cache-control': 'no-store' });
    }
    if (b === 'read' && method === 'POST') {
      await db.rest(`notifications?user_id=eq.${enc(userId)}&read_at=is.null`, { method: 'PATCH', prefer: 'return=minimal', body: { read_at: new Date().toISOString() } });
      return json({ ok: true });
    }
  }

  // ---- Referidos ----
  if (a === 'referrals' && b === 'me' && method === 'GET') {
    const userId = await verifyPrivyUser(request, env, true);
    const db = new Supabase(env);
    const code = await ensureCode(db, userId);
    const [o] = await owedByReferrer(env, db, userId).catch(() => []);
    const feesLamports = o?.feeLamports ?? 0;
    const share = referralShareBps(env);
    const mine = await db.rest<{ referrer_id: string }[]>(`referrals?select=referrer_id&referee_id=eq.${enc(userId)}&limit=1`);
    return json({
      code, referredCount: o?.referees ?? 0, shareBps: share, feesGeneratedSol: feesLamports / LAMPORTS_PER_SOL,
      earnedSol: (o?.earnedLamports ?? 0) / LAMPORTS_PER_SOL, paidSol: (o?.paidLamports ?? 0) / LAMPORTS_PER_SOL, pendingSol: (o?.owedLamports ?? 0) / LAMPORTS_PER_SOL, hasReferrer: mine.length > 0,
    }, 200, { 'cache-control': 'no-store' });
  }
  if (a === 'referrals' && b === 'claim' && method === 'POST') {
    const userId = await verifyPrivyUser(request, env, true);
    const code = str((await readJson(request)).code, 'código', { min: 4, max: 16 }).toUpperCase();
    if (!CODE_RE.test(code)) throw new HttpError(400, 'Código no válido.');
    const db = new Supabase(env);
    const owner = (await db.rest<{ user_id: string }[]>(`referral_codes?select=user_id&code=eq.${enc(code)}&limit=1`))[0];
    if (!owner) throw new HttpError(404, 'Ese código no existe.');
    if (owner.user_id === userId) throw new HttpError(400, 'No puedes usar tu propio código.');
    if ((await db.rest<unknown[]>(`referrals?select=referee_id&referee_id=eq.${enc(userId)}&limit=1`)).length) throw new HttpError(409, 'Ya tienes un referidor.');
    await db.rest('referrals', { method: 'POST', prefer: 'return=minimal', body: { referee_id: userId, referrer_id: owner.user_id, code } });
    await db.rest('notifications', { method: 'POST', prefer: 'return=minimal', body: { user_id: owner.user_id, kind: 'referral', title: 'Alguien se unió con tu código', body: `Ganas una parte de sus comisiones de trading.` } }).catch(() => undefined);
    return json({ ok: true, code }, 201);
  }

  return null;
}

