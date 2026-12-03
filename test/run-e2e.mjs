// Arranca wrangler (Pages Functions) con variables de prueba que apuntan al mock de test/e2e.mjs y lo ejecuta.
// Uso: npm run test:e2e   (requiere `npm run build` previo: sirve dist/ + functions/)
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';

// Wallet de pagos DE PRUEBA (efímera; la real vive solo en .dev.vars / secretos del Worker de cron).
const A58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const kp = generateKeyPairSync('ed25519');
const seed = kp.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
const pub = Buffer.from(kp.publicKey.export({ format: 'jwk' }).x, 'base64url');
let n = BigInt(`0x${pub.toString('hex')}`); let HOT_ADDRESS = '';
while (n > 0n) { HOT_ADDRESS = A58[Number(n % 58n)] + HOT_ADDRESS; n /= 58n; }
for (const b of pub) { if (b === 0) HOT_ADDRESS = `1${HOT_ADDRESS}`; else break; }
const HOT_SECRET = Buffer.concat([seed, pub]).toString('base64');

// Clave VAPID de prueba (efímera).
const vj = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
const VAPID_PUB = Buffer.concat([Buffer.from([4]), Buffer.from(vj.x, 'base64url'), Buffer.from(vj.y, 'base64url')]).toString('base64url');

// La Cache API persiste entre ejecuciones: se empieza siempre desde cero.
for (const port of [8821, 8822, 8823]) rmSync(`.wrangler/e2e-${port}`, { recursive: true, force: true });

import { CFG_TREASURY, CFG_HOT } from './dbc-fixture.mjs';
const ADMIN_WALLET = 'AdminWaxxetXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'; // = ADMIN_WALLET de e2e.mjs
const common = {
  SUPABASE_URL: 'http://127.0.0.1:9999',
  SUPABASE_SERVICE_ROLE_KEY: 'testkey',
  PRIVY_JWKS_URL: 'http://127.0.0.1:9999/jwks',
  PRIVY_API_URL: 'http://127.0.0.1:9999',
  PRIVY_APP_SECRET: 'testsecret',
  SOLANA_RPC_URL: 'http://127.0.0.1:9999/rpc',
  SOLANA_RPC_STRICT: '1',
  ADMIN_PRIVY_IDS: 'did:privy:admin',
  ADMIN_WALLETS: ADMIN_WALLET,
  ADMIN_EMAILS: 'sofiamari420@gmail.com',
  PRIVY_APP_ID: 'cmx6xq67b00bv0ijs1oct4w30',
  JUPITER_API_URL: 'http://127.0.0.1:9999/jup',
  DEXSCREENER_API_URL: 'http://127.0.0.1:9999/dex',
  GECKOTERMINAL_API_URL: 'http://127.0.0.1:9999/gecko',
  COINGECKO_API_URL: 'http://127.0.0.1:9999/coingecko',
  TOKENLIST_BASE_URL: 'http://127.0.0.1:9999/tokenlist',
  VAPID_PUBLIC_KEY: VAPID_PUB,
  FEE_SPLIT_MODE: 'referred',
  DBC_CONFIG: CFG_TREASURY,
  FEE_DBC_LAUNCH_SOL: '0.05',
  DBC_AUTO_MIGRATE: '1',
  HOT_TARGET_SOL: '0', // Pages: sin auto-relleno de la wallet de pagos en las pruebas antiguas (el relleno se prueba aparte con planSplit y con el cron)
};
const start = (port, extra) => {
  const args = ['wrangler', 'pages', 'dev', 'dist', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', `.wrangler/e2e-${port}`, '--inspector-port', String(port + 100)];
  for (const [k, v] of Object.entries({ ...common, ...extra })) args.push('--binding', `${k}=${v}`);
  const child = spawn('npx', args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  if (process.env.DEBUG_WRANGLER) { child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr); } else { child.stdout.on('data', () => {}); child.stderr.on('data', () => {}); }
  return child;
};
const waitFor = async (port) => {
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(`http://127.0.0.1:${port}/api/healthz`)).ok) return; } catch { /* aún no */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`wrangler no arrancó en :${port}`);
};
const startCron = (port, bootstrap = false) => {
  // 8823: config conocida (DBC_CONFIG), colchón de 5 SOL = el saldo simulado (sin barridos en las pruebas antiguas).
  // 8824: SIN config conocida → el cron la crea solo (auto-arranque), colchón de 0.1 SOL.
  const vars = { ...common, TREASURY_WALLET: 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', PAYOUT_WALLET_ADDRESS: HOT_ADDRESS, PAYOUT_WALLET_SECRET: HOT_SECRET, DBC_CONFIG: CFG_HOT, DBC_AUTO_CLAIM_MIN_SOL: '0.01', PAYOUT_CONFIRM_WAIT_MS: '1200', HOT_TARGET_SOL: bootstrap ? '0.1' : '5', DBC_BOOTSTRAP_MIN_SOL: '0.015' };
  if (bootstrap) delete vars.DBC_CONFIG;
  const args = ['wrangler', 'dev', '--config', 'workers/cron/wrangler.toml', '--port', String(port), '--ip', '127.0.0.1', '--test-scheduled', '--persist-to', `.wrangler/e2e-${port}`, '--inspector-port', String(port + 100)];
  for (const [k, v] of Object.entries(vars)) args.push('--var', `${k}:${v}`);
  const child = spawn('npx', args, { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  if (process.env.DEBUG_WRANGLER) { child.stdout.pipe(process.stdout); child.stderr.pipe(process.stderr); } else { child.stdout.on('data', () => {}); child.stderr.on('data', () => {}); }
  return child;
};
const waitForCron = async (port) => {
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/`); if (r.status === 404) return; } catch { /* aún no */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`el worker de cron no arrancó en :${port}`);
};
const servers = [
  start(8821, { TREASURY_WALLET: 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', PAYOUT_WALLET_ADDRESS: HOT_ADDRESS }),
  start(8822, { TREASURY_WALLET: '' }),
  startCron(8823),
  startCron(8824, true),
];
let code = 1;
try {
  await Promise.all([waitFor(8821), waitFor(8822), waitForCron(8823), waitForCron(8824)]);
  code = await new Promise((resolve) => {
    const t = spawn('node', ['test/e2e.mjs'], { stdio: 'inherit', env: { ...process.env, BASE: 'http://127.0.0.1:8821', BASE_NOFEES: 'http://127.0.0.1:8822', BASE_CRON: 'http://127.0.0.1:8823', BASE_CRON2: 'http://127.0.0.1:8824', HOT_ADDRESS } });
    t.on('exit', (c) => resolve(c ?? 1));
  });
} catch (error) { console.error(error.message); }
for (const s of servers) { try { process.kill(-s.pid, 'SIGTERM'); } catch { s.kill('SIGTERM'); } }
process.exit(code);
