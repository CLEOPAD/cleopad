// Comprueba que la transacción de comisión que arma el frontend contiene la transferencia y el memo esperados.
import { build } from 'esbuild';
import { getTransactionDecoder, getCompiledTransactionMessageDecoder } from '@solana/kit';

const out = new URL('../.wrangler/tx-build.mjs', import.meta.url).pathname;
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('.wrangler', { recursive: true });
writeFileSync('.wrangler/privy-stub.mjs', 'export const useSignAndSendTransaction=()=>({});export const useWallets=()=>({wallets:[]});');
await build({ entryPoints: ['src/lib/pay.ts'], bundle: true, format: 'esm', platform: 'node', outfile: out, alias: { '@': './src', '@privy-io/react-auth/solana': './.wrangler/privy-stub.mjs' }, logLevel: 'error' });
const { buildFeeTransaction } = await import(out);
const payer = 'So11111111111111111111111111111111111111112', treasury = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p';
const memo = 'cleopad:verification:account:abcdef012345abcdef012345';
const bytes = buildFeeTransaction(payer, { kind: 'verification', ref: 'account', treasury, lamports: 100_000_000, sol: 0.1, memo, blockhash: 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N', lastValidBlockHeight: 1 });
const tx = getTransactionDecoder().decode(bytes);
const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
const keys = msg.staticAccounts;
let failed = 0;
const check = (n, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}`); if (!ok) failed++; };
check('fee payer = wallet del usuario', keys[0] === payer);
check('la tesorería está en las cuentas', keys.includes(treasury));
const ixs = msg.instructions;
const transfer = ixs.find((i) => keys[i.programAddressIndex] === '11111111111111111111111111111111');
const memoIx = ixs.find((i) => keys[i.programAddressIndex] === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
check('instrucción de transferencia del sistema (tipo 2, 100000000 lamports)', Boolean(transfer) && transfer.data[0] === 2 && Number(new DataView(transfer.data.buffer, transfer.data.byteOffset + 4, 8).getBigUint64(0, true)) === 100_000_000);
check('instrucción de memo con el texto exacto', Boolean(memoIx) && new TextDecoder().decode(memoIx.data) === memo);
process.exit(failed ? 1 : 0);
