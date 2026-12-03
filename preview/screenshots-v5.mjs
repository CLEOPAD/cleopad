// v5 (lanzamientos reales con Meteora DBC). Capturas móviles (390x844) con Chrome headless. APIs simuladas con page.route (datos de EJEMPLO, no reales);
// Privy está simulado en el build de vista previa (VITE_MOCK=1). Uso: node preview/screenshots-v5.mjs
import { chromium } from '/workspace/cleopad-tools/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';

const OUT = '/workspace/cleopad-review/v5';
const APP_DIR = '/workspace/cleopad-review/mock-app-v5';
fs.mkdirSync(OUT, { recursive: true });
execSync('npx vite build', { stdio: 'ignore', env: { ...process.env, VITE_MOCK: '1', OUT_DIR: APP_DIR } });
const PORT = 4177;
const server = spawn('npx', ['vite', 'preview', '--outDir', APP_DIR, '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { stdio: 'ignore', detached: true });
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', HOT = '2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7';
const ME = 'did:privy:cleopad-fundador', MYW = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
const now = Date.now(); const iso = (m) => new Date(now - m * 60_000).toISOString();
const SOL_USD = 180, THRESH = 85;
const art = (emoji, a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="128" height="128" fill="url(#g)"/><text x="64" y="86" font-size="70" text-anchor="middle">${emoji}</text></svg>`)}`;
const L = (i, symbol, name, emoji, ca, cb, reserve, { migrated = false, complete = false, desc = '', age = 30, tw = null } = {}) => {
  const progress = migrated ? 1 : Math.min(1, reserve / THRESH);
  const mcSol = 28 + progress * 90;
  return {
    address: `Lanz${'abcdefghij'[i]}${'x'.repeat(38)}`.slice(0, 43), pairAddress: migrated ? '' : `PooL${'abcdefghij'[i]}${'y'.repeat(38)}`.slice(0, 43), name, symbol, priceUsd: mcSol * SOL_USD / 1e9, change24h: 0, volume24h: 0,
    liquidityUsd: reserve * SOL_USD, marketCap: mcSol * SOL_USD, imageUrl: art(emoji, ca, cb), pairCreatedAt: now - age * 60_000,
    launchpad: { pool: `PooL${'abcdefghij'[i]}${'y'.repeat(38)}`.slice(0, 43), progress, migrated, curveComplete: complete || migrated, creator: i % 2 ? MYW : 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH', quoteReserveSol: migrated ? THRESH : reserve, thresholdSol: THRESH, priceSol: mcSol / 1e9, marketCapSol: mcSol, description: desc, twitter: tw, telegram: null, website: null, createdAt: iso(age) },
  };
};
const items = [
  L(1, 'GATO', 'Gato Loco', '🐱', '#f59e0b', '#ef4444', 61.2, { desc: 'El gato más loco de Solana. Maullidos on-chain y memes en español.', age: 260, tw: 'https://x.com/gatoloco' }),
  L(2, 'AREPA', 'Arepa Coin', '🫓', '#facc15', '#16a34a', 78.9, { desc: 'La moneda de la arepa. Rellena de liquidez.', age: 140 }),
  L(3, 'CHAMO', 'El Chamo', '😎', '#38bdf8', '#6366f1', 18.4, { age: 55 }),
  L(4, 'PERRO', 'Perro Pepe', '🐶', '#a3e635', '#0ea5e9', 6.1, { age: 12 }),
  L(5, 'LUNA', 'Luna Llena', '🌕', '#a78bfa', '#312e81', THRESH, { complete: true, age: 400 }),
  L(6, 'SOLITO', 'Solito', '☀️', '#fde047', '#f97316', THRESH, { migrated: true, age: 2000, desc: 'Se graduó con 85 SOL. Liquidez bloqueada.' }),
  L(7, 'POLLO', 'Pollo Frito', '🍗', '#fb923c', '#b91c1c', THRESH, { migrated: true, age: 3200 }),
];
const active = items.filter((i) => !i.launchpad.migrated);
const feed = { enabled: true, solUsd: SOL_USD, total: items.length, king: [...active].sort((a, b) => b.launchpad.marketCapSol - a.launchpad.marketCapSol)[0],
  new: [...items].filter((i) => !i.launchpad.migrated).sort((a, b) => b.pairCreatedAt - a.pairCreatedAt), graduating: active.filter((i) => i.launchpad.progress >= 0.25 || i.launchpad.curveComplete).sort((a, b) => b.launchpad.progress - a.launchpad.progress), graduated: items.filter((i) => i.launchpad.migrated) };
const cfgOn = { enabled: true, config: 'GmaDrppBC7P5ARKV8g3djiwP89vz1jLK23V2GBjuAEGB', configOnChain: true, feeClaimer: TREASURY, claimMode: 'treasury', launchFee: { totalSol: 0.05, appSol: 0.04, curveSol: 0.01 }, swapFeeBps: 50, referralShareBps: 2500, maxDevBuySol: 5,
  curve: { supply: 1_000_000_000, migrationSol: THRESH, startFeeBps: 500, endFeeBps: 150, creatorFeePct: 30, decimals: 6, pctOnMigration: 20.7, lockedLiquidityPct: 100 }, site: 'https://cleopad.pages.dev' };
const cfgOff = { ...cfgOn, enabled: false, config: null, configOnChain: false, feeClaimer: null, claimMode: null };
const tokens = items.slice(0, 5);
const mine = items.filter((i) => i.launchpad.creator === MYW).map((i, k) => ({ ...i, wallet: MYW, creatorUnclaimedSol: [0.184, 0.062, 0.011][k] ?? 0 }));

async function setup(browser, { mode = 'user', configured = true, launched = false } = {}) {
  const admin = mode === 'admin';
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES' });
  await context.addInitScript(({ me }) => { localStorage.clear(); localStorage.setItem('cleopad:prefs:v1', JSON.stringify({ sound: true, haptics: true, seenWelcome: true, notifPromptAt: Date.now(), installDismissedAt: Date.now(), onboarded: { [me]: true } })); }, { me: ME });
  const page = await context.newPage(); page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 200)));
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  let didLaunch = false;
  await page.route('**/api/**', async (route) => {
    const u = new URL(route.request().url()); const p = u.pathname.replace('/api', ''); const m = route.request().method();
    if (p === '/market/explore' || p === '/market/live') return json(route, [...tokens.slice(0, 3).map((t) => ({ ...t, launchpad: undefined, change24h: 14.2, volume24h: 220000, liquidityUsd: 95000 })), { address: 'TkNexxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', pairAddress: 'PaiRxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx', name: 'Nova Protocol', symbol: 'NOVA', priceUsd: 0.00421, change24h: 18.4, volume24h: 1_820_000, liquidityUsd: 640_000, marketCap: 4_200_000, imageUrl: null }]);
    if (p === '/me/role') return json(route, { role: admin ? 'admin' : 'user', isAdmin: admin, isModerator: false, permissions: admin ? ['verify', 'review', 'finance', 'roles'] : [], userId: ME, verified: false });
    if (p === '/dbc/config') return json(route, configured ? cfgOn : cfgOff);
    if (p === '/dbc/feed') return json(route, configured ? feed : { ...feed, enabled: false, total: 0, king: null, new: [], graduating: [], graduated: [] });
    if (p === '/dbc/mints') return json(route, configured ? items.map((i) => i.address) : []);
    if (p.startsWith('/dbc/token/')) { const it = items.find((i) => i.address === p.split('/')[3]); return it ? json(route, it) : json(route, { error: 'no' }, 404); }
    if (p === '/dbc/mine') return json(route, { items: mine, creatorUnclaimedSol: mine.reduce((a, i) => a + i.creatorUnclaimedSol, 0) });
    if (p === '/dbc/prepare') { didLaunch = true; return json(route, { transaction: 'AA==', mint: items[3].address, pool: items[3].launchpad.pool, metadataUri: 'https://x/m.json', imageUrl: items[3].imageUrl, lastValidBlockHeight: 1, costs: { appFeeLamports: 4e7, onchainCreationFeeLamports: 1e7, devBuyLamports: 0, devBuyFeeLamports: 0 } }); }
    if (p === '/dbc/confirm') return json(route, { ...items[3], paidLamports: 4e7 }, 201);
    if (p === '/admin/dbc') return json(route, { ...(configured ? cfgOn : cfgOff), treasury: TREASURY, payoutWallet: HOT, launches: items.length, graduated: 2, claimableTradingSol: 0.84, claimableCreationSol: 0.045, creationUnclaimed: 5, autoClaim: false, autoMigrate: true });
    if (p === '/admin/overview') return json(route, { verifiedTokens: [], verifiedUsers: [], pending: [], resolved: [], payments: [], totals: { count: 0, lamports: 0, sol: 0, byKind: {} }, staff: [], swapFees: { count: 0, lamports: 0, sol: 0 }, referralOwed: [], role: 'admin', permissions: ['verify', 'review', 'finance', 'roles'], payouts: { wallet: { address: HOT, balanceSol: 1.84 }, config: { minSol: 0.003, maxPerRunSol: 0.25, maxPerDaySol: 1, reserveSol: 0.002, shareBps: 2500 }, paidSol: 0, cron: [], history: [] } });
    if (/^\/tokens\/[^/]+\/safety$/.test(p)) return json(route, { error: 'sin datos' }, 404);
    if (p.startsWith('/tokens/')) { const it = items.find((i) => i.address === p.split('/')[2]); return it ? json(route, { ...it, decimals: 6, holders: 312 }) : json(route, { error: 'no' }, 404); }
    if (p === '/swap/config') return json(route, { feeBps: 50, feeMode: 'transfer', referralShareBps: 2500, quickBuySol: [0.1, 0.5, 1], defaultSlippageBps: 100 });
    if (p === '/swap/quote') { const b = JSON.parse(route.request().postData()); const solIn = Number(b.amount) / 1e9; return json(route, { side: b.side, mint: b.mint, inAmount: b.amount, outAmount: String(Math.floor(solIn * 8_200_000 * 1e6)), minOut: String(Math.floor(solIn * 8_200_000 * 1e6 * 0.99)), priceImpactPct: 1.4, slippageBps: b.slippageBps, feeLamports: String(Math.floor(Number(b.amount) * 0.005)), feeBps: 50, feeMode: 'transfer', route: ['Curva CLEOPAD'], onCurve: true, curveComplete: false }); }
    if (p === '/notifications') return json(route, { unread: 2, items: [
      { id: 9, kind: 'launch', title: '🎓 $SOLITO se graduó', body: 'Ya tiene su pool en DAMM v2 con la liquidez bloqueada para siempre.', mint: items[5].address, read: false, createdAt: iso(12) },
      { id: 8, kind: 'launch', title: '🔥 $LUNA llenó la curva', body: 'Tu moneda alcanzó la meta y se está graduando a DAMM v2.', mint: items[4].address, read: false, createdAt: iso(95) },
    ] });
    if (p.startsWith('/portfolio/')) return json(route, { wallet: MYW, sol: { amount: 2.41, valueUsd: 434 }, holdings: [], totalUsd: 434, totalSol: 2.41, pnl: null });
    if (p === '/profile') return json(route, { wallet_address: MYW, avatar_url: '/avatars/07.svg', username: 'Cleopad', bio: 'Fundador de CLEOPAD' });
    if (p.startsWith('/solana/balance/')) return json(route, { address: 'x', lamports: 2_410_000_000, sol: 2.41 });
    if (p === '/verified/tokens') return json(route, { mints: [] });
    if (p === '/verified/users') return json(route, { ids: [], mods: [], admins: [] });
    if (p === '/fees') return json(route, { configured: true, treasury: TREASURY, fees: { verification: { lamports: 1e8, sol: 0.1 }, launch: { lamports: 5e7, sol: 0.05 }, boost: { lamports: 2e7, sol: 0.02 } } });
    if (p === '/push/config') return json(route, { publicKey: null });
    if (p === '/launch-drafts' || p === '/calls' || p === '/alerts' || p === '/saved-tokens' || p === '/trades') return json(route, []);
    if (p === '/follows') return json(route, { following: [], followersCount: 0 });
    if (p === '/referrals/me') return json(route, { code: 'CLEO7X2K', referredCount: 23, shareBps: 2500, feesGeneratedSol: 1.84, earnedSol: 0.46, paidSol: 0.41, pendingSol: 0.05, hasReferrer: false });
    return json(route, { error: 'no simulado' }, 404);
  });
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForTimeout(1200);
  return { context, page, didLaunch: () => didLaunch };
}
const shot = (page, name, opts = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
const go = async (page, tab) => { await page.click(`[data-testid="nav-${tab}"]`); await page.waitForTimeout(600); };
const seg = async (page, id) => { await page.click(`[data-testid="seg-${id}"]`); await page.waitForTimeout(700); };
const closeSheet = (page) => page.click('[data-testid="sheet-token"] button[aria-label="Cerrar"]');
const sheetShot = async (page, name, selector) => { if (selector) await page.evaluate((s) => { const el = document.querySelector(s); const box = el.closest('.overflow-y-auto'); box.scrollTop = el.offsetTop - 70; }, selector); await page.waitForTimeout(500); await shot(page, name); };

for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) if (f.endsWith('.png') && /^\d\d-/.test(f)) fs.unlinkSync(`${OUT}/${f}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
// PNG de ejemplo para subir como imagen de la moneda (se renderiza en el propio Chrome)
const imgPage = await browser.newPage({ viewport: { width: 256, height: 256 } });
await imgPage.setContent(`<body style="margin:0"><div style="width:256px;height:256px;background:linear-gradient(135deg,#f59e0b,#ef4444);display:grid;place-items:center;font-size:150px">🐱</div></body>`);
const png = await imgPage.screenshot({ type: 'png' }); await imgPage.close();
try {
  let { context, page } = await setup(browser, {});
  // 1) Formulario de lanzamiento
  await go(page, 'lanzar'); await page.waitForSelector('[data-testid="launch-form"]');
  await page.setInputFiles('[data-testid="input-launch-image"]', { name: 'gato.png', mimeType: 'image/png', buffer: png });
  await page.fill('[data-testid="input-launch-name"]', 'Gato Loco'); await page.fill('[data-testid="input-launch-symbol"]', 'gato');
  await page.fill('[data-testid="input-launch-description"]', 'El gato más loco de Solana. Maullidos on-chain y memes en español.');
  await page.fill('[data-testid="input-launch-twitter"]', '@gatoloco'); await page.getByRole('button', { name: '0.5 SOL', exact: true }).click(); await page.waitForTimeout(500);
  await shot(page, '01-lanzar-formulario');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(400);
  await shot(page, '02-lanzar-costos-y-garantias');
  // 2) Lanzar → éxito
  await page.click('[data-testid="button-launch"]'); await page.waitForSelector('[data-testid="launch-success"]', { timeout: 20000 }); await page.waitForTimeout(600);
  await shot(page, '03-lanzar-exito-compartir');
  // 3) Feed de lanzados
  await page.click('text=Ver el feed de lanzados'); await page.waitForSelector('[data-testid="launch-feed"]'); await page.waitForTimeout(900);
  await page.evaluate(() => window.scrollTo(0, 150)); await page.waitForTimeout(300);
  await shot(page, '04-lanzados-rey-de-la-colina-y-curvas');
  await page.click('[data-testid="feed-tab-graduating"]'); await page.waitForTimeout(600); await shot(page, '05-lanzados-a-punto-de-graduar');
  await page.click('[data-testid="feed-tab-graduated"]'); await page.waitForTimeout(600); await shot(page, '06-lanzados-graduados');
  // 4) Ficha de una moneda en la curva + operar
  await page.click('[data-testid="feed-tab-new"]'); await page.waitForTimeout(400);
  await page.click(`[data-testid="launch-row-${items[1].address}"]`); await page.waitForSelector('[data-testid="launch-card"]'); await page.waitForSelector('[data-testid="trade-quote"]'); await page.waitForTimeout(1200);
  await sheetShot(page, '07-moneda-en-curva-progreso-y-badge', '[data-testid="launch-card"]');
  await sheetShot(page, '08-moneda-en-curva-comprar', '[data-testid="trade-panel"]');
  await closeSheet(page);
  // 5) Ficha de una graduada
  await page.click('[data-testid="feed-tab-graduated"]'); await page.waitForTimeout(400);
  await page.click(`[data-testid="launch-row-${items[5].address}"]`); await page.waitForSelector('[data-testid="launch-card"]'); await page.waitForTimeout(1000);
  await sheetShot(page, '09-moneda-graduada', '[data-testid="launch-card"]'); await closeSheet(page);
  // 6) Mis monedas
  await seg(page, 'mias'); await page.waitForSelector('[data-testid="my-launches"]'); await page.waitForTimeout(500);
  await page.evaluate(() => window.scrollTo(0, 120)); await page.waitForTimeout(300); await shot(page, '10-mis-monedas-cobrar-comisiones');
  // 7) Explorar con el chip y el mini-logo
  await go(page, 'explorar'); await page.waitForTimeout(600);
  await page.click('[data-testid="chip-lanzados"]'); await page.waitForSelector('[data-testid="launch-feed"]'); await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector('[data-testid="chip-lanzados"]').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -110)); await page.waitForTimeout(300);
  await shot(page, '11-explorar-chip-lanzados-en-cleopad');
  await page.click('[data-testid="chip-todos"]'); await page.waitForTimeout(600);
  await page.evaluate(() => document.querySelector('[data-testid="chip-todos"]').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -110)); await page.waitForTimeout(300);
  await shot(page, '12-explorar-radar-con-insignia-lanzado');
  // 8) Notificaciones
  await page.evaluate(() => window.scrollTo(0, 0)); await page.click('[data-testid="button-notifications"]'); await page.waitForSelector('[data-testid="sheet-notifications"]'); await page.waitForTimeout(700);
  await shot(page, '13-notificaciones-curva-llena-y-graduada'); await context.close();
  // 9) Sin config todavía (lanzamientos sin activar)
  ({ context, page } = await setup(browser, { configured: false }));
  await go(page, 'lanzar'); await page.waitForSelector('[data-testid="launch-disabled"]'); await page.waitForTimeout(500); await shot(page, '14-lanzar-sin-activar'); await context.close();
  // 10) Admin: crear config (sin config) y panel con comisiones
  ({ context, page } = await setup(browser, { mode: 'admin', configured: false }));
  await go(page, 'perfil'); await page.waitForTimeout(700);
  await page.getByRole('button', { name: /^Lanzamientos/ }).first().scrollIntoViewIfNeeded(); await page.getByRole('button', { name: /^Lanzamientos/ }).first().click(); await page.waitForSelector('[data-testid="admin-launch-setup"]'); await page.waitForTimeout(500);
  await page.evaluate(() => { document.querySelector('[data-testid="admin-launch"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -110); }); await page.waitForTimeout(400);
  await shot(page, '15-admin-crear-config-curva'); await context.close();
  ({ context, page } = await setup(browser, { mode: 'admin', configured: true }));
  await go(page, 'perfil'); await page.waitForTimeout(700);
  await page.getByRole('button', { name: /^Lanzamientos/ }).first().scrollIntoViewIfNeeded(); await page.getByRole('button', { name: /^Lanzamientos/ }).first().click(); await page.waitForSelector('[data-testid="button-claim-fees"]'); await page.waitForTimeout(500);
  await page.evaluate(() => { document.querySelector('[data-testid="admin-launch"]').scrollIntoView({ block: 'start' }); window.scrollBy(0, -110); }); await page.waitForTimeout(400);
  await shot(page, '16-admin-cobrar-comisiones-partner'); await context.close();
} finally { await browser.close(); try { process.kill(-server.pid, 'SIGTERM'); } catch {} }
console.log('capturas en', OUT, fs.readdirSync(OUT).filter((f) => /^\d\d-/.test(f)).length);
