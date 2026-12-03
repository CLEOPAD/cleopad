// Jupiter (sin API key por defecto): precios, metadatos/auditoría de tokens, cotizaciones y armado de swaps.
// El swap se arma en el servidor con /swap-instructions para añadir la comisión de CLEOPAD y un memo que liga
// la operación al usuario; el usuario lo firma y envía con su wallet embebida de Privy.
import {
  AccountRole,
  address,
  appendTransactionMessageInstructions,
  compileTransaction,
  compressTransactionMessageUsingAddressLookupTables,
  createTransactionMessage,
  getAddressDecoder,
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getProgramDerivedAddress,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  blockhash as toBlockhash,
  type Address,
  type Instruction,
} from '@solana/kit';
import { cached } from './cache';
import { HttpError, type Env } from './env';
import { MEMO_PROGRAM, payoutWalletOf, rpcWithFallback, treasuryOf } from './fees';
import { feePlan } from './split';
import type { Supabase } from './supabase';

export const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const ATA_PROGRAM = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

function base(env: Env) {
  if (env.JUPITER_API_URL) return env.JUPITER_API_URL.replace(/\/$/, '');
  return env.JUPITER_API_KEY ? 'https://api.jup.ag' : 'https://lite-api.jup.ag';
}

async function jup<T>(env: Env, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const response = await fetch(`${base(env)}${path}`, {
    method: init?.method ?? 'GET',
    headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}), ...(env.JUPITER_API_KEY ? { 'x-api-key': env.JUPITER_API_KEY } : {}) },
    body: init?.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(12_000),
  });
  const text = await response.text();
  let payload: unknown = null;
  try { payload = text ? JSON.parse(text) : null; } catch { /* no JSON */ }
  if (!response.ok) {
    const code = (payload as { errorCode?: string; error?: string } | null)?.errorCode;
    if (code === 'TOKEN_NOT_TRADABLE') throw new HttpError(400, 'Jupiter no puede operar este token ahora mismo.');
    if (code === 'COULD_NOT_FIND_ANY_ROUTE' || code === 'NO_ROUTES_FOUND') throw new HttpError(400, 'No hay ruta de swap para este token (¿sin liquidez?).');
    console.error('jupiter error', response.status, text.slice(0, 300));
    throw new HttpError(502, 'Jupiter no respondió correctamente. Inténtalo de nuevo.');
  }
  return payload as T;
}

export const swapFeeBps = (env: Env) => {
  const v = Number(env.SWAP_FEE_BPS ?? '50');
  return Number.isInteger(v) && v >= 0 && v <= 300 ? v : 50;
};
export const referralShareBps = (env: Env) => {
  const v = Number(env.REFERRAL_SHARE_BPS ?? '2500');
  return Number.isInteger(v) && v >= 0 && v <= 10_000 ? v : 2500;
};

// ───────── Metadatos y precios ─────────
export type JupToken = {
  id: string; name: string; symbol: string; icon?: string; decimals: number; tokenProgram?: string;
  holderCount?: number; mcap?: number; fdv?: number; usdPrice?: number; liquidity?: number;
  stats24h?: { priceChange?: number; buyVolume?: number; sellVolume?: number };
  firstPool?: { id?: string; createdAt?: string };
  audit?: { mintAuthorityDisabled?: boolean; freezeAuthorityDisabled?: boolean; topHoldersPercentage?: number; devBalancePercentage?: number };
  organicScore?: number; organicScoreLabel?: string; isVerified?: boolean; tags?: string[];
};

export async function tokenInfos(env: Env, mints: string[]): Promise<Map<string, JupToken>> {
  const unique = [...new Set(mints)].sort();
  const out = new Map<string, JupToken>();
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const rows = await cached(`jup:tok:${chunk.join(',')}`, 60, () => jup<JupToken[]>(env, `/tokens/v2/search?query=${chunk.join(',')}`));
    for (const t of rows ?? []) if (chunk.includes(t.id)) out.set(t.id, t);
  }
  return out;
}

