// Simulación contra MAINNET (sin firmar, sin enviar nada, sin gastar nada): comprueba la regla de renta del reparto.
// Uso: node test/live-split.mjs   (usa SOLANA_RPC_URL o el RPC público)
// - simulateTransaction con sigVerify:false y replaceRecentBlockhash:true; la tesorería real figura como pagadora de las
//   transferencias hacia la hot wallet (vacía), y una cuenta con fondos cualquiera hace de "usuario" en las pruebas de reparto.
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getAddressEncoder } from '@solana/kit';

const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', HOT = '2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7';
const SYS = '11111111111111111111111111111111';
const enc = getAddressEncoder();
const rpc = async (method, params, tries = 4) => { try { return await rpc1(method, params); } catch (e) { if (tries > 1 && /too many|429|rate/i.test(e.message)) { await new Promise((r) => setTimeout(r, 6000)); return rpc(method, params, tries - 1); } throw e; } };
const rpc1 = async (method, params) => { const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(20_000) }); const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result; };
const cu = (n) => (n < 128 ? [n] : [(n & 0x7f) | 0x80, n >> 7]);
function legacyTx(payer, transfers) { // transfers: [from? = payer, to, lamports]
  const keys = [payer]; const idx = (k) => { let i = keys.indexOf(k); if (i < 0) { keys.push(k); i = keys.length - 1; } return i; };
  const ixs = transfers.map(([to, lamports]) => { const a = idx(payer), b = idx(to); const data = Buffer.alloc(12); data.writeUInt32LE(2, 0); data.writeBigUInt64LE(BigInt(lamports), 4); return [0, [a, b], data]; });
  const sysIdx = idx(SYS);
  const fixed = ixs.map(([, accts, data]) => Buffer.from([sysIdx, ...cu(accts.length), ...accts, ...cu(data.length), ...data]));
  const msg = Buffer.concat([Buffer.from([1, 0, 1]), Buffer.from(cu(keys.length)), ...keys.map((k) => Buffer.from(enc.encode(k))), Buffer.alloc(32, 1), Buffer.from(cu(fixed.length)), ...fixed]);
  return Buffer.concat([Buffer.from([1]), Buffer.alloc(64), msg]).toString('base64');
}
const sim = async (payer, transfers) => { const r = await rpc('simulateTransaction', [legacyTx(payer, transfers), { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed' }]); return { err: r.value.err, logs: r.value.logs }; };
const errText = (e) => JSON.stringify(e);

let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const dir = mkdtempSync(join(tmpdir(), 'cleopad-live-'));
try {
  let minRent, hotBal, treBal;
  try { [minRent, hotBal, treBal] = [await rpc('getMinimumBalanceForRentExemption', [0]), (await rpc('getBalance', [HOT])).value, (await rpc('getBalance', [TREASURY])).value]; }
  catch (e) { console.log(`SIN RED / RPC no disponible (${e.message}): no se pudo simular contra mainnet.`); process.exit(2); }
  console.log(`RPC ${new URL(RPC).host} · renta mínima de cuenta sin datos (mainnet ahora): ${minRent} lamports · hot wallet: ${hotBal} · tesorería: ${treBal}`);
  await build({ entryPoints: ['functions/_lib/split.ts'], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, 'split.mjs'), logLevel: 'silent' });
  const { planSplit, RENT_EXEMPT_MIN } = await import(pathToFileURL(join(dir, 'split.mjs')).href);
  check(`la constante RENT_EXEMPT_MIN (${RENT_EXEMPT_MIN}) cubre el mínimo real de mainnet (${minRent})`, RENT_EXEMPT_MIN >= minRent);

  console.log('\n--- hot wallet vacía: umbral de renta ---');
  if (hotBal === 0) {
    const low = await sim(TREASURY, [[HOT, minRent - 1]]);
    check(`transferir ${minRent - 1} (< mínimo) a la hot wallet vacía FALLA (renta)`, low.err !== null && /Rent|InsufficientFunds/i.test(errText(low.err) + (low.logs ?? []).join('')), errText(low));
    const naive = await sim(TREASURY, [[HOT, 250_000]]);
    check('un 25 % ingenuo de una comisión de 1 000 000 (250 000) FALLARÍA: por eso existe la regla', naive.err !== null, errText(naive));
    const exact = await sim(TREASURY, [[HOT, minRent]]);
    check(`transferir ${minRent} (el mínimo) funciona`, exact.err === null, errText(exact));
    const rule = await sim(TREASURY, [[HOT, RENT_EXEMPT_MIN]]);
    check(`transferir RENT_EXEMPT_MIN (${RENT_EXEMPT_MIN}) funciona`, rule.err === null, errText(rule));
  } else console.log(`(la hot wallet ya tiene ${hotBal} lamports: se omite la prueba de arranque en vacío)`);

  console.log('\n--- el plan de reparto, simulado como transacción real (pagador = cuenta con fondos) ---');
  // Cuentas de sistema públicas y muy conocidas con saldo (solo se lee su saldo; no se firma nada con ellas).
  const CANDIDATES = ['9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', 'H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS', '5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9', 'GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE', 'ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ', '2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S'];
  let payer = null;
  for (const a of CANDIDATES) { const info = await rpc('getAccountInfo', [a, { encoding: 'base64', dataSlice: { offset: 0, length: 0 } }]); if (info.value?.owner === SYS && !info.value.executable && info.value.lamports > 5e9) { payer = a; break; } }
  if (!payer) { console.log('No se encontró una cuenta de sistema con fondos para hacer de pagador: se omiten las simulaciones de reparto.'); }
  else for (const fee of [100_000_000, 5_000_000, 1_000_000, 891_000, 500_000]) {
    const plan = planSplit({ fee, shareBps: 2500, split: true, treasury: TREASURY, payout: HOT, treasuryBalance: treBal, payoutBalance: hotBal });
    const r = await sim(payer, plan.transfers.map((t) => [t.to, t.lamports]));
    check(`comisión ${fee}: ${plan.transfers.map((t) => `${t.role}=${t.lamports}`).join(' + ')} (${plan.reason}) simula OK`, r.err === null && plan.transfers.reduce((a, t) => a + t.lamports, 0) === fee, errText(r));
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} FALLOS` : '\nTODO OK (simulación en mainnet, nada enviado)');
process.exit(failed ? 1 : 0);
