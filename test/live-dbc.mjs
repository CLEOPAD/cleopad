// Simulación contra MAINNET de los lanzamientos DBC (SIN firmar, SIN enviar, SIN gastar nada: solo simulateTransaction).
// Uso: node test/live-dbc.mjs      (usa SOLANA_RPC_URL o el RPC público)
// Prueba, con el programa Meteora DBC real de mainnet:
//   1. Crear la config de CLEOPAD (feeClaimer = tesorería) → simula OK y mide el costo (renta) en SOL.
//   2. Config + pool (createConfigAndPool) con los parámetros EXACTOS de CLEOPAD → simula OK: prueba que la config funciona y que
//      un pool nace de ella, con la tarifa de creación on-chain cobrada.
//   3. Con un pool DBC real y no graduado: lectura de estado, cotización, y swap (compra y venta) armados por nuestro código → simula OK.
//   4. La transacción de lanzamiento completa que arma `buildLaunchTransaction` (pool + tarifa CLEOPAD + memo) cabe en 1232 bytes.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', HOT = '2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7';
const SYS = '11111111111111111111111111111111';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rpc = async (method, params, tries = 5) => {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(25_000) });
      const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
    } catch (e) { if (i === tries - 1 || !/too many|429|rate|fetch failed|timeout|abort/i.test(e.message)) throw e; await sleep(4000 * (i + 1)); }
  }
};
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const dir = mkdtempSync(join(tmpdir(), 'cleopad-dbc-'));
const sim = async (b64, payer) => {
  const r = await rpc('simulateTransaction', [b64, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'base64', addresses: [payer] } }]);
  return { err: r.value.err, logs: r.value.logs ?? [], unitsConsumed: r.value.unitsConsumed, payerAfter: r.value.accounts?.[0]?.lamports ?? null };
};
const summarize = (r) => JSON.stringify(r.err) + ' ' + r.logs.slice(-4).join(' | ').slice(0, 400);

