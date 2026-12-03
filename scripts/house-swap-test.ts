// Prueba mínima de compra+venta en la curva de la moneda propia, con el MISMO armado de swap de la app (buildDbcSwapTransaction),
// firmada por la wallet de pagos. Uso: SEND=1 para enviar; BUY_LAMPORTS (por defecto 2_000_000 = 0.002 SOL).
import { readFileSync } from 'node:fs';
import { Transaction } from '@solana/web3.js';
import type { Env } from '../functions/_lib/env';
import { Supabase } from '../functions/_lib/supabase';
import { buildDbcSwapTransaction } from '../functions/_lib/dbc';
import { rpcWithFallback } from '../functions/_lib/fees';
import { hotKeypair } from '../functions/_lib/dbc-run';

const root = '/workspace/cleopad/';
const devVar = (k: string) => readFileSync(`${root}.dev.vars`, 'utf8').split('\n').find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim().replace(/^"|"$/g, '');
const env = {
  SUPABASE_URL: 'https://eaefdquezqcxpnhmxupp.supabase.co', SUPABASE_SERVICE_ROLE_KEY: readFileSync(`${root}.secrets/SUPABASE_SERVICE_ROLE_KEY`, 'utf8').trim(),
  TREASURY_WALLET: 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', PAYOUT_WALLET_ADDRESS: '2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7',
  PAYOUT_WALLET_SECRET: devVar('PAYOUT_WALLET_SECRET'), SITE_URL: 'https://cleopad.pages.dev', SWAP_FEE_BPS: '50', REFERRAL_SHARE_BPS: '2500',
} as Env;
const MINT = 'FkMBsTNW42UW942TArUJDxx79gahEUNdTJzLZ7XM2wuC';
const USER_ID = 'cleopad:house';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bal = async (a: string) => (await rpcWithFallback<{ value: number }>(env, 'getBalance', [a, { commitment: 'confirmed' }]))!.value;
async function tokenBal(owner: string) {
  const r = await rpcWithFallback<{ value: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] }>(env, 'getTokenAccountsByOwner', [owner, { mint: MINT }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  return r?.value?.[0]?.account.data.parsed.info.tokenAmount.amount ?? '0';
}
async function run(side: 'buy' | 'sell', amount: string, send: boolean) {
  const db = new Supabase(env); const hot = hotKeypair(env); const wallet = hot.publicKey.toBase58();
  const d = await buildDbcSwapTransaction(env, db, { mint: MINT, side, amount, slippageBps: 500, wallet, userId: USER_ID, userHash: 'house' });
  console.log(side, 'quote', JSON.stringify(d.quote), 'split', JSON.stringify(d.split), 'bytes', d.bytes);
  const tx = Transaction.from(Buffer.from(d.transaction, 'base64')); tx.partialSign(hot);
  const b64 = tx.serialize().toString('base64');
  const before = await bal(wallet);
  const sim = await rpcWithFallback<{ value: { err: unknown; logs?: string[]; accounts?: ({ lamports: number } | null)[] } }>(env, 'simulateTransaction', [b64, { encoding: 'base64', commitment: 'confirmed', sigVerify: true, accounts: { encoding: 'base64', addresses: [wallet] } }]);
  const after = sim?.value?.accounts?.[0]?.lamports ?? 0;
  console.log(side, 'sim err', JSON.stringify(sim?.value?.err), 'delta SOL', (after - before) / 1e9, 'after', after / 1e9);
  if (sim?.value?.err) { console.log((sim.value.logs ?? []).slice(-6).join('\n')); throw new Error('sim'); }
  if (after < 0.012e9) throw new Error('dejaría la wallet muy baja');
  if (!send) return null;
  const sig = await rpcWithFallback<string>(env, 'sendTransaction', [b64, { encoding: 'base64', skipPreflight: true, maxRetries: 3 }]);
  for (let i = 0; i < 20; i++) {
    await sleep(2500);
    const s = (await rpcWithFallback<{ value: ({ confirmationStatus?: string; err: unknown } | null)[] }>(env, 'getSignatureStatuses', [[sig]]))?.value?.[0];
    if (s?.err) throw new Error(`${side} falló: ${JSON.stringify(s.err)} ${sig}`);
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) { console.log(side, 'OK', sig); return sig; }
  }
  throw new Error('sin confirmar ' + sig);
}
async function main() {
  const send = process.env.SEND === '1';
  const wallet = hotKeypair(env).publicKey.toBase58();
  const start = await bal(wallet);
  console.log('start', start / 1e9);
  if (process.env.SELL_ONLY !== '1') {
    await run('buy', process.env.BUY_LAMPORTS ?? '2000000', send);
    if (!send) return;
    await sleep(3000);
    if (process.env.BUY_ONLY === '1') { console.log('BUY_ONLY tokens', await tokenBal(wallet)); console.log('end', (await bal(wallet))/1e9); return; }
  }
  const tokens = await tokenBal(wallet);
  console.log('tokens', tokens);
  await run('sell', tokens, true);
  await sleep(2000);
  console.log('end', (await bal(wallet)) / 1e9, 'tokens left', await tokenBal(wallet));
}
main().catch((e) => { console.error('ERROR', e instanceof Error ? e.message : e); process.exit(1); });