export async function searchTokens(env: Env, query: string): Promise<JupToken[]> {
  return cached(`jup:search:${query.toLowerCase()}`, 30, () => jup<JupToken[]>(env, `/tokens/v2/search?query=${encodeURIComponent(query)}`));
}

export async function usdPrices(env: Env, mints: string[]): Promise<Map<string, number>> {
  const unique = [...new Set(mints)].sort();
  const out = new Map<string, number>();
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const data = await cached(`jup:price:${chunk.join(',')}`, 20, () => jup<Record<string, { usdPrice?: number } | null>>(env, `/price/v3?ids=${chunk.join(',')}`));
    for (const [mint, row] of Object.entries(data ?? {})) if (row && typeof row.usdPrice === 'number') out.set(mint, row.usdPrice);
  }
  return out;
}

// ───────── Swap ─────────
export type SwapParams = { mint: string; side: 'buy' | 'sell'; amount: string; slippageBps: number };
export type Quote = {
  inputMint: string; outputMint: string; inAmount: string; outAmount: string; otherAmountThreshold: string;
  priceImpactPct: string; slippageBps: number; platformFee: { amount: string; feeBps: number } | null;
  routePlan: { swapInfo: { label?: string } }[];
};

async function ataExists(env: Env, owner: string, mint: string): Promise<Address | null> {
  const [ata] = await getProgramDerivedAddress({
    programAddress: address(ATA_PROGRAM),
    seeds: [getAddressEncoder().encode(address(owner)), getAddressEncoder().encode(address(TOKEN_PROGRAM)), getAddressEncoder().encode(address(mint))],
  });
  const exists = await cached(`ata:${ata}`, 600, async () => {
    const info = await rpcWithFallback<{ value: unknown }>(env, 'getAccountInfo', [ata, { encoding: 'base64', commitment: 'confirmed' }]).catch(() => null);
    return Boolean(info?.value);
  });
  return exists ? ata : null;
}

/**
 * Modo de comisión: si la tesorería tiene cuenta de wSOL, se usa platformFeeBps nativo de Jupiter
 * (feeAccount = esa cuenta). Si no, se añade una transferencia de SOL a la tesorería en la misma transacción.
 */
export async function feeMode(env: Env): Promise<{ mode: 'jupiter' | 'transfer' | 'none'; feeAccount: Address | null; bps: number }> {
  const bps = swapFeeBps(env);
  const treasury = treasuryOf(env);
  if (!treasury || bps === 0) return { mode: 'none', feeAccount: null, bps: 0 };
  // Con wallet de pagos configurada, la comisión siempre va por transferencias de SOL para poder repartirla en la misma transacción.
  if (payoutWalletOf(env)) return { mode: 'transfer', feeAccount: null, bps };
  const ata = await ataExists(env, treasury, SOL_MINT);
  return ata ? { mode: 'jupiter', feeAccount: ata, bps } : { mode: 'transfer', feeAccount: null, bps };
}

export function validateSwap(p: Record<string, unknown>): SwapParams {
  const mint = typeof p.mint === 'string' ? p.mint.trim() : '';
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint) || mint === SOL_MINT) throw new HttpError(400, 'Token no válido para operar.');
  const side = p.side === 'sell' ? 'sell' : p.side === 'buy' ? 'buy' : null;
  if (!side) throw new HttpError(400, 'Indica si compras o vendes.');
  const amount = typeof p.amount === 'string' ? p.amount : typeof p.amount === 'number' ? String(Math.floor(p.amount)) : '';
  if (!/^\d{1,20}$/.test(amount) || BigInt(amount) <= 0n) throw new HttpError(400, 'Monto no válido.');
  if (side === 'buy' && BigInt(amount) > 1_000n * 1_000_000_000n) throw new HttpError(400, 'Máximo 1000 SOL por operación.');
  const slippageBps = Number(p.slippageBps ?? 100);
  if (!Number.isInteger(slippageBps) || slippageBps < 10 || slippageBps > 5000) throw new HttpError(400, 'Slippage entre 0.1% y 50%.');
  return { mint, side, amount, slippageBps };
}

