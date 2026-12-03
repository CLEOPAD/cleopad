// v3 (logo, avatares, PWA, permisos, roles, reparto de comisiones, gráfico). Capturas móviles (390x844) con Chrome headless. APIs simuladas con page.route (datos de EJEMPLO, no reales);
// Privy está simulado en el build de vista previa (VITE_MOCK=1). Uso: node preview/screenshots.mjs
import { chromium } from '/workspace/cleopad-tools/node_modules/playwright-core/index.mjs';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';

const OUT = '/workspace/cleopad-review/v3';
const APP_DIR = '/workspace/cleopad-review/mock-app-v3';
fs.mkdirSync(OUT, { recursive: true });
execSync('npx vite build', { stdio: 'ignore', env: { ...process.env, VITE_MOCK: '1', OUT_DIR: APP_DIR } });
const PORT = 4175;
const server = spawn('npx', ['vite', 'preview', '--outDir', APP_DIR, '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], { stdio: 'ignore', detached: true });
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p';
const ME = 'did:privy:cleopad-fundador';
const mk = (i, symbol, name, price, ch, vol, liq, cap, ageMin = 60 * 24 * 30, ch1 = 0, buys = 500, sells = 480) => ({ pairCreatedAt: Date.now() - ageMin * 60_000, change1h: ch1, buys24h: buys, sells24h: sells, address: `Tok${String(i).padStart(2, '0')}${'x'.repeat(38)}`.slice(0, 43), pairAddress: `Pair${i}${'y'.repeat(38)}`.slice(0, 43), name, symbol, priceUsd: price, change24h: ch, volume24h: vol, liquidityUsd: liq, marketCap: cap, imageUrl: null });
const tokens = [
  mk(1, 'NOVA', 'Nova Protocol', 0.00421, 18.4, 1_820_000, 640_000, 4_200_000, 180, 6.2, 1900, 1100),
  mk(2, 'MISO', 'Miso Labs', 0.0312, -6.2, 920_000, 310_000, 1_900_000, 60 * 24 * 12, -1.4, 700, 820),
  mk(3, 'ORBIT', 'Orbit Finance', 1.284, 4.9, 2_450_000, 1_200_000, 25_000_000, 60 * 24 * 90, 0.8, 4100, 3600),
  mk(4, 'PIXEL', 'Pixel Cat', 0.000084, 52.1, 410_000, 98_000, 840_000, 38, 21.5, 2400, 600),
  mk(5, 'LUNAR', 'Lunar Swap', 0.2217, -2.3, 760_000, 450_000, 7_300_000, 60 * 30, -3.1, 900, 1000),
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


overview.staff = [{ userId: 'did:privy:moderadora', role: 'moderator', grantedBy: ME, note: null, createdAt: iso(2000) }, { userId: 'did:privy:ayudante7', role: 'moderator', grantedBy: ME, note: null, createdAt: iso(500) }];
const MYW = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
overview.swapFees = { count: 184, lamports: 3.412e9, sol: 3.412 };
overview.referralOwed = [{ userId: 'did:privy:mia_trader', sol: 0.0214, earnedSol: 0.31, paidSol: 0.2886 }, { userId: 'did:privy:sol_analista', sol: 0.0087, earnedSol: 0.0087, paidSol: 0 }];
overview.payouts = {
  wallet: { address: '2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7', balanceSol: 1.84 },
  config: { minSol: 0.003, maxPerRunSol: 0.25, maxPerDaySol: 1, reserveSol: 0.002, shareBps: 2500 }, paidSol: 0.4121,
  cron: [{ task: 'alerts', lastRunAt: iso(6), ok: true, summary: {} }, { task: 'payouts', lastRunAt: iso(6), ok: true, summary: {} }, { task: 'maintenance', lastRunAt: iso(6), ok: true, summary: {} }],
  history: [
    { id: 5, userId: 'did:privy:mia_trader', wallet: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM', sol: 0.1204, status: 'sent', signature: '5'.repeat(88), error: null, createdAt: iso(21) },
    { id: 4, userId: 'did:privy:sol_analista', wallet: 'HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH', sol: 0.0412, status: 'sent', signature: '4'.repeat(88), error: null, createdAt: iso(260) },
    { id: 3, userId: 'did:privy:k1', wallet: 'GrDMoeqMLFjeXQ24H56S1RLgT4R76jsuWCd6SvXyGPQ5', sol: 0.0125, status: 'failed', signature: '3'.repeat(88), error: 'expiró', createdAt: iso(900) },
  ],
};
const detail = (t, i) => ({ ...t, decimals: 6, holders: [4200, 980, 15300, 140, 2100][i] });
const safety = {
  [tokens[0].address]: { score: 92, level: 'bajo', jupiterVerified: true, checks: [
    { id: 'mint', label: 'Autoridad de mint', status: 'ok', detail: 'Renunciada', weight: 25 }, { id: 'freeze', label: 'Autoridad de congelar', status: 'ok', detail: 'Renunciada', weight: 20 },
    { id: 'holders', label: 'Concentración top 10', status: 'ok', detail: '17.8% en los 10 mayores (puede incluir el pool)', weight: 20 }, { id: 'dev', label: 'Saldo del creador', status: 'ok', detail: '0.40% del supply', weight: 10 },
    { id: 'liq', label: 'Liquidez', status: 'ok', detail: '$640.000', weight: 20 }, { id: 'age', label: 'Antigüedad del pool', status: 'ok', detail: '41 días', weight: 10 },
    { id: 'count', label: 'Holders', status: 'ok', detail: '4.200', weight: 5 }, { id: 'organic', label: 'Actividad orgánica (Jupiter)', status: 'warn', detail: '54/100', weight: 5 }] },
  [tokens[3].address]: { score: 28, level: 'alto', jupiterVerified: false, checks: [
    { id: 'mint', label: 'Autoridad de mint', status: 'bad', detail: 'Activa: pueden crear más tokens', weight: 25 }, { id: 'freeze', label: 'Autoridad de congelar', status: 'ok', detail: 'Renunciada', weight: 20 },
    { id: 'holders', label: 'Concentración top 10', status: 'bad', detail: '64.2% en los 10 mayores (puede incluir el pool)', weight: 20 }, { id: 'dev', label: 'Saldo del creador', status: 'bad', detail: '18.50% del supply', weight: 10 },
    { id: 'liq', label: 'Liquidez', status: 'warn', detail: '$98.000', weight: 20 }, { id: 'age', label: 'Antigüedad del pool', status: 'bad', detail: '3 h', weight: 10 }, { id: 'count', label: 'Holders', status: 'warn', detail: '140', weight: 5 }] },
};
const holdings = [
  { mint: tokens[2].address, symbol: 'ORBIT', name: 'Orbit Finance', icon: null, amount: 412.5, rawAmount: '412500000', decimals: 6, priceUsd: 1.284, valueUsd: 529.65, valueSol: 2.648, costSol: 1.9, unrealizedSol: 0.748, investedSol: 1.9, realizedSol: 0, pnlSol: 0.748, pnlPct: 39.4, traded: true },
  { mint: tokens[0].address, symbol: 'NOVA', name: 'Nova Protocol', icon: null, amount: 52000, rawAmount: '52000000000', decimals: 6, priceUsd: 0.00421, valueUsd: 218.92, valueSol: 1.095, costSol: 0.6, unrealizedSol: 0.495, investedSol: 1.0, realizedSol: 0.31, pnlSol: 0.805, pnlPct: 80.5, traded: true },
  { mint: tokens[1].address, symbol: 'MISO', name: 'Miso Labs', icon: null, amount: 3100, rawAmount: '3100000000', decimals: 6, priceUsd: 0.0312, valueUsd: 96.72, valueSol: 0.484, costSol: 0.75, unrealizedSol: -0.266, investedSol: 0.75, realizedSol: 0, pnlSol: -0.266, pnlPct: -35.5, traded: true },
  { mint: tokens[4].address, symbol: 'LUNAR', name: 'Lunar Swap', icon: null, amount: 120, rawAmount: '120000000', decimals: 6, priceUsd: 0.2217, valueUsd: 26.6, valueSol: 0.133, costSol: null, unrealizedSol: null, investedSol: null, realizedSol: null, pnlSol: null, pnlPct: null, traded: false },
];
const portfolio = { wallet: MYW, solPriceUsd: 200, sol: { amount: 2.41, usd: 482 }, holdings, totals: { valueUsd: 1353.89, tokensUsd: 871.89, pnlSol: 1.287, pnlUsd: 257.4, investedSol: 3.65, pnlPct: 35.3 } };
const leaders = [
  { rank: 1, userId: 'did:privy:otro', handle: '@mia_trader', calls: 14, avgReturnPct: 182.4, winRate: 0.79, best: { pct: 912, symbol: 'PIXEL', mint: tokens[3].address } },
  { rank: 2, userId: 'did:privy:verificada', handle: '@sol_analista', calls: 22, avgReturnPct: 64.1, winRate: 0.64, best: { pct: 240, symbol: 'ORBIT', mint: tokens[2].address } },
  { rank: 3, userId: ME, handle: '@cleopad', calls: 6, avgReturnPct: 41.7, winRate: 0.67, best: { pct: 120, symbol: 'NOVA', mint: tokens[0].address } },
  { rank: 4, userId: 'did:privy:k1', handle: '@degen_lucia', calls: 31, avgReturnPct: 12.3, winRate: 0.48, best: { pct: 88, symbol: 'MISO', mint: tokens[1].address } },
  { rank: 5, userId: 'did:privy:nuevo', handle: '@nuevo_usuario', calls: 3, avgReturnPct: -18.2, winRate: 0.33, best: { pct: 9, symbol: 'LUNAR', mint: tokens[4].address } },
];
calls.forEach((c, i) => { c.priceAtCall = [1.02, 0.0028, 0.000041, 0.034][i]; c.tokenSymbol = c.tag?.replace('$', ''); });
const notifications = { unread: 3, items: [
  { id: 5, kind: 'alert', title: '$ORBIT superó $1.25', body: 'Precio actual: $1.284', mint: tokens[2].address, read: false, createdAt: iso(4) },
  { id: 4, kind: 'follow_call', title: '@mia_trader publicó una call', body: 'Volumen subiendo en $ORBIT con liquidez sólida. Mi tesis: ruptura de la zona de 1.3.', mint: tokens[2].address, read: false, createdAt: iso(25) },
  { id: 3, kind: 'referral', title: 'Alguien se unió con tu código', body: 'Ganas una parte de sus comisiones de trading.', mint: null, read: false, createdAt: iso(140) },
  { id: 2, kind: 'alert', title: '$MISO bajó de $0.035', body: 'Precio actual: $0.0312', mint: tokens[1].address, read: true, createdAt: iso(600) },
] };
const alerts = [{ id: 1, mint: tokens[0].address, symbol: 'NOVA', direction: 'above', targetUsd: 0.005, active: true, triggeredAt: null, createdAt: iso(30) }];

let savedAvatar = null;
async function setup(browser, { mode = 'user', slowPortfolio = false, firstLogin = false, guest = false, delayJs = 0, prefs = true } = {}) {
  const admin = mode === 'admin'; const mod = mode === 'moderator';
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'es-ES' });
  await context.addInitScript(({ prefs, me }) => { localStorage.clear(); if (prefs) localStorage.setItem('cleopad:prefs:v1', JSON.stringify({ sound: true, haptics: true, seenWelcome: true, notifPromptAt: Date.now(), installDismissedAt: Date.now(), onboarded: { [me]: true } })); }, { prefs: prefs && !firstLogin && !guest, me: ME });
  savedAvatar = firstLogin ? null : '/avatars/07.svg';
  if (delayJs) await context.route('**/assets/*.js', async (route) => { await new Promise((r) => setTimeout(r, delayJs)); await route.continue(); });
  const page = await context.newPage(); page.on('pageerror', (e) => console.log('PAGEERROR', e.message)); page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 200)));
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/**', async (route) => {
    const u = new URL(route.request().url()); const p = u.pathname.replace('/api', ''); const m = route.request().method();
    if (p === '/market/explore' || p === '/market/live') return json(route, p.endsWith('live') ? tokens.slice().reverse() : tokens);
    if (p === '/me/role') return json(route, { role: admin ? 'admin' : mod ? 'moderator' : 'user', isAdmin: admin, isModerator: mod, permissions: admin ? ['verify', 'review', 'finance', 'roles'] : mod ? ['verify', 'review'] : [], userId: ME, verified: false });
    if (p === '/push/config') return json(route, { publicKey: null });
    if (/^\/tokens\/[^/]+\/chart$/.test(p)) { const base = tokens.find((t) => t.address === p.split('/')[2])?.priceUsd ?? 1; let v = base * 0.7; const out = []; const t0 = Math.floor(Date.now() / 1000) - 96 * 3600; for (let i = 0; i < 96; i++) { const o = v; v = Math.max(base * 0.3, v * (1 + Math.sin(i / 5) * 0.02 + Math.cos(i * 1.7) * 0.015 + 0.004)); const h = Math.max(o, v) * 1.012, l = Math.min(o, v) * 0.988; out.push({ t: t0 + i * 3600, o, h, l, c: v, v: 1000 + Math.abs(Math.sin(i)) * 5000 }); } return json(route, { mint: p.split('/')[2], pair: 'x', tf: u.searchParams.get('tf') ?? '1h', candles: out }); }
    if (p === '/fees') return json(route, feesOn);
    if (p === '/verified/tokens') return json(route, { mints: verifiedMints });
    if (p === '/verified/users') return json(route, { ids: ['did:privy:verificada', 'did:privy:moderadora'], admins: [ME], mods: ['did:privy:moderadora'] });
    if (p === '/verification-requests') return json(route, []);
    if (p === '/admin/staff' && m === 'GET') return json(route, overview.staff);
    if (p === '/admin/overview') return json(route, mod ? { ...overview, role: 'moderator', permissions: ['verify', 'review'], staff: [], payments: [], totals: { count: 0, lamports: 0, sol: 0, byKind: {} }, swapFees: undefined, referralOwed: undefined, payouts: undefined } : { ...overview, role: 'admin', permissions: ['verify', 'review', 'finance', 'roles'] });
    if (p === '/calls') return json(route, u.searchParams.get('feed') === 'following' ? calls.filter((c) => c.authorId === 'did:privy:otro' || c.authorId === 'did:privy:verificada') : calls);
    if (p === '/saved-tokens') return json(route, []);
    if (p === '/launch-drafts') return json(route, []);
    if (p === '/profile' && m === 'PUT') { const b = JSON.parse(route.request().postData()); savedAvatar = b.avatar_url; return json(route, { wallet_address: MYW, avatar_url: b.avatar_url, username: b.username, bio: b.bio }); }
    if (p === '/profile') return json(route, firstLogin && !savedAvatar ? null : { wallet_address: MYW, avatar_url: savedAvatar, username: 'Cleopad', bio: 'Fundador de CLEOPAD' });
    if (p.startsWith('/solana/balance/')) return json(route, { address: 'x', lamports: 2_410_000_000, sol: 2.41 });
    if (p === '/swap/config') return json(route, { feeBps: 50, feeMode: 'transfer', referralShareBps: 2500, quickBuySol: [0.1, 0.5, 1], defaultSlippageBps: 100 });
    if (p === '/swap/quote') { const b = JSON.parse(route.request().postData()); const t = tokens.find((x) => x.address === b.mint); const solIn = Number(b.amount) / 1e9;
      const out = b.side === 'buy' ? Math.floor((solIn * 200 / t.priceUsd) * 1e6) : Math.floor((Number(b.amount) / 1e6) * t.priceUsd / 200 * 1e9);
      const solSide = b.side === 'buy' ? Number(b.amount) : out;
      return json(route, { side: b.side, mint: b.mint, inAmount: b.amount, outAmount: String(out), minOut: String(Math.floor(out * (1 - b.slippageBps / 10000))), priceImpactPct: b.mint === tokens[3].address ? 3.8 : 0.12, slippageBps: b.slippageBps, feeLamports: String(Math.floor(solSide * 0.005)), feeBps: 50, feeMode: 'transfer', route: ['Meteora DLMM', 'Raydium CLMM'] }); }
    if (p.startsWith('/tokens/search')) return json(route, tokens.filter((t) => t.symbol.toLowerCase().includes((u.searchParams.get('q') ?? '').toLowerCase().slice(0, 2)) || true).slice(0, 4).map(detail));
    if (/^\/tokens\/[^/]+\/safety$/.test(p)) { const mint = p.split('/')[2]; return json(route, { mint, disclaimer: 'Señales automáticas, no son consejo financiero ni garantía.', ...(safety[mint] ?? safety[tokens[0].address]) }); }
    if (p.startsWith('/tokens/')) { const i = tokens.findIndex((t) => t.address === p.split('/')[2]); return json(route, detail(tokens[Math.max(0, i)], Math.max(0, i))); }
    if (p.startsWith('/portfolio/')) { if (slowPortfolio) await new Promise((r) => setTimeout(r, 60_000)); return json(route, portfolio); }
    if (p === '/follows') return json(route, { following: ['did:privy:otro'], followersCount: 128 });
    if (p.startsWith('/leaderboard')) return json(route, leaders);
    if (p === '/notifications') return json(route, notifications);
    if (p === '/notifications/read') return json(route, { ok: true });
    if (p === '/alerts') return json(route, alerts);
    if (p === '/referrals/me') return json(route, { code: 'CLEO7X2K', referredCount: 23, shareBps: 2500, feesGeneratedSol: 1.84, earnedSol: 0.46, paidSol: 0.41, pendingSol: 0.05, hasReferrer: false });
    return json(route, { error: 'no simulado' }, 404);
  });
  await page.goto(`http://127.0.0.1:${PORT}/${guest ? '?guest=1' : ''}`, { waitUntil: delayJs ? 'commit' : 'load' });
  if (!guest && !delayJs) await page.waitForSelector('[data-testid^="card-token-"]');
  return { context, page };
}
const shot = (page, name, opts = {}) => page.screenshot({ path: `${OUT}/${name}.png`, ...opts });
const go = async (page, tab) => { await page.click(`[data-testid="nav-${tab}"]`); await page.waitForTimeout(500); };
const openSheet = async (page, i) => { await page.click(`[data-testid^="button-detail-${tokens[i].address}"]`); await page.waitForSelector('[data-testid="trade-panel"]'); await page.waitForTimeout(900); };
const sheetScroll = (page, sel) => page.evaluate((s) => { const el = document.querySelector(s); el?.scrollIntoView({ block: 'start' }); }, sel);
const closeSheet = (page) => page.click('[data-testid="sheet-token"] button[aria-label="Cerrar"]');

for (const f of fs.existsSync(OUT) ? fs.readdirSync(OUT) : []) if (f.endsWith('.png')) fs.unlinkSync(`${OUT}/${f}`);
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const scrollTo = async (page, text) => { await page.getByText(text, { exact: false }).first().scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -96)); await page.waitForTimeout(350); };
try {
  // 01 splash de carga (el JS se retrasa para poder capturar la pantalla inicial con el logo)
  let { context, page } = await setup(browser, { delayJs: 4000, prefs: true });
  await page.waitForTimeout(900); await shot(page, '01-splash-logo-cleopad'); await context.close();
  // 02 bienvenida (sin sesión)
  ({ context, page } = await setup(browser, { guest: true, prefs: false }));
  await page.waitForSelector('[data-testid="onboarding-welcome"]'); await page.waitForTimeout(500); await shot(page, '02-bienvenida-onboarding'); await context.close();
  // 03-04 primer inicio de sesión: elegir avatar -> permiso de notificaciones
  ({ context, page } = await setup(browser, { firstLogin: true, prefs: false }));
  await page.waitForSelector('[data-testid="onboarding-avatar"]'); await page.waitForTimeout(600);
  await shot(page, '03-primer-login-elige-tu-avatar');
  await page.click('[data-testid="avatar-09"]'); await page.waitForTimeout(250);
  await shot(page, '03b-avatar-elegido');
  await page.click('[data-testid="button-onboarding-save"]');
  await page.waitForSelector('[data-testid="notif-prompt"]', { timeout: 15000 }); await page.waitForTimeout(500);
  await shot(page, '04-permiso-de-notificaciones');
  await page.click('[data-testid="button-notif-later"]'); await context.close();
  // 05-06 Explorar con avatar en el cabecera, señales y filtros
  ({ context, page } = await setup(browser, {}));
  await page.waitForTimeout(700); await shot(page, '05-explorar-header-logo-avatar');
  await page.click('[data-testid="chip-nuevos"]'); await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('[role="tablist"]').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -96)); await page.waitForTimeout(300);
  await shot(page, '06-explorar-filtro-nuevos-edad-presion');
  await page.click('[data-testid="chip-subiendo"]'); await page.waitForTimeout(300);
  await shot(page, '06b-explorar-filtro-subiendo');
  await page.click('[data-testid="chip-todos"]');
  // 07 token con gráfico de velas
  await openSheet(page, 3); await page.waitForSelector('[data-testid="chart"]'); await page.waitForTimeout(900);
  await shot(page, '07-token-grafico-de-velas');
  await sheetScroll(page, '[data-testid="trade-panel"]'); await page.waitForTimeout(300);
  await closeSheet(page);
  // 08-09 perfil: avatar, permisos y selector de avatar
  await go(page, 'perfil'); await page.waitForSelector('[data-testid="profile-avatar-frame"]'); await page.waitForTimeout(500);
  await shot(page, '08-perfil-con-avatar');
  await scrollTo(page, 'Permisos'); await shot(page, '09-perfil-tarjeta-de-permisos');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.click('[data-testid="button-edit-profile"]'); await page.waitForSelector('[data-testid="avatar-picker"]'); await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('[data-testid="form-edit-profile"]').scrollIntoView({ block: 'start' })); await page.evaluate(() => window.scrollBy(0, -96)); await page.waitForTimeout(300);
  await shot(page, '10-editar-perfil-avatares-y-subir-foto');
  await page.click('[data-testid="button-cancel-profile-edit"]').catch(() => {});
  // 11 tarjeta PnL con compartir / copiar
  await go(page, 'cartera'); await page.waitForSelector('[data-testid="portfolio-summary"]'); await page.waitForTimeout(400);
  await page.click('[data-testid="button-share-pnl"]'); await page.waitForSelector('[data-testid="pnl-card-image"]'); await page.waitForTimeout(900);
  await shot(page, '11-tarjeta-pnl-compartir-copiar');
  await page.click('[data-testid="pnl-card-dialog"] button[aria-label="Cerrar"]');
  // 12 referidos
  await go(page, 'perfil'); await scrollTo(page, 'Referidos'); await shot(page, '12-referidos-compartir-enlace'); await context.close();
  // 13-14 admin dueño: equipo
  ({ context, page } = await setup(browser, { mode: 'admin' }));
  await go(page, 'perfil'); await page.waitForSelector('[data-testid="profile-avatar-frame"]'); await page.waitForTimeout(400);
  await shot(page, '13-perfil-admin-fundador-marco-dorado');
  await scrollTo(page, 'Panel de administrador'); await page.getByRole('button', { name: /^Equipo/ }).first().click(); await page.waitForTimeout(500); await page.evaluate(() => window.scrollBy(0, 420)); await page.waitForTimeout(300);
  await shot(page, '14-admin-equipo-moderadores');
  await page.getByRole('button', { name: /^Pagos/ }).first().click(); await page.waitForTimeout(500); await scrollTo(page, 'Panel de administrador'); await page.evaluate(() => window.scrollBy(0, 420)); await page.waitForTimeout(300);
  await shot(page, '15-admin-pagos-wallet-financiada-por-comisiones'); await context.close();
  // 16 moderador: sin pagos ni equipo
  ({ context, page } = await setup(browser, { mode: 'moderator' }));
  await go(page, 'perfil'); await page.waitForSelector('[data-testid="profile-avatar-frame"]'); await page.waitForTimeout(400);
  await shot(page, '16a-perfil-moderador-insignia');
  await scrollTo(page, 'Panel de moderación'); await page.evaluate(() => window.scrollBy(0, 200)); await page.waitForTimeout(300); await shot(page, '16b-panel-moderacion-sin-finanzas'); await context.close();
  // 17 galería de los 24 avatares + logo
  ({ context, page } = await setup(browser, {}));
  await page.setContent(`<body style="margin:0;background:#0d0d0f;font-family:system-ui;color:#e4e4e7;padding:20px"><h2 style="margin:0 0 4px">24 avatares originales</h2><p style="margin:0 0 14px;color:#71717a;font-size:13px">Generados por scripts/gen-avatars.mjs · SVG ligeros</p><div style="display:grid;grid-template-columns:repeat(6,1fr);gap:10px">${Array.from({ length: 24 }, (_, i) => `<img src="http://127.0.0.1:${PORT}/avatars/${String(i + 1).padStart(2, '0')}.svg" style="width:100%;border-radius:18px">`).join('')}</div></body>`);
  await page.waitForTimeout(900); await shot(page, '17-galeria-24-avatares'); await context.close();
  fs.copyFileSync('public/og.png', `${OUT}/18-og-imagen-compartir.png`);
  fs.copyFileSync('public/icon-512.png', `${OUT}/19-icono-app-512.png`);
  fs.copyFileSync('public/icon-maskable-512.png', `${OUT}/19b-icono-maskable-512.png`);
} finally {
  await browser.close();
  try { process.kill(-server.pid, 'SIGTERM'); } catch { server.kill('SIGTERM'); }
}
console.log(fs.readdirSync(OUT).filter((f) => f.endsWith('.png')).sort().join('\n'));
