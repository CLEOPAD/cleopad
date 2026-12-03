// Lanza la moneda propia de CLEOPAD con la wallet de pagos como creadora, por la MISMA config DBC y el mismo código de lanzamiento de la app.
// Uso: node (bundle con esbuild) — lee secretos de .dev.vars/.secrets sin imprimirlos. SEND=1 para enviar; si no, solo simula.
import { readFileSync } from 'node:fs';
import { Transaction } from '@solana/web3.js';
import type { Env } from '../functions/_lib/env';
import { Supabase } from '../functions/_lib/supabase';
import { buildLaunchTransaction, loadConfig, readPools, siteUrl } from '../functions/_lib/dbc';
import { rpcWithFallback } from '../functions/_lib/fees';
import { hotKeypair } from '../functions/_lib/dbc-run';
import { sha } from '../functions/_lib/http';

const root = '/workspace/cleopad/';
const devVar = (k: string) => readFileSync(`${root}.dev.vars`, 'utf8').split('\n').find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1).trim().replace(/^"|"$/g, '');
const env: Env = {
  SUPABASE_URL: 'https://eaefdquezqcxpnhmxupp.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: readFileSync(`${root}.secrets/SUPABASE_SERVICE_ROLE_KEY`, 'utf8').trim(),
  TREASURY_WALLET: 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p',
  PAYOUT_WALLET_ADDRESS: '2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7',
  PAYOUT_WALLET_SECRET: devVar('PAYOUT_WALLET_SECRET'),
  SITE_URL: 'https://cleopad.pages.dev', SWAP_FEE_BPS: '50', REFERRAL_SHARE_BPS: '2500',
  // La tarifa de la app iría a nosotros mismos: se deja en el mínimo = tarifa on-chain de la curva → comisión de app 0.
  FEE_DBC_LAUNCH_SOL: '0.01',
} as Env;

const USER_ID = 'cleopad:house';
const token = {
  name: 'CLEOPAD', symbol: 'CLEOPAD', description: 'La terminal y launchpad de memecoins de Solana en español.',
  twitter: 'https://x.com/CleopadApp', telegram: null as string | null, website: 'https://cleopad.pages.dev',
};
const IMAGE = '/workspace/cleopad-review/x-brand/perfil.png';
const MIN_LEFT = 0.012e9; // nunca dejar la wallet por debajo de esto

