// Arranca wrangler (Pages Functions) con variables de prueba que apuntan al mock de test/e2e.mjs y lo ejecuta.
// Uso: npm run test:e2e   (requiere `npm run build` previo: sirve dist/ + functions/)
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';

// La Cache API persiste entre ejecuciones: se empieza siempre desde cero.
for (const port of [8821, 8822]) rmSync(`.wrangler/e2e-${port}`, { recursive: true, force: true });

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
  JUPITER_API_URL: 'http://127.0.0.1:9999/jup',
  DEXSCREENER_API_URL: 'http://127.0.0.1:9999/dex',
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
const servers = [
  start(8821, { TREASURY_WALLET: 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p' }),
  start(8822, { TREASURY_WALLET: '' }),
];
let code = 1;
try {
  await Promise.all([waitFor(8821), waitFor(8822)]);
  code = await new Promise((resolve) => {
    const t = spawn('node', ['test/e2e.mjs'], { stdio: 'inherit', env: { ...process.env, BASE: 'http://127.0.0.1:8821', BASE_NOFEES: 'http://127.0.0.1:8822' } });
    t.on('exit', (c) => resolve(c ?? 1));
  });
} catch (error) { console.error(error.message); }
for (const s of servers) { try { process.kill(-s.pid, 'SIGTERM'); } catch { s.kill('SIGTERM'); } }
process.exit(code);