export async function getQuote(env: Env, p: SwapParams, mode: Awaited<ReturnType<typeof feeMode>>): Promise<Quote> {
  const [inputMint, outputMint] = p.side === 'buy' ? [SOL_MINT, p.mint] : [p.mint, SOL_MINT];
  const qs = new URLSearchParams({ inputMint, outputMint, amount: p.amount, slippageBps: String(p.slippageBps), maxAccounts: '48', restrictIntermediateTokens: 'true' });
  if (mode.mode === 'jupiter') qs.set('platformFeeBps', String(mode.bps));
  return jup<Quote>(env, `/swap/v1/quote?${qs}`);
}

/** Comisión en lamports de SOL: compra → sobre el SOL que entra; venta → sobre el SOL que sale. */
export function feeLamportsFor(p: SwapParams, quote: Quote, mode: Awaited<ReturnType<typeof feeMode>>): bigint {
  if (mode.mode === 'none') return 0n;
  if (mode.mode === 'jupiter') return BigInt(quote.platformFee?.amount ?? '0');
  const solSide = BigInt(p.side === 'buy' ? quote.inAmount : quote.outAmount);
  return (solSide * BigInt(mode.bps)) / 10_000n;
}

type JupIx = { programId: string; accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: string };
type SwapIxResponse = {
  computeBudgetInstructions?: JupIx[]; setupInstructions?: JupIx[]; swapInstruction: JupIx; cleanupInstruction?: JupIx | null;
  otherInstructions?: JupIx[]; addressLookupTableAddresses?: string[]; blockhashWithMetadata?: { blockhash?: number[] | string; lastValidBlockHeight?: number };
};

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toIx = (ix: JupIx): Instruction => ({
  programAddress: address(ix.programId),
  accounts: ix.accounts.map((a) => ({
    address: address(a.pubkey),
    role: a.isSigner ? (a.isWritable ? AccountRole.WRITABLE_SIGNER : AccountRole.READONLY_SIGNER) : a.isWritable ? AccountRole.WRITABLE : AccountRole.READONLY,
  })),
  data: b64(ix.data),
});

async function lookupTables(env: Env, tables: string[]): Promise<Record<Address, Address[]>> {
  if (tables.length === 0) return {};
  const res = await rpcWithFallback<{ value: ({ data: [string, string] } | null)[] }>(env, 'getMultipleAccounts', [tables, { encoding: 'base64', commitment: 'confirmed' }]);
  const decoder = getAddressDecoder();
  const out: Record<Address, Address[]> = {};
  tables.forEach((table, i) => {
    const raw = res?.value?.[i]?.data?.[0];
    if (!raw) throw new HttpError(502, 'No se pudieron leer las tablas de direcciones del swap.');
    const bytes = b64(raw);
    const list: Address[] = [];
    for (let o = 56; o + 32 <= bytes.length; o += 32) list.push(decoder.decode(bytes.subarray(o, o + 32)));
    out[address(table)] = list;
  });
  return out;
}

async function latest(env: Env) {
  const r = await rpcWithFallback<{ value?: { blockhash?: string; lastValidBlockHeight?: number } }>(env, 'getLatestBlockhash', [{ commitment: 'confirmed' }]);
  if (!r?.value?.blockhash || typeof r.value.lastValidBlockHeight !== 'number') throw new HttpError(502, 'No se pudo obtener el blockhash de Solana.');
  return { blockhash: r.value.blockhash, lastValidBlockHeight: r.value.lastValidBlockHeight };
}

export const swapMemo = (userHash: string) => `cleopad:swap:${userHash}`;