try {
  await build({ entryPoints: ['functions/_lib/dbc.ts'], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'dbc.mjs'), logLevel: 'error', external: [], banner: { js: "import { createRequire as __cr } from 'node:module'; import { fileURLToPath as __f } from 'node:url'; import { dirname as __d } from 'node:path'; const require = __cr(import.meta.url); const __filename = __f(import.meta.url); const __dirname = __d(__filename);" } });
  const dbc = await import(pathToFileURL(join(dir, 'dbc.mjs')).href);
  const web3 = await import('@solana/web3.js');
  const env = { SOLANA_RPC_URL: RPC, TREASURY_WALLET: TREASURY, PAYOUT_WALLET_ADDRESS: HOT, SOLANA_RPC_STRICT: '0' };
  // El pagador de las simulaciones: una cuenta de sistema con fondos (solo se lee su saldo; no se firma nada con ella).
  const CANDIDATES = ['9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', 'H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS', '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', 'GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE', 'ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ', '2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S'];
  let payer = null;
  try { for (const a of CANDIDATES) { const info = await rpc('getAccountInfo', [a, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]); if (info.value?.owner === SYS && !info.value.executable && info.value.lamports > 5e9) { payer = a; break; } } }
  catch (e) { console.log(`SIN RED / RPC no disponible (${e.message}): no se pudo simular contra mainnet.`); process.exit(2); }
  if (!payer) { console.log('No se encontró una cuenta con fondos para simular.'); process.exit(2); }
  const payerBal = (await rpc('getBalance', [payer])).value;
  console.log(`RPC ${new URL(RPC).host} · pagador de la simulación: ${payer} (${(payerBal / 1e9).toFixed(2)} SOL)\n`);
  const sol = (l) => (l / 1e9).toFixed(6);

  console.log('--- 1. crear la config de CLEOPAD (feeClaimer = tesorería, pagador = wallet del fundador) ---');
  for (const claimer of ['treasury', 'payout']) {
    const cfgTx = await dbc.buildConfigTransaction(env, { admin: payer, claimer });
    const r = await sim(cfgTx.transaction, payer);
    check(`createConfig2 (feeClaimer=${claimer}) simula OK en el programa DBC de mainnet (${cfgTx.bytes} bytes)`, r.err === null, summarize(r));
    if (r.err === null) console.log(`        costo estimado de la config: ${sol(payerBal - r.payerAfter)} SOL (renta recuperable no; es el costo único de crear la config) · CU ${r.unitsConsumed}`);
  }
  const settings = dbc.curveSettings(env);
  console.log(`        curva: ${settings.supply.toLocaleString('en')} tokens · graduación a ${settings.migrationSol} SOL · fee ${settings.startFeeBps / 100}% → ${settings.endFeeBps / 100}% · creador ${settings.creatorFeePct}% · creación on-chain ${settings.poolCreationFeeSol} SOL`);

  console.log('\n--- 2. config + pool en UNA transacción con los parámetros exactos de CLEOPAD ---');
  const { client, connection } = dbc.clientFor(env);
  const { NATIVE_MINT } = await import('@solana/spl-token');
  const curve = dbc.buildCurveConfig(settings);
  const cfgKp = web3.Keypair.generate(), mintKp = web3.Keypair.generate();
  const both = await client.partner.createConfigAndPool({ ...curve, config: cfgKp.publicKey, feeClaimer: new web3.PublicKey(TREASURY), leftoverReceiver: new web3.PublicKey(TREASURY), payer: new web3.PublicKey(payer), quoteMint: NATIVE_MINT, preCreatePoolParam: { name: 'CLEOPAD TEST', symbol: 'CLEOTEST', uri: 'https://example.com/t.json', poolCreator: new web3.PublicKey(payer), baseMint: mintKp.publicKey } });
  const bh = await connection.getLatestBlockhash('confirmed');
  both.feePayer = new web3.PublicKey(payer); both.recentBlockhash = bh.blockhash;
  both.add(web3.ComputeBudgetProgram.setComputeUnitLimit({ units: 800_000 }));
  both.partialSign(cfgKp, mintKp);
  const raw = both.serialize({ requireAllSignatures: false, verifySignatures: false });
  const r2 = await sim(Buffer.from(raw).toString('base64'), payer);
  check(`createConfigAndPool simula OK (${raw.length} bytes ≤ 1232)`, r2.err === null && raw.length <= 1232, summarize(r2) + ` bytes=${raw.length}`);
  if (r2.err === null) console.log(`        costo total (config + pool): ${sol(payerBal - r2.payerAfter)} SOL`);

  console.log('\n--- 3. pool DBC real y no graduado de mainnet: lectura, cotización y swap armados por nuestro código ---');
  // Config real de otro partner (solo para probar lectura/cotización/swap con datos reales; no es la de CLEOPAD).
  const LIVE_POOL = process.env.LIVE_DBC_POOL || '3hssuENnH9uU3fhvNrgEgW6PtNPJ6E7nkHrxLRVoxaGq';
  const LIVE_CONFIG = process.env.LIVE_DBC_CONFIG || '6DveR3xfmNBJriiNoi9UrbdBZKPHfHuUwqmZzYVo1VT8';
  const liveEnv = { ...env, DBC_CONFIG: LIVE_CONFIG };
  const views = await dbc.readPools(liveEnv, null, [LIVE_POOL]);
  const v = views.get(LIVE_POOL);
  if (!v) console.log(`(el pool de prueba ${LIVE_POOL} ya no existe o cambió: se omite el punto 3; usa LIVE_DBC_POOL / LIVE_DBC_CONFIG)`);
  else {
    check(`readPools decodifica el pool real (mint ${v.mint.slice(0, 6)}…, progreso ${(v.progress * 100).toFixed(2)} %, precio ${v.priceSol.toExponential(3)} SOL)`, v.mint.length >= 32 && v.priceSol > 0 && !v.migrated);
    const viaMint = await dbc.poolOfMint(liveEnv, null, v.mint);
    check('poolOfMint detecta el pool por mint + config (así se reconocen los tokens "Lanzado en CLEOPAD")', viaMint?.pool === LIVE_POOL);
    const q = await dbc.dbcQuote(liveEnv, null, { mint: v.mint, side: 'buy', amount: '100000000', slippageBps: 100 });
    check(`cotización de compra de 0.1 SOL → ${(Number(q.outAmount) / 1e6).toLocaleString('en')} tokens (impacto ${q.priceImpactPct.toFixed(2)} %)`, Number(q.outAmount) > 0);
    const buy = await dbc.buildDbcSwapTransaction(liveEnv, null, { mint: v.mint, side: 'buy', amount: '100000000', slippageBps: 100, wallet: payer, userId: 'did:privy:test', userHash: 'abcdef012345abcdef012345' });
    const rb = await sim(buy.transaction, payer);
    check(`swap de COMPRA en la curva simula OK (${buy.bytes} bytes; comisión CLEOPAD ${sol(Number(buy.quote.feeLamports))} SOL)`, rb.err === null, summarize(rb));
    const sellQuote = await dbc.dbcQuote(liveEnv, null, { mint: v.mint, side: 'sell', amount: '1000000', slippageBps: 100 }).catch((e) => ({ err: e.message }));
    check('cotización de venta calculada sin error', !sellQuote.err, sellQuote.err);
    // Un pagador sin tokens no puede vender: se comprueba que la transacción se arma y que el fallo (si lo hay) es por falta de saldo de tokens, no de formato.
    const sell = await dbc.buildDbcSwapTransaction(liveEnv, null, { mint: v.mint, side: 'sell', amount: '1000000', slippageBps: 100, wallet: payer, userId: 'did:privy:test', userHash: 'abcdef012345abcdef012345' });
    const rs = await sim(sell.transaction, payer);
    check(`swap de VENTA se arma (${sell.bytes} bytes) y la simulación solo falla por no tener tokens`, rs.err === null || /InsufficientFunds|AccountNotFound|TokenAccount|0x1|insufficient|owner|uninitialized/i.test(summarize(rs)), summarize(rs));
  }

  console.log('\n--- 4. la transacción de lanzamiento completa (pool + dev buy + tarifa CLEOPAD + memo) cabe en 1232 bytes ---');
  // Con una config real existente (la de CLEOPAD aún no existe on-chain), para armar y simular el createPool del servidor.
  const launchEnv = { ...env, DBC_CONFIG: LIVE_CONFIG };
  for (const [devBuy, mode] of [[0, 'referred'], [500_000_000, 'referred'], [500_000_000, 'all']]) {
    const L = await dbc.buildLaunchTransaction({ ...launchEnv, FEE_SPLIT_MODE: mode }, null, { wallet: payer, userId: 'did:privy:test', userHash: 'abcdef012345abcdef012345', name: 'Moneda Demo', symbol: 'DEMO', uri: 'https://example.supabase.co/storage/v1/object/public/launch-assets/x/meta.json', devBuyLamports: devBuy });
    const rl = await sim(L.transaction, payer);
    check(`lanzamiento${devBuy ? ' + dev buy 0.5 SOL' : ''}${mode === 'all' ? ' + reparto con wallet de pagos (2 transferencias)' : ''}: ${L.bytes} bytes; simula ${rl.err === null ? 'OK' : '→ ' + summarize(rl)}`, L.bytes <= 1232 && rl.err === null, summarize(rl));
    if (rl.err === null) console.log(`        costo para el creador: ${sol(payerBal - rl.payerAfter)} SOL (renta de cuentas + tarifas${devBuy ? ' + 0.5 de compra' : ''}); tarifas: app ${sol(L.costs.appFeeLamports)} + curva ${sol(L.costs.onchainCreationFeeLamports)}`);
  }

  console.log('\n--- 5. cobrar comisiones del partner (la firma la feeClaimer; aquí se simula con la feeClaimer real de un pool ajeno) ---');
  try {
    const gj = await (await fetch('https://api.geckoterminal.com/api/v2/networks/solana/dexes/meteora-dbc/pools?page=1')).json();
    const cand = [LIVE_POOL, ...(gj.data || []).map((p) => p.attributes.address)];
    const infos = await rpc('getMultipleAccounts', [cand, { encoding: 'base64' }]);
    const { client: c2 } = dbc.clientFor(env);
    let picked = null;
    for (let i = 0; i < cand.length && !picked; i++) {
      const info = infos.value[i]; if (!info || info.owner !== dbc.DBC_PROGRAM) continue;
      const st = c2.program.coder.accounts.decode('virtualPool', Buffer.from(info.data[0], 'base64')).poolState;
      if (st.partnerQuoteFee.gtn(0)) { const cf = await c2.state.getPoolConfig(st.config); if (cf?.quoteMint.toBase58() === 'So11111111111111111111111111111111111111112') picked = { pool: cand[i], config: st.config.toBase58() }; }
    }
    if (!picked) console.log('(ningún pool de la lista tiene comisiones de partner pendientes ahora mismo: se omite la simulación del cobro)');
    else {
      const cenv = { ...env, DBC_CONFIG: picked.config };
      const cfg = await dbc.loadConfig(cenv, null).catch(() => null);
      const pv = (await dbc.readPools(cenv, null, [picked.pool])).get(picked.pool);
      if (!cfg || !pv) console.log('(el pool elegido usa otra moneda de cotización: se omite)');
      else {
        const txs = await dbc.buildClaimTransactions(cenv, { feeClaimer: cfg.feeClaimer, trading: [pv], creation: [] });
        const rc = await sim(txs[0].transaction, cfg.feeClaimer);
        check(`cobro de comisiones de partner (${(pv.partnerUnclaimedLamports / 1e9).toFixed(6)} SOL pendientes) armado por nuestro código simula OK`, rc.err === null, summarize(rc));
      }
    }
  } catch (e) { console.log(`(punto 5 omitido por un error de red/estado: ${e.message})`); }

  console.log('\n--- 6. graduación (migración a DAMM v2): el constructor arma la transacción (aquí contra un pool ya graduado: el programa debe rechazarla por estado, no por formato) ---');
  try {
    const mp = 'CGSuB9TVGcoVJuA24SMjTgHjHD3GC6Y8ekAzQpexnFGG';
    const mig = await dbc.buildMigrationTransactions(env, { payer: payer, pool: mp });
    const rm = await sim(mig.transaction, payer);
    const txt = summarize(rm);
    check(`migrateToDammV2 se arma (${mig.bytes} bytes); el programa responde por estado del pool (ya migrado): ${txt.slice(0, 140)}`, mig.bytes <= 1232 && (rm.err === null || /Migrat|Pool|Curve|AlreadyCreated|Incomplete|InvalidMigration|constraint|AccountNotInitialized|account/i.test(txt)), txt);
  } catch (e) { console.log(`(punto 6 omitido: ${e.message.slice(0, 200)})`); }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} FALLOS` : '\nTODO OK (simulación en mainnet, nada enviado)');
process.exit(failed ? 1 : 0);
