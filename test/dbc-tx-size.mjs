// Tamaños de las transacciones de cobro con POOLS DISTINTOS (el límite de Solana es 1232 bytes). Medido en mainnet: 1 pool = 850 B, 2 = 1162 B, 3 = 1474 B (no cabe).
// Guarda de regresión: los cobros del fundador, del creador y del cron nunca deben agrupar más de lo que cabe.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { Keypair } from '@solana/web3.js';
import { CFG_HOT, WSOL, configAccount, poolAccount, poolAddress } from './dbc-fixture.mjs';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const out = join(mkdtempSync(join(tmpdir(), 'cleopad-size-')), 'dbc.mjs');
await build({ entryPoints: ['functions/_lib/dbc.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'silent', banner: { js: "import {createRequire as __cr} from 'node:module'; const require=__cr(import.meta.url);" } });
const dbc = await import(pathToFileURL(out).href);
const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', HOT = Keypair.generate().publicKey.toBase58(), WALLET = Keypair.generate().publicKey.toBase58();
const wsol = Buffer.alloc(82); wsol[44] = 9; wsol[45] = 1;
const ms = [...Array(8)].map(() => Keypair.generate().publicKey.toBase58());
const ACC = { [WSOL]: { data: [wsol.toString('base64'), 'base64'], executable: false, lamports: 1e9, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', rentEpoch: 0, space: 82 }, [CFG_HOT]: configAccount({ feeClaimer: HOT, leftover: TREASURY }) };
for (const m of ms) ACC[poolAddress(m, CFG_HOT)] = poolAccount({ config: CFG_HOT, mint: m, creator: WALLET, reserve: 20e9, partnerFee: 1e8, creatorFee: 1e8 });
globalThis.fetch = async (_u, init) => { const b = JSON.parse(init.body); const one = (m) => ({ jsonrpc: '2.0', id: m.id, result: m.method === 'getAccountInfo' ? { context: { slot: 1 }, value: ACC[m.params[0]] ?? null } : m.method === 'getMultipleAccounts' ? { context: { slot: 1 }, value: m.params[0].map((a) => ACC[a] ?? null) } : m.method === 'getLatestBlockhash' ? { context: { slot: 1 }, value: { blockhash: Keypair.generate().publicKey.toBase58(), lastValidBlockHeight: 1 } } : m.method === 'getMinimumBalanceForRentExemption' ? 2039280 : m.method === 'getSlot' ? 1 : m.method === 'getEpochInfo' ? { epoch: 1, slotIndex: 1, slotsInEpoch: 432000, absoluteSlot: 1, blockHeight: 1, transactionCount: 1 } : null }); return new Response(JSON.stringify(Array.isArray(b) ? b.map(one) : one(b))); };
const env = { TREASURY_WALLET: TREASURY, PAYOUT_WALLET_ADDRESS: HOT, DBC_CONFIG: CFG_HOT, SOLANA_RPC_URL: 'http://x.invalid' };
const views = ms.map((m) => ({ pool: poolAddress(m, CFG_HOT), mint: m, config: CFG_HOT, creator: WALLET, partnerUnclaimedLamports: 1e8, creatorUnclaimedLamports: 1e8 }));
const size = (b64) => Buffer.from(b64, 'base64').length;
let failed = 0; const check = (n, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n} ${ok ? '' : extra}`); if (!ok) failed++; };
const MAX = 1232;
const claim = await dbc.buildClaimTransactions(env, { feeClaimer: HOT, trading: views, creation: views.map((v) => v.pool) });
check('cobro del partner con 8 pools distintos: todas las transacciones caben en 1232 bytes', claim.every((x) => size(x.transaction) <= MAX), JSON.stringify(claim.map((x) => [x.kind, x.pools.length, size(x.transaction)])));
check('cobro del partner: como máximo 2 pools de trading por transacción', claim.filter((x) => x.kind === 'trading').every((x) => x.pools.length <= dbc.CLAIMS_PER_TX) && dbc.CLAIMS_PER_TX === 2);
const mine = await dbc.buildCreatorClaimTransactions(env, { creator: WALLET, pools: views });
check('cobro del creador con 8 pools distintos: todas caben en 1232 bytes', mine.length === 4 && mine.every((x) => size(x.transaction) <= MAX), JSON.stringify(mine.map((x) => [x.pools.length, size(x.transaction)])));
// El cron añade una transferencia a la tesorería (≈ 49 bytes) a un grupo de CLAIMS_PER_TX pools: sigue cabiendo.
const { ixs } = await dbc.buildClaimInstructions(env, { feeClaimer: HOT, trading: views.slice(0, dbc.CLAIMS_PER_TX) });
const { SystemProgram, Transaction, PublicKey } = await import('@solana/web3.js');
const tx = new Transaction(); tx.feePayer = new PublicKey(HOT); tx.recentBlockhash = Keypair.generate().publicKey.toBase58();
tx.add(...ixs, SystemProgram.transfer({ fromPubkey: new PublicKey(HOT), toPubkey: new PublicKey(TREASURY), lamports: 1e8 }));
const bytes = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).length + 64; // + firma de la wallet de pagos
check(`cobro automático del cron (2 pools + transferencia a la tesorería) = ${bytes} B ≤ 1232`, bytes <= MAX);
console.log(failed ? `\n${failed} FALLOS` : '\nTODO OK'); process.exit(failed ? 1 : 0);