export async function buildSwapTransaction(
  env: Env,
  p: SwapParams & { wallet: string; userHash: string; userId?: string; db?: Supabase | null },
): Promise<{ transaction: string; quote: Quote; feeLamports: string; feeMode: string; split: { treasuryLamports: number; payoutLamports: number; reason: string } | null }> {
  const mode = await feeMode(env);
  const quote = await getQuote(env, p, mode);
  const ixs = await jup<SwapIxResponse>(env, '/swap/v1/swap-instructions', {
    method: 'POST',
    body: {
      quoteResponse: quote,
      userPublicKey: p.wallet,
      wrapAndUnwrapSol: true,
      dynamicComputeUnitLimit: true,
      prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 1_000_000, priorityLevel: 'high' } },
      ...(mode.mode === 'jupiter' && mode.feeAccount ? { feeAccount: mode.feeAccount } : {}),
    },
  });
  const fee = feeLamportsFor(p, quote, mode);
  const extra: Instruction[] = [];
  const treasury = treasuryOf(env);
  let split: { treasuryLamports: number; payoutLamports: number; reason: string } | null = null;
  const transfer = (to: string, lamports: bigint) => {
    const data = new Uint8Array(12);
    const view = new DataView(data.buffer);
    view.setUint32(0, 2, true); // SystemProgram::Transfer
    view.setBigUint64(4, lamports, true);
    extra.push({
      programAddress: address(SYSTEM_PROGRAM),
      accounts: [{ address: address(p.wallet), role: AccountRole.WRITABLE_SIGNER }, { address: address(to), role: AccountRole.WRITABLE }],
      data,
    });
  };
  if (mode.mode === 'transfer' && treasury && fee > 0n) {
    // Reparto en la misma transacción: parte de referidos → wallet de pagos, resto → tesorería (respeta la renta mínima).
    const plan = await feePlan(env, p.db ?? null, p.userId ?? null, Number(fee), referralShareBps(env));
    split = { treasuryLamports: plan.treasuryLamports, payoutLamports: plan.payoutLamports, reason: plan.reason };
    for (const t of plan.transfers) transfer(t.to, BigInt(t.lamports));
  }
  extra.push({ programAddress: address(MEMO_PROGRAM), data: new TextEncoder().encode(swapMemo(p.userHash)) });

  // Jupiter calcula el límite de cómputo solo para su swap: se amplía para la transferencia y el memo.
  const budget = (ixs.computeBudgetInstructions ?? []).map((ix) => {
    const out = toIx(ix);
    const data = out.data ? new Uint8Array(out.data) : new Uint8Array();
    if (data[0] === 2 && data.length >= 5) {
      const view = new DataView(data.buffer);
      view.setUint32(1, Math.min(1_400_000, view.getUint32(1, true) + 40_000), true);
      return { ...out, data };
    }
    return out;
  });
  const instructions = [
    ...budget,
    ...(ixs.setupInstructions ?? []).map(toIx),
    toIx(ixs.swapInstruction),
    ...(ixs.cleanupInstruction ? [toIx(ixs.cleanupInstruction)] : []),
    ...(ixs.otherInstructions ?? []).map(toIx),
    ...extra,
  ];
  const [tables, bh] = await Promise.all([lookupTables(env, ixs.addressLookupTableAddresses ?? []), latest(env)]);
  const message = compressTransactionMessageUsingAddressLookupTables(
    pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayer(address(p.wallet), m),
      (m) => setTransactionMessageLifetimeUsingBlockhash({ blockhash: toBlockhash(bh.blockhash), lastValidBlockHeight: BigInt(bh.lastValidBlockHeight) }, m),
      (m) => appendTransactionMessageInstructions(instructions, m),
    ),
    tables,
  );
  const transaction = getBase64EncodedWireTransaction(compileTransaction(message));
  if (atob(transaction).length > 1232) throw new HttpError(400, 'La ruta de este swap es demasiado grande. Prueba con otro monto.');
  return { transaction, quote, feeLamports: fee.toString(), feeMode: mode.mode, split };
}

