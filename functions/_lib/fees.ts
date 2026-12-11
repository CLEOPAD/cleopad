// Comisiones en SOL: configuración, intención de pago y verificación on-chain de la transferencia.
import { BASE58, PUBLIC_RPCS } from './market';
import { DEVNET_PUBLIC_RPCS } from './cluster';
import { HttpError, type Env } from './env';

export type FeeKind = 'verification' | 'launch' | 'boost';
export const LAMPORTS_PER_SOL = 1_000_000_000;
export const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const DEFAULTS: Record<FeeKind, number> = { verification: 0.1, launch: 0.05, boost: 0.02 };

function parseSol(raw: string | undefined, fallback: number): number {
  const value = raw === undefined || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(value) && value > 0 && value < 1000 ? value : fallback;
}

export function treasuryOf(env: Env): string | null {
  const t = env.TREASURY_WALLET?.trim();
  return t && BASE58.test(t) ? t : null;
}

/** Wallet de pagos (hot wallet): también recibe parte de las comisiones (reparto en la misma transacción). */
export function payoutWalletOf(env: Env): string | null {
  const a = env.PAYOUT_WALLET_ADDRESS?.trim();
  return a && BASE58.test(a) ? a : null;
}

export function feeLamports(env: Env, kind: FeeKind): number {
  const raw = kind === 'verification' ? env.FEE_VERIFICATION_SOL : kind === 'launch' ? env.FEE_LAUNCH_SOL : env.FEE_BOOST_SOL;
  return Math.round(parseSol(raw, DEFAULTS[kind]) * LAMPORTS_PER_SOL);
}

export function feeConfig(env: Env) {
  const treasury = treasuryOf(env);
  const entry = (kind: FeeKind) => ({ lamports: feeLamports(env, kind), sol: feeLamports(env, kind) / LAMPORTS_PER_SOL });
  return {
    configured: treasury !== null,
    treasury,
    payoutWallet: payoutWalletOf(env),
    fees: { verification: entry('verification'), launch: entry('launch'), boost: entry('boost') },
  };
}

export function requireTreasury(env: Env): string {
  const treasury = treasuryOf(env);
  if (!treasury) throw new HttpError(503, 'Las comisiones no están configuradas todavía (falta TREASURY_WALLET).');
  return treasury;
}

/** Memo que une el pago a un usuario y a un objetivo concreto: nadie puede reclamar el pago de otro. */
export const feeMemo = (kind: FeeKind, ref: string, userHash: string) => `cleopad:${kind}:${ref}:${userHash}`;

export function endpoints(env: Env): string[] {
  const own = env.SOLANA_RPC_URL ? [env.SOLANA_RPC_URL] : [];
  const pub = env.SOLANA_CLUSTER === 'devnet' ? DEVNET_PUBLIC_RPCS : PUBLIC_RPCS;
  return env.SOLANA_RPC_STRICT === '1' && own.length ? own : [...own, ...pub];
}

/** Llamada JSON-RPC con la misma lógica de respaldo que el saldo: prueba cada RPC hasta que uno responde. */
export async function rpcWithFallback<T>(env: Env, method: string, params: unknown[], accept: (result: unknown) => boolean = () => true): Promise<T | null> {
  let last: T | null = null;
  let anyOk = false;
  for (const rpc of endpoints(env)) {
    try {
      const response = await fetch(rpc, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 'cleopad', method, params }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error(`RPC HTTP ${response.status}`);
      const payload = (await response.json()) as { result?: T; error?: { message?: string } };
      if (payload.error) throw new Error(payload.error.message ?? 'error RPC');
      anyOk = true;
      if (payload.result != null && accept(payload.result)) return payload.result;
      last = payload.result ?? null;
    } catch (error) {
      console.error('solana rpc failed', new URL(rpc).host, method, error instanceof Error ? error.message : error);
    }
  }
  if (!anyOk) throw new HttpError(502, 'No se pudo consultar Solana mainnet. Inténtalo de nuevo en unos segundos.');
  return last;
}

export async function latestBlockhash(env: Env): Promise<{ blockhash: string; lastValidBlockHeight: number }> {
  const result = await rpcWithFallback<{ value?: { blockhash?: string; lastValidBlockHeight?: number } }>(env, 'getLatestBlockhash', [{ commitment: 'confirmed' }]);
  const value = result?.value;
  if (!value?.blockhash || typeof value.lastValidBlockHeight !== 'number') throw new HttpError(502, 'No se pudo obtener el blockhash de Solana.');
  return { blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight };
}

type ParsedIx = { program?: string; programId?: string; parsed?: unknown };
type TxResult = {
  meta?: { err: unknown } | null;
  transaction?: { message?: { accountKeys?: ({ pubkey: string; signer?: boolean } | string)[]; instructions?: ParsedIx[] } };
};

export const SIGNATURE_RE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

/**
 * Verifica on-chain que la firma corresponde a una transacción confirmada, firmada por `wallet`, que envía en total
 * al menos `minLamports` a la tesorería y/o a la wallet de pagos (reparto de la comisión) y con el memo esperado.
 * Devuelve los lamports pagados en total y los que fueron a la wallet de pagos.
 */
export async function verifyFeeTransaction(
  env: Env,
  p: { signature: string; wallet: string; treasury: string; payout?: string | null; minLamports: number; memo: string },
): Promise<{ paid: number; payoutPaid: number }> {
  if (!SIGNATURE_RE.test(p.signature)) throw new HttpError(400, 'La firma de la transacción no es válida.');
  const tx = await rpcWithFallback<TxResult>(env, 'getTransaction', [
    p.signature,
    { commitment: 'confirmed', encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 },
  ]);
  if (!tx) throw new HttpError(409, 'La transacción todavía no aparece confirmada en Solana. Espera unos segundos y reintenta con la misma firma.');
  if (tx.meta?.err) throw new HttpError(400, 'La transacción falló en la red; no cuenta como pago.');
  const message = tx.transaction?.message;
  const keys = (message?.accountKeys ?? []).map((k) => (typeof k === 'string' ? { pubkey: k, signer: false } : k));
  const signer = keys.find((k) => k.signer)?.pubkey ?? keys[0]?.pubkey;
  if (!signer || signer !== p.wallet) throw new HttpError(400, 'La transacción no fue firmada por tu wallet.');

  let toTreasury = 0;
  let toPayout = 0;
  let memoOk = false;
  for (const ix of message?.instructions ?? []) {
    const parsed = ix.parsed as { type?: string; info?: { source?: string; destination?: string; lamports?: number | string } } | string | undefined;
    if ((ix.program === 'spl-memo' || ix.programId === MEMO_PROGRAM) && typeof parsed === 'string' && parsed === p.memo) memoOk = true;
    if (ix.program === 'system' && parsed && typeof parsed === 'object' && parsed.type === 'transfer') {
      const { source, destination, lamports } = parsed.info ?? {};
      const amount = Number(lamports);
      if (source !== p.wallet || !Number.isSafeInteger(amount) || amount <= 0) continue;
      if (destination === p.treasury) toTreasury += amount;
      else if (p.payout && destination === p.payout) toPayout += amount;
    }
  }
  const paid = toTreasury + toPayout;
  if (paid < p.minLamports) {
    throw new HttpError(400, `La transacción no envía al menos ${p.minLamports / LAMPORTS_PER_SOL} SOL a CLEOPAD (tesorería + wallet de pagos).`);
  }
  if (!memoOk) throw new HttpError(400, 'La transacción no corresponde a esta solicitud (memo distinto). Genera un pago nuevo desde la app.');
  return { paid, payoutPaid: toPayout };
}
