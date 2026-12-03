// Estimación de CPU de las operaciones pesadas de los lanzamientos DBC, para compararla con el límite del plan GRATIS de Cloudflare Workers/Pages
// (10 ms de CPU por petición o ejecución de cron; el plan de pago, 30 s). Sin red: RPC simulado con bytes reales de mainnet; se mide CPU del proceso (no la espera).
// Uso: node test/cpu-estimate.mjs   (la CPU de V8 en Node es comparable a la de workerd; lo útil es el orden de magnitud: ≪10 ms o ≫10 ms)
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Keypair } from '@solana/web3.js';
import { CFG_HOT, WSOL, configAccount, poolAccount, poolAddress } from './dbc-fixture.mjs';

const dir = mkdtempSync(join(tmpdir(), 'cleopad-cpu-'));
await build({ entryPoints: ['functions/_lib/dbc.ts'], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'dbc.mjs'), logLevel: 'silent', banner: { js: "import {createRequire as __cr} from 'node:module'; const require=__cr(import.meta.url);" } });
const dbc = await import(pathToFileURL(join(dir, 'dbc.mjs')).href);

const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', HOT = Keypair.generate().publicKey.toBase58(), WALLET = Keypair.generate().publicKey.toBase58();
const mint = Keypair.generate().publicKey.toBase58();
const mints3 = [...Array(3)].map(() => Keypair.generate().publicKey.toBase58());
const wsol = Buffer.alloc(82); wsol[44] = 9; wsol[45] = 1;
const ACC = {
  [WSOL]: { data: [wsol.toString('base64'), 'base64'], executable: false, lamports: 1e9, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', rentEpoch: 0, space: 82 },
  [CFG_HOT]: configAccount({ feeClaimer: HOT, leftover: TREASURY }),
  [poolAddress(mint, CFG_HOT)]: poolAccount({ config: CFG_HOT, mint, creator: WALLET, reserve: 20e9 }),
};
for (const m of mints3) ACC[poolAddress(m, CFG_HOT)] = poolAccount({ config: CFG_HOT, mint: m, creator: WALLET, reserve: 20e9, partnerFee: 1e8 });
globalThis.fetch = async (_url, init) => {
  const b = JSON.parse(init.body); const one = (m) => {
    const ctx = { slot: 1 };
    const r = m.method === 'getAccountInfo' ? { context: ctx, value: ACC[m.params[0]] ?? null }
      : m.method === 'getMultipleAccounts' ? { context: ctx, value: m.params[0].map((a) => ACC[a] ?? null) }
      : m.method === 'getLatestBlockhash' ? { context: ctx, value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1234 } }
      : m.method === 'getMinimumBalanceForRentExemption' ? 2039280 : m.method === 'getSlot' ? 1 : m.method === 'getEpochInfo' ? { epoch: 1, slotIndex: 1, slotsInEpoch: 432000, absoluteSlot: 1, blockHeight: 1, transactionCount: 1 } : null;
    return { jsonrpc: '2.0', id: m.id, result: r };
  };
  return new Response(JSON.stringify(Array.isArray(b) ? b.map(one) : one(b)), { headers: { 'content-type': 'application/json' } });
};
const env = { TREASURY_WALLET: TREASURY, PAYOUT_WALLET_ADDRESS: HOT, DBC_CONFIG: CFG_HOT, SOLANA_RPC_URL: 'http://rpc.invalid', FEE_DBC_LAUNCH_SOL: '0.05' };
const cpuMs = async (fn) => { const a = process.cpuUsage(); const t = performance.now(); const out = await fn(); const c = process.cpuUsage(a); return { ms: (c.user + c.system) / 1000, wall: performance.now() - t, out }; };
const rows = []; let PERTX = Number(process.env.PERTX ?? 3);
const run = async (name, fn, reps = 4) => { const xs = []; for (let i = 0; i < reps; i++) xs.push(await cpuMs(fn)); rows.push({ name, cold: xs[0].ms, warm: Math.min(...xs.slice(1).map((x) => x.ms)) }); };

await run('swap/quote en la curva (config + pool + matemática del programa)', () => dbc.dbcQuote(env, null, { mint, side: 'buy', amount: String(1e8), slippageBps: 100 }));
await run('swap/build en la curva (sin firma del servidor)', () => dbc.buildDbcSwapTransaction(env, null, { mint, side: 'buy', amount: String(1e8), slippageBps: 100, wallet: WALLET, userId: 'u', userHash: 'h' }));
await run('lanzar: prepare (crear pool + compra inicial + firma de la clave del mint)', () => dbc.buildLaunchTransaction(env, null, { wallet: WALLET, userId: 'u', userHash: 'h', name: 'Gato', symbol: 'GATO', uri: 'https://x/m.json', devBuyLamports: 5e8 }));
await run('cobro de comisiones del partner (3 pools)', () => dbc.buildClaimTransactions(env, { feeClaimer: HOT, trading: mints3.map((m) => ({ pool: poolAddress(m, CFG_HOT), mint: m, config: CFG_HOT, creator: WALLET, partnerUnclaimedLamports: 1e8 })), creation: [], perTx: PERTX }), 3).catch((e) => rows.push({ name: `cobro: ${e.message.slice(0, 60)}`, cold: NaN, warm: NaN }));
await run('crear la config (una sola vez)', () => dbc.buildConfigTransaction(env, { admin: WALLET, claimer: 'payout' }), 3);
console.log('\nCPU estimada por operación (ms) — límite plan GRATIS de Cloudflare: 10 ms por petición/ejecución');
for (const r of rows) console.log(`${(Number.isFinite(r.cold) ? r.cold.toFixed(1) : '—').padStart(7)} ms en frío · ${(Number.isFinite(r.warm) ? r.warm.toFixed(1) : '—').padStart(6)} ms en caliente   ${r.name}`);
process.exit(0);
