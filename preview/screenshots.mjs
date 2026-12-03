// Capturas móviles (390x844) con Chrome headless. APIs simuladas con page.route (datos de EJEMPLO, no reales);
// Privy está simulado en el build de vista previa (VITE_MOCK=1). Uso: node preview/screenshots.mjs
import { chromium } from '/workspace/cleopad-tools/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';

const OUT = '/workspace/cleopad-review';
const APP_DIR = `${OUT}/mock-app`;
fs.mkdirSync(OUT, { recursive: true });
execSync('npx vite build', { stdio: 'ignore', env: { ...process.env, VITE_MOCK: '1', OUT_DIR: APP_DIR } });
const PORT = 4173;
const server = spawn('npx', ['vite', 'preview', '--outDir', APP_DIR, '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { stdio: 'ignore', detached: true });
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p';
const ME = 'did:privy:cleopad-fundador';
const mk = (i, symbol, name, price, ch, vol, liq, cap) => ({ address: `Tok${String(i).padStart(2, '0')}${'x'.repeat(38)}`.slice(0, 43), pairAddress: `Pair${i}${'y'.repeat(38)}`.slice(0, 43), name, symbol, priceUsd: price, change24h: ch, volume24h: vol, liquidityUsd: liq, marketCap: cap, imageUrl: null });
const tokens = [
  mk(1, 'NOVA', 'Nova Protocol', 0.00421, 18.4, 1_820_000, 640_000, 4_200_000),
  mk(2, 'MISO', 'Miso Labs', 0.0312, -6.2, 920_000, 310_000, 1_900_000),
  mk(3, 'ORBIT', 'Orbit Finance', 1.284, 4.9, 2_450_000, 1_200_000, 25_000_000),
  mk(4, 'PIXEL', 'Pixel Cat', 0.000084, 52.1, 410_000, 98_000, 840_000),
  mk(5, 'LUNAR', 'Lunar Swap', 0.2217, -2.3, 760_000, 450_000, 7_300_000),
];
const verifiedMints = [tokens[0].address, tokens[2].address];
const now = Date.now();
const iso = (minAgo) => new Date(now - minAgo * 60_000).toISOString();
const calls = [
  { id: 3, authorId: 'did:privy:otro', authorHandle: '@mia_trader', wallet: null, text: 'Volumen subiendo en $ORBIT con liquidez sólida. Mi tesis: ruptura de la zona de 1.3.', tag: '$ORBIT', tokenAddress: tokens[2].address, createdAt: iso(25), likeCount: 12, isLiked: false, boosted: true },
  { id: 4, authorId: ME, authorHandle: '@cleopad', wallet: null, text: 'Bienvenidos a CLEOPAD. Las calls verificadas llevan insignia azul; los tokens revisados por el equipo, también.', tag: '$NOVA', tokenAddress: tokens[0].address, createdAt: iso(90), likeCount: 31, isLiked: true, boosted: false },
  { id: 2, authorId: 'did:privy:verificada', authorHandle: '@sol_analista', wallet: null, text: 'Cuidado con $PIXEL: +52% en 24h con poca liquidez. Gestiona el riesgo.', tag: '$PIXEL', tokenAddress: tokens[3].address, createdAt: iso(240), likeCount: 7, isLiked: false, boosted: false },
  { id: 1, authorId: 'did:privy:nuevo', authorHandle: '@nuevo_usuario', wallet: null, text: 'Primera call: $MISO parece interesante.', tag: '$MISO', tokenAddress: tokens[1].address, createdAt: iso(600), likeCount: 1, isLiked: false, boosted: false },
];
const drafts = [
  { id: 1, name: 'Miso Protocol', symbol: 'MISO', description: 'Protocolo de ejemplo para la demo.', logo: null, createdAt: iso(300), submittedAt: null },
  { id: 2, name: 'Aurora Cash', symbol: 'AURA', description: 'Borrador ya enviado a revisión.', logo: null, createdAt: iso(900), submittedAt: iso(800) },
];
const feesOn = { configured: true, treasury: TREASURY, fees: { verification: { lamports: 1e8, sol: 0.1 }, launch: { lamports: 5e7, sol: 0.05 }, boost: { lamports: 2e7, sol: 0.02 } } };
const feesOff = { configured: false, treasury: null, fees: feesOn.fees };
const overview = {
  verifiedTokens: verifiedMints.map((m, i) => ({ mint: m, note: null, createdAt: iso(1000 + i) })),
  verifiedUsers: [{ userId: 'did:privy:verificada', username: 'sol_analista', wallet: null }],
  pending: [
    { id: 11, userId: 'did:privy:5kq9x8w2', kind: 'token', mint: tokens[3].address, wallet: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', note: 'Somos el equipo de Pixel Cat. Web y X oficial en el perfil de DexScreener.', status: 'pending', resolutionNote: null, createdAt: iso(35), resolvedAt: null },
    { id: 12, userId: 'did:privy:m3a7p1c4', kind: 'account', mint: null, wallet: 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH', note: 'Creadora de contenido, 12k seguidores.', status: 'pending', resolutionNote: null, createdAt: iso(160), resolvedAt: null },
  ],
  resolved: [],
  payments: [
    { id: 3, signature: '5'.repeat(88), userId: 'did:privy:m3a7p1c4', wallet: 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH', kind: 'verification', ref: 'account', lamports: 1e8, sol: 0.1, applied: true, createdAt: iso(160) },
    { id: 2, signature: '4'.repeat(88), userId: 'did:privy:5kq9x8w2', wallet: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', kind: 'verification', ref: `token:${tokens[3].address}`, lamports: 1e8, sol: 0.1, applied: true, createdAt: iso(35) },
    { id: 1, signature: '3'.repeat(88), userId: 'did:privy:otro', wallet: 'GrDMoeqMLFjeXQ24H56S1RLgT4R76jsuWCd6SvXyGPQ5', kind: 'boost', ref: '3', lamports: 2e7, sol: 0.02, applied: true, createdAt: iso(300) },
  ],
  totals: { count: 3, lamports: 2.2e8, sol: 0.22, byKind: { verification: { count: 2, lamports: 2e8 }, boost: { count: 1, lamports: 2e7 } } },
};

async function setup(browser, { admin, fees = feesOn, verifiedSelf = false }) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES' });
  await context.addInitScript(() => localStorage.clear());
  const page = await context.newPage(); page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 200)));
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/**', (route) => {
    const u = new URL(route.request().url()); const p = u.pathname.replace('/api', ''); const m = route.request().method();
    if (p === '/market/explore' || p === '/market/live') return json(route, p.endsWith('live') ? tokens.slice().reverse() : tokens);
    if (p === '/me/role') return json(route, { role: admin ? 'admin' : 'user', isAdmin: admin, userId: ME, verified: verifiedSelf });
    if (p === '/fees') return json(route, fees);
    if (p === '/fees/intent') return json(route, { kind: 'verification', ref: 'x', treasury: TREASURY, lamports: 1e8, sol: 0.1, memo: 'cleopad:verification:token:abc', blockhash: 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N', lastValidBlockHeight: 1 });
    if (p === '/verified/tokens') return json(route, { mints: verifiedMints });
    if (p === '/verified/users') return json(route, { ids: ['did:privy:verificada'], admins: [ME] });
    if (p === '/verification-requests' && m === 'POST') return json(route, { id: 99, status: 'pending' }, 201);
    if (p === '/verification-requests') return json(route, []);
    if (p === '/admin/overview') return json(route, overview);
    if (p === '/calls') return json(route, calls);
    if (p === '/saved-tokens') return json(route, []);
    if (p === '/launch-drafts') return json(route, drafts);
    if (p === '/profile') return json(route, { wallet_address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', avatar_url: null, username: 'Cleopad', bio: 'Fundador de CLEOPAD' });
    if (p.startsWith('/solana/balance/')) return json(route, { address: 'x', lamports: 2_410_000_000, sol: 2.41 });
    return json(route, { error: 'no simulado' }, 404);
  });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForSelector('[data-testid^="card-token-"]');
  return { context, page };
}
const shot = (page, name, opts = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
const go = async (page, tab) => { await page.click(`[data-testid="nav-${tab}"]`); await page.waitForTimeout(500); };

const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  // ===== Admin =====
  let { context, page } = await setup(browser, { admin: true });
  await page.waitForSelector('[data-testid="badge-verified"]');
  await page.evaluate(() => document.querySelector('[data-testid^="card-token-"]').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -90)); await page.waitForTimeout(300);
  await shot(page, '01-explorar-verificados');
  await go(page, 'perfil'); await page.waitForSelector('[data-testid="panel-admin"]');
  await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(300);
  await shot(page, '02-perfil-admin-fundador');
  await page.locator('[data-testid="panel-admin"]').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -80)); await page.waitForTimeout(300);
  await shot(page, '03-panel-admin-solicitudes');
  await page.click('[data-testid="admin-tab-verificados"]'); await page.waitForTimeout(300);
  await page.locator('[data-testid="panel-admin"]').scrollIntoViewIfNeeded(); await shot(page, '04-panel-admin-verificar');
  await page.click('[data-testid="admin-tab-pagos"]'); await page.waitForTimeout(300);
  await page.locator('[data-testid="panel-admin"]').scrollIntoViewIfNeeded(); await shot(page, '05-panel-admin-pagos-total');
  await shot(page, '06-perfil-admin-completo', { fullPage: true });
  await go(page, 'calls'); await page.waitForSelector('[data-testid^="card-call-"]');
  await page.evaluate(() => window.scrollTo(0, 560)); await page.waitForTimeout(300); await shot(page, '07-calls-verificados-fundador-destacada');
  await context.close();

  // ===== Usuario normal: detalle de token, pago, no configurado =====
  ({ context, page } = await setup(browser, { admin: false }));
  await page.click(`[data-testid^="button-detail-${tokens[3].address}"]`); await page.waitForSelector('[data-testid="sheet-token"]'); await page.waitForTimeout(300);
  await shot(page, '08-token-detalle-solicitar-verificacion');
  await page.click('[data-testid="button-request-token-verification"]'); await page.waitForSelector('[data-testid="dialog-pay"]'); await page.waitForTimeout(300);
  await shot(page, '09-dialogo-de-pago-fee');
  await page.click('[data-testid="button-pay-confirm"]'); await page.waitForSelector('[data-testid="pay-done"]', { timeout: 15000 }).catch(async (e) => { console.log('HTML:', (await page.locator('[data-testid="dialog-pay"]').innerHTML()).slice(-900)); console.log('DIALOG:', (await page.locator('[data-testid="dialog-pay"]').innerText()).slice(-600)); throw e; }); await page.waitForTimeout(300);
  await shot(page, '10-pago-confirmado');
  await page.click('[data-testid="button-pay-finish"]');
  await page.click(`[data-testid^="button-detail-${tokens[0].address}"]`); await page.waitForSelector('[data-testid="sheet-token"]'); await page.waitForTimeout(300);
  await shot(page, '11-token-detalle-verificado');
  await page.keyboard.press('Escape'); await page.click('button[aria-label="Cerrar"]');
  await go(page, 'perfil'); await page.waitForSelector('[data-testid="card-fees"]');
  await page.locator('[data-testid="card-verification"]').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -60)); await page.waitForTimeout(300);
  await shot(page, '12-perfil-usuario-verificacion-y-comisiones');
  await go(page, 'lanzar'); await page.waitForSelector('[data-testid^="button-submit-draft-"]');
  await page.locator('[data-testid="button-submit-draft-1"]').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 250)); await page.waitForTimeout(300);
  await shot(page, '13-lanzar-enviar-a-revision-fee');
  await context.close();

  ({ context, page } = await setup(browser, { admin: false, fees: feesOff }));
  await go(page, 'perfil'); await page.waitForSelector('[data-testid="card-fees"]');
  await page.locator('[data-testid="card-verification"]').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -60)); await page.waitForTimeout(300);
  await shot(page, '14-comisiones-no-configurado');
  await context.close();
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch {}
}
console.log(fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort().join('\n'));