async function main() {
  const db = new Supabase(env);
  const hot = hotKeypair(env);
  const wallet = hot.publicKey.toBase58();
  const cfg = await loadConfig(env, db);
  console.log('config', cfg.address, 'feeClaimer', cfg.feeClaimer, 'leftover', cfg.leftoverReceiver, 'creationFee', cfg.poolCreationFeeLamports, 'threshold', cfg.thresholdLamports);
  if (cfg.feeClaimer !== wallet) throw new Error('feeClaimer no es la wallet de pagos');
  const before = (await rpcWithFallback<{ value: number }>(env, 'getBalance', [wallet, { commitment: 'confirmed' }]))!.value;
  console.log('balance', before / 1e9);

  const send = process.env.SEND === '1';
  const userHash = await sha(USER_ID);
  let metadataUri = 'https://eaefdquezqcxpnhmxupp.supabase.co/storage/v1/object/public/launch-assets/dryrun/dryrun.json';
  let imageUrl = 'https://eaefdquezqcxpnhmxupp.supabase.co/storage/v1/object/public/launch-assets/dryrun/dryrun.png';
  if (send) {
    const folder = `${userHash}/${crypto.randomUUID()}`;
    imageUrl = await db.uploadObject('launch-assets', `${folder}.png`, new Uint8Array(readFileSync(IMAGE)), 'image/png');
    const meta = {
      name: token.name, symbol: token.symbol, description: token.description, image: imageUrl, showName: true, createdOn: siteUrl(env),
      twitter: token.twitter, website: token.website,
      properties: { category: 'image', files: [{ uri: imageUrl, type: 'image/png' }] },
      attributes: [{ trait_type: 'Launchpad', value: 'CLEOPAD' }],
    };
    metadataUri = await db.uploadObject('launch-assets', `${folder}.json`, new TextEncoder().encode(JSON.stringify(meta)), 'application/json');
    console.log('imageUrl', imageUrl); console.log('metadataUri', metadataUri, metadataUri.length);
  }

  const built = await buildLaunchTransaction(env, db, { wallet, userId: USER_ID, userHash, name: token.name, symbol: token.symbol, uri: metadataUri, devBuyLamports: 0 });
  console.log('mint', built.mint, 'pool', built.pool, 'bytes', built.bytes, 'costs', JSON.stringify(built.costs));
  const tx = Transaction.from(Buffer.from(built.transaction, 'base64'));
  tx.partialSign(hot);
  const b64 = tx.serialize().toString('base64');
  const sim = await rpcWithFallback<{ value: { err: unknown; logs?: string[]; unitsConsumed?: number; accounts?: ({ lamports: number } | null)[] } }>(env, 'simulateTransaction', [b64, { encoding: 'base64', commitment: 'confirmed', sigVerify: true, accounts: { encoding: 'base64', addresses: [wallet] } }]);
  const after = sim?.value?.accounts?.[0]?.lamports ?? 0;
  console.log('sim err', JSON.stringify(sim?.value?.err), 'units', sim?.value?.unitsConsumed, 'after', after / 1e9, 'cost', (before - after) / 1e9);
  if (sim?.value?.err) { console.log((sim.value.logs ?? []).slice(-8).join('\n')); throw new Error('simulación falló'); }
  if (after < MIN_LEFT) throw new Error(`quedaría ${after / 1e9} SOL: no se envía`);
  if (!send) { console.log('DRY RUN: no se envió nada'); return; }

  await db.rest('dbc_launches', { method: 'POST', prefer: 'return=minimal', body: { user_id: USER_ID, wallet, mint: built.mint, pool: built.pool, config: built.config, name: token.name, symbol: token.symbol, description: token.description, image_url: imageUrl, metadata_uri: metadataUri, twitter: token.twitter, telegram: null, website: token.website, dev_buy_lamports: 0 } });
  const signature = await rpcWithFallback<string>(env, 'sendTransaction', [b64, { encoding: 'base64', skipPreflight: true, maxRetries: 3 }]);
  console.log('signature', signature);
  let ok = false;
  for (let i = 0; i < 20 && !ok; i++) {
    await new Promise((r) => setTimeout(r, 2500));
    const st = await rpcWithFallback<{ value: ({ confirmationStatus?: string; err: unknown } | null)[] }>(env, 'getSignatureStatuses', [[signature]]);
    const s = st?.value?.[0];
    if (s?.err) throw new Error(`falló en la red: ${JSON.stringify(s.err)}`);
    ok = !!s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized');
  }
  if (!ok) throw new Error('sin confirmar todavía; revisar ' + signature);
  let view;
  for (let i = 0; i < 6 && !view; i++) { view = (await readPools(env, db, [built.pool])).get(built.pool); if (!view) await new Promise((r) => setTimeout(r, 2000)); }
  if (!view) throw new Error('pool no legible aún');
  if (view.config !== cfg.address || view.mint !== built.mint || view.creator !== wallet) throw new Error('pool no coincide');
  const now = new Date().toISOString();
  await db.rest(`dbc_launches?mint=eq.${built.mint}&status=eq.pending`, { method: 'PATCH', prefer: 'return=minimal', body: { status: 'live', signature, confirmed_at: now, quote_reserve_lamports: view.quoteReserveLamports, threshold_lamports: view.thresholdLamports, price_sol: view.priceSol, market_cap_sol: view.marketCapSol, synced_at: now } });
  const end = (await rpcWithFallback<{ value: number }>(env, 'getBalance', [wallet, { commitment: 'confirmed' }]))!.value;
  console.log('LIVE', JSON.stringify({ mint: built.mint, pool: built.pool, signature, priceSol: view.priceSol, mcapSol: view.marketCapSol, balance: end / 1e9 }));
}
main().catch((e) => { console.error('ERROR', e instanceof Error ? e.message : e); process.exit(1); });