// ───────── Verificación de un swap ya enviado (para cartera/PnL, ranking y referidos) ─────────
type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } };
type SwapTx = {
  blockTime?: number | null;
  meta?: { err: unknown; preBalances: number[]; postBalances: number[]; preTokenBalances?: TokenBalance[]; postTokenBalances?: TokenBalance[] } | null;
  transaction?: { message?: { accountKeys?: ({ pubkey: string; signer?: boolean } | string)[]; instructions?: { program?: string; programId?: string; parsed?: unknown }[] } };
};

export type VerifiedTrade = { side: 'buy' | 'sell'; tokenAmount: number; solAmount: number; feeLamports: number; priceSol: number | null };

export async function verifySwap(env: Env, p: { signature: string; wallet: string; mint: string; memo: string }): Promise<VerifiedTrade> {
  const tx = await rpcWithFallback<SwapTx>(env, 'getTransaction', [p.signature, { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
  if (!tx) throw new HttpError(409, 'La transacción todavía no aparece confirmada en Solana. Reintenta en unos segundos.');
  if (tx.meta?.err) throw new HttpError(400, 'El swap falló en la red.');
  const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) => (typeof k === 'string' ? { pubkey: k, signer: false } : k));
  const signer = keys.find((k) => k.signer)?.pubkey;
  if (signer !== p.wallet) throw new HttpError(400, 'El swap no fue firmado por tu wallet.');
  const ixList = tx.transaction?.message?.instructions ?? [];
  if (!ixList.some((ix) => (ix.program === 'spl-memo' || ix.programId === MEMO_PROGRAM) && ix.parsed === p.memo)) {
    throw new HttpError(400, 'Este swap no se hizo desde CLEOPAD con tu cuenta.');
  }
  const sumFor = (list: TokenBalance[] | undefined, owner: string, mint: string) =>
    (list ?? []).filter((b) => b.owner === owner && b.mint === mint).reduce((acc, b) => acc + BigInt(b.uiTokenAmount.amount), 0n);
  const decimals = [...(tx.meta?.postTokenBalances ?? []), ...(tx.meta?.preTokenBalances ?? [])].find((b) => b.mint === p.mint)?.uiTokenAmount.decimals ?? 0;
  const tokenDelta = sumFor(tx.meta?.postTokenBalances, p.wallet, p.mint) - sumFor(tx.meta?.preTokenBalances, p.wallet, p.mint);
  if (tokenDelta === 0n) throw new HttpError(400, 'El swap no cambió tu saldo de ese token.');
  const idx = keys.findIndex((k) => k.pubkey === p.wallet);
  const solDelta = (tx.meta?.postBalances?.[idx] ?? 0) - (tx.meta?.preBalances?.[idx] ?? 0);
  const treasury = treasuryOf(env);
  const payoutWallet = payoutWalletOf(env);
  let feeLamports = 0;
  if (treasury) {
    for (const ix of ixList) {
      const parsed = ix.parsed as { type?: string; info?: { source?: string; destination?: string; lamports?: number } } | undefined;
      // La comisión puede ir repartida entre la tesorería y la wallet de pagos: cuenta ambas.
      if (ix.program === 'system' && parsed?.type === 'transfer' && parsed.info?.source === p.wallet && (parsed.info?.destination === treasury || (payoutWallet && parsed.info?.destination === payoutWallet))) feeLamports += Number(parsed.info.lamports ?? 0);
    }
    const wsol = sumFor(tx.meta?.postTokenBalances, treasury, SOL_MINT) - sumFor(tx.meta?.preTokenBalances, treasury, SOL_MINT);
    if (wsol > 0n) feeLamports += Number(wsol);
  }
  const side = tokenDelta > 0n ? 'buy' : 'sell';
  const tokenAmount = Number(tokenDelta < 0n ? -tokenDelta : tokenDelta) / 10 ** decimals;
  const solAmount = Math.abs(solDelta) / 1e9;
  return { side, tokenAmount, solAmount, feeLamports, priceSol: tokenAmount > 0 ? solAmount / tokenAmount : null };
}
