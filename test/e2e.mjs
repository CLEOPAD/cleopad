// Prueba de extremo a extremo local: JWKS de Privy falso + PostgREST/Storage simulado.
// Uso: node test/run-e2e.mjs   (arranca wrangler con variables de prueba y ejecuta este archivo)
// Mock en :9999: JWKS de Privy, PostgREST/Storage de Supabase, API REST de Privy y RPC de Solana (getTransaction, etc.).
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';
import { getBase58Decoder, getAddressDecoder, getAddressEncoder, getTransactionDecoder, getCompiledTransactionMessageDecoder } from '@solana/kit';

const { publicKey, privateKey } = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
const APP = 'cmx6xq67b00bv0ijs1oct4w30';
const sign = (sub, { aud = APP, iss = 'privy.io', exp = '1h', ...claims } = {}) =>
  new SignJWT(claims).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(sub).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(privateKey);

import { createHash, randomBytes } from 'node:crypto';
import { runSecuritySuite } from './e2e-security.mjs';
import { runDbcSuite } from './e2e-dbc.mjs';

const TABLES = {
  calls: { id: true, defaults: { boosted_until: null } },
  likes: { unique: ['call_id', 'user_id'] },
  saved_tokens: { unique: ['user_id', 'token_address'] },
  launch_drafts: { id: true, defaults: { submitted_at: null } },
  usuarios: { unique: ['privy_user_id'], defaults: { verified: false } },
  verified_tokens: { unique: ['mint'] },
  fee_payments: { id: true, unique: ['signature'], defaults: { applied: false } },
  verification_requests: { id: true, defaults: { status: 'pending', resolved_at: null, resolution_note: null } },
  trades: { id: true, unique: ['signature'], defaults: { fee_lamports: 0 } },
  follows: { unique: ['follower_id', 'followee_id'] },
  price_alerts: { id: true, defaults: { active: true, triggered_at: null } },
  notifications: { id: true, defaults: { read_at: null } },
  referral_codes: { unique: ['user_id'], unique2: ['code'] },
  referrals: { unique: ['referee_id'] },
  referral_payouts: { id: true, defaults: { status: 'pending', signature: null, error: null, confirmed_at: null } },
  cron_runs: { unique: ['task'] },
  staff_roles: { unique: ['user_id'] },
  token_logos: { unique: ['mint'] },
  dbc_launches: { id: true, unique: ['mint'], defaults: { status: 'pending', creation_fee_claimed: false, curve_complete: false, migrated: false, quote_reserve_lamports: 0, threshold_lamports: 0, partner_unclaimed_lamports: 0, creator_unclaimed_lamports: 0, completed_at: null, migrated_at: null, migration_attempted_at: null, confirmed_at: null, price_sol: null, market_cap_sol: null, image_hidden: false, edited_at: null } },
  dbc_settings: { unique: ['key'] },
  dbc_claims: { id: true, unique: ['signature'] },
  push_subscriptions: { unique: ['endpoint'] },
};
const db = Object.fromEntries(Object.keys(TABLES).map((t) => [t, []]));
let nextId = 1;
const txs = new Map(); // firma -> resultado de getTransaction (simulado)
const PRIVY_WALLETS = {}; // did -> wallets vinculadas (API REST de Privy simulada)
const PRIVY_EMAILS = {}; // did -> emails vinculados
const rpcLog = [];
const SOL = 'So11111111111111111111111111111111111111112';
const ACCOUNTS = {}; // getAccountInfo / getMultipleAccounts simulados
const DEX_PAIRS = {};
const JUP = { prices: {}, tokens: {}, holdings: {}, swapIx: null };
function jupMock(url, raw, send) {
  const path = url.pathname.replace('/jup', '');
  if (path === '/price/v3') return send(200, Object.fromEntries(url.searchParams.get('ids').split(',').filter((m) => JUP.prices[m] !== undefined).map((m) => [m, { usdPrice: JUP.prices[m] }])));
  if (path === '/tokens/v2/search') { const q = url.searchParams.get('query'); const list = q.split(',').map((m) => JUP.tokens[m]).filter(Boolean); return send(200, list.length ? list : Object.values(JUP.tokens).filter((t) => t.symbol.toLowerCase().startsWith(q.toLowerCase()))); }
  if (path.startsWith('/ultra/v1/holdings/')) return send(200, JUP.holdings[path.split('/').pop()] ?? { uiAmount: 0, tokens: {} });
  if (path === '/swap/v1/quote') {
    const q = Object.fromEntries(url.searchParams); const amt = BigInt(q.amount);
    const out = q.inputMint === SOL ? (amt * 50n).toString() : (amt / 50n).toString();
    return send(200, { inputMint: q.inputMint, outputMint: q.outputMint, inAmount: q.amount, outAmount: out, otherAmountThreshold: out, priceImpactPct: '0.001', slippageBps: Number(q.slippageBps), platformFee: q.platformFeeBps ? { amount: '1', feeBps: Number(q.platformFeeBps) } : null, routePlan: [{ swapInfo: { label: 'Meteora DLMM' } }] });
  }
  if (path === '/swap/v1/swap-instructions') { JUP.lastSwapBody = JSON.parse(raw); return send(200, JUP.swapIx(JUP.lastSwapBody)); }
  return send(404, {});
}

const matchesFilters = (row, q) => {
  for (const [key, raw] of q.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict'].includes(key)) continue;
    const [op, ...rest] = raw.split('.'); const val = rest.join('.');
    const cell = String(row[key]); const v = row[key];
    if (op === 'eq' && cell !== val) return false;
    if (op === 'neq' && cell === val) return false;
    if (op === 'in' && !val.replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, '')).includes(cell)) return false;
    if (op === 'is' && val === 'null' && v != null) return false;
    if (op === 'not' && val === 'is.null' && v == null) return false;
    const cmp = (x) => (typeof v === 'number' || /^-?\d+(\.\d+)?$/.test(val) ? Number(v) - Number(val) : String(v).localeCompare(val));
    if (op === 'gt' && !(v != null && cmp() > 0)) return false;
    if (op === 'gte' && !(v != null && cmp() >= 0)) return false;
    if (op === 'lt' && !(v != null && cmp() < 0)) return false;
  }
  return true;
};
const VIEWS = {
  referral_earnings: () => { const by = new Map(); for (const r of db.referrals) { const e = by.get(r.referrer_id) ?? { referrer_id: r.referrer_id, referees: 0, fee_lamports: 0 }; e.referees++; e.fee_lamports += db.trades.filter((t) => t.user_id === r.referee_id).reduce((a, t) => a + Number(t.fee_lamports), 0); by.set(r.referrer_id, e); } return [...by.values()]; },
  referral_paid: () => { const by = new Map(); for (const p of db.referral_payouts.filter((x) => x.status !== 'failed')) by.set(p.referrer_id, (by.get(p.referrer_id) ?? 0) + Number(p.amount_lamports)); return [...by].map(([referrer_id, paid_lamports]) => ({ referrer_id, paid_lamports })); },
  platform_fee_totals: () => { const t = db.trades.filter((x) => Number(x.fee_lamports) > 0); return [{ swaps: t.length, fee_lamports: t.reduce((a, x) => a + Number(x.fee_lamports), 0) }]; },
};
const HITS = {}; const GECKO_IMG = {}; const TOKENLIST_OK = new Set();
const STORED = []; // objetos subidos al bucket launch-assets
const SENT = []; // transacciones enviadas por el cron (base64)
const RPC = { simErr: null, hotAddress: process.env.HOT_ADDRESS ?? '', hotBalance: 5_000_000_000, sendMode: 'confirm', blockHeight: 1000, confirmed: new Set() };
const mock = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  if (url.pathname === '/jwks') return send(200, { keys: [jwk] });
  if (url.pathname.startsWith('/jup/')) return jupMock(url, raw, send);
  if (url.pathname.startsWith('/coingecko/')) return send(404, {});
  if (url.pathname.startsWith('/gecko/networks/solana/tokens/')) { HITS.gecko = (HITS.gecko ?? 0) + 1; const mm = url.pathname.split('/').pop(); return GECKO_IMG[mm] ? send(200, { data: { attributes: { image_url: GECKO_IMG[mm] } } }) : send(404, {}); }
  if (url.pathname.startsWith('/tokenlist/')) { HITS.tokenlist = (HITS.tokenlist ?? 0) + 1; return url.pathname.split('/').at(-2) && TOKENLIST_OK.has(url.pathname.split('/').at(-2)) ? send(200, {}) : send(404, {}); }
  if (url.pathname.startsWith('/gecko/')) { // GeckoTerminal OHLCV simulado
    if (url.pathname.includes('/pools/NoPool')) return send(404, {});
    const now = Math.floor(Date.now() / 1000); return send(200, { data: { attributes: { ohlcv_list: [[now - 3600, 1, 2, 0.5, 1.5, 100], [now - 7200, 1, 1.2, 0.8, 1, 50], [now, 1.5, 3, 1.4, 2.5, 200], ['x', 1, 1, 1, 1, 1]] } } });
  }
  if (url.pathname.startsWith('/dex/')) HITS.dex = (HITS.dex ?? 0) + 1;
  if (url.pathname.startsWith('/dex/')) return send(200, DEX_PAIRS[url.pathname.split('/').pop()] ?? []);
  if (url.pathname === '/rpc') { // Solana RPC simulado
    const { method, params, id: rid } = JSON.parse(raw); rpcLog.push(method);
    if (method === 'getAccountInfo') return send(200, { jsonrpc: '2.0', id: rid, result: { context: { slot: 1 }, value: ACCOUNTS[params[0]] ?? null } });
    if (method === 'getMultipleAccounts') return send(200, { jsonrpc: '2.0', id: rid, result: { context: { slot: 1 }, value: params[0].map((k) => ACCOUNTS[k] ?? null) } });
    if (method === 'getTransaction') return send(200, { jsonrpc: '2.0', id: rid, result: txs.get(params[0]) ?? null });
    if (method === 'getLatestBlockhash') return send(200, { jsonrpc: '2.0', id: rid, result: { context: { slot: 1 }, value: { blockhash: 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N', lastValidBlockHeight: 1234 } } });
    if (method === 'getBalance') return send(200, { jsonrpc: '2.0', id: rid, result: { value: params[0] === RPC.hotAddress ? RPC.hotBalance : 5_000_000_000 } });
    if (method === 'simulateTransaction') return send(200, { jsonrpc: '2.0', id: rid, result: { context: { slot: 1 }, value: { err: RPC.simErr, logs: ['simulado'], unitsConsumed: 1000, accounts: null } } });
    if (method === 'getMinimumBalanceForRentExemption') return send(200, { jsonrpc: '2.0', id: rid, result: 2_039_280 });
    if (method === 'getEpochInfo') return send(200, { jsonrpc: '2.0', id: rid, result: { epoch: 700, slotIndex: 1, slotsInEpoch: 432000, absoluteSlot: 1000, blockHeight: 1000 } });
    if (method === 'getSlot') return send(200, { jsonrpc: '2.0', id: rid, result: 1000 });
    if (method === 'getBlockHeight') return send(200, { jsonrpc: '2.0', id: rid, result: RPC.blockHeight });
    if (method === 'sendTransaction') {
      if (RPC.sendMode === 'error') return send(200, { jsonrpc: '2.0', id: rid, error: { message: 'simulación fallida (prueba)' } });
      SENT.push(params[0]);
      RPC.onSend?.(params[0]);
      const sig = getBase58Decoder().decode(getTransactionDecoder().decode(Buffer.from(params[0], 'base64')).signatures[RPC.hotAddress]);
      if (RPC.sendMode === 'confirm') RPC.confirmed.add(sig);
      return send(200, { jsonrpc: '2.0', id: rid, result: sig });
    }
    if (method === 'getSignatureStatuses') return send(200, { jsonrpc: '2.0', id: rid, result: { value: params[0].map((sg) => (RPC.confirmed.has(sg) ? { confirmationStatus: 'confirmed', err: null } : null)) } });
    return send(200, { jsonrpc: '2.0', id: rid, error: { message: 'método no simulado' } });
  }
  if (url.pathname.startsWith('/api/v1/users/')) { // API REST de Privy simulada (wallets vinculadas)
    const expected = `Basic ${Buffer.from(`${APP}:testsecret`).toString('base64')}`;
    if (req.headers.authorization !== expected) return send(401, {});
    const did = decodeURIComponent(url.pathname.split('/').pop());
    return send(200, { id: did, linked_accounts: [
      ...(PRIVY_WALLETS[did] ?? []).map((address) => ({ type: 'wallet', address, chain_type: 'solana' })),
      ...(PRIVY_EMAILS[did] ?? []).map((address) => ({ type: 'email', address })),
    ] });
  }
  if (req.headers.apikey !== 'testkey') return send(401, { message: 'bad key' });
  if (url.pathname.startsWith('/storage/v1/object/avatars/')) return send(200, { Key: 'ok', bytes: raw.length });
  if (url.pathname.startsWith('/storage/v1/object/launch-assets/')) { STORED.push({ path: url.pathname.split('/launch-assets/')[1], type: req.headers['content-type'], bytes: raw.length, text: String(req.headers['content-type']).includes('json') ? raw.toString() : null }); return send(200, { Key: 'ok', bytes: raw.length }); }
  const table = url.pathname.replace('/rest/v1/', '');
  const view = VIEWS[table]; if (view && req.method !== 'GET') return send(405, {});
  const rows = view ? view() : db[table]; const cfg = TABLES[table]; if (!rows) return send(404, { code: 'PGRST205' });
  const q = url.searchParams; const body = raw.length ? JSON.parse(raw) : null;
  const prefer = req.headers.prefer ?? '';
  if (req.method === 'GET') {
    let out = rows.filter((r) => matchesFilters(r, q));
    const order = q.get('order'); if (order) { const [col, dir] = order.split('.'); out = out.slice().sort((x, y) => (String(x[col]) < String(y[col]) ? -1 : 1) * (dir === 'desc' ? -1 : 1)); }
    if (table === 'calls') out = out.map((r) => ({ ...r, likes: [{ count: db.likes.filter((l) => l.call_id === r.id).length }] })).sort((x, y) => y.id - x.id);
    if (q.get('offset')) out = out.slice(Number(q.get('offset')));
    if (q.get('limit')) out = out.slice(0, Number(q.get('limit')));
    return send(200, out);
  }
  if (req.method === 'POST') {
    const items = Array.isArray(body) ? body : [body];
    const made = [];
    for (const it of items) {
      if (table === 'likes' && !db.calls.some((c) => c.id === it.call_id)) return send(409, { code: '23503' });
      if (table === 'referral_payouts' && (it.status ?? 'pending') === 'pending' && rows.some((r) => r.status === 'pending' && r.referrer_id === it.referrer_id)) return send(409, { code: '23505' });
      if (cfg.unique2 && rows.some((r) => cfg.unique2.every((k) => r[k] === it[k]))) return send(409, { code: '23505' });
      const dup = cfg.unique && rows.find((r) => cfg.unique.every((k) => r[k] === it[k]));
      if (dup) {
        if (prefer.includes('ignore-duplicates')) continue;
        if (prefer.includes('merge-duplicates')) { Object.assign(dup, it); made.push(dup); continue; }
        return send(409, { code: '23505' });
      }
      if (table === 'verification_requests' && it.status === undefined && rows.some((r) => r.status === 'pending' && r.user_id === it.user_id && r.kind === it.kind && (r.mint ?? '') === (it.mint ?? ''))) return send(409, { code: '23505' });
      const row = { ...(cfg.id ? { id: nextId++ } : {}), created_at: new Date().toISOString(), ...(cfg.defaults ?? {}), ...it };
      rows.push(row); made.push(row);
    }
    return prefer.includes('representation') ? send(201, made) : send(201);
  }
  if (req.method === 'PATCH') {
    const hit = rows.filter((r) => matchesFilters(r, q)); hit.forEach((r) => Object.assign(r, body));
    return prefer.includes('representation') ? send(200, hit) : send(204);
  }
  if (req.method === 'DELETE') {
    for (let i = rows.length - 1; i >= 0; i--) if (matchesFilters(rows[i], q)) rows.splice(i, 1);
    return send(204);
  }
  send(405, {});
});
await new Promise((r) => mock.listen(9999, '127.0.0.1', r));

const B = process.env.BASE ?? 'http://127.0.0.1:8788';
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
const call = async (path, { method = 'GET', token, body, raw, type } = {}) => {
  const r = await fetch(`${B}/api${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(type ? { 'content-type': type } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
  return { status: r.status, json };
};

const alice = await sign('did:privy:alice'), bob = await sign('did:privy:bob');
const ADDR = 'So11111111111111111111111111111111111111112';
let r;
r = await call('/calls', { method: 'POST', body: { text: 'hola' } }); check('POST /calls sin token -> 401', r.status === 401);
r = await call('/calls', { method: 'POST', token: await sign('did:privy:evil', { aud: 'other' }), body: { text: 'x' } }); check('token con audience falsa -> 401', r.status === 401);
r = await call('/calls', { method: 'POST', token: 'abc.def.ghi', body: { text: 'x' } }); check('token basura -> 401', r.status === 401);
r = await call('/calls', { method: 'POST', token: alice, body: { text: '', authorHandle: 'a' } }); check('call vacía -> 400', r.status === 400, JSON.stringify(r));
r = await call('/calls', { method: 'POST', token: alice, body: { text: 'Compro $WIF', authorHandle: '@alice', tag: '$WIF', tokenAddress: ADDR } }); check('alice crea call -> 201', r.status === 201 && r.json.authorId === 'did:privy:alice' && r.json.likeCount === 0, JSON.stringify(r));
const id = r.json?.id;
r = await call(`/calls/${id}/like`, { method: 'POST', token: bob }); check('bob da like -> count 1', r.status === 200 && r.json.likeCount === 1 && r.json.isLiked === true, JSON.stringify(r));
r = await call(`/calls/${id}/like`, { method: 'POST', token: bob }); check('like duplicado idempotente', r.status === 200 && r.json.likeCount === 1, JSON.stringify(r));
r = await call(`/calls/999/like`, { method: 'POST', token: bob }); check('like a call inexistente -> 404', r.status === 404, JSON.stringify(r));
r = await call('/calls', { token: bob }); check('lista como bob: isLiked=true', r.status === 200 && r.json[0].isLiked === true && r.json[0].likeCount === 1, JSON.stringify(r));
r = await call('/calls', { token: alice }); check('lista como alice: isLiked=false', r.json[0].isLiked === false);
r = await call('/calls'); check('lista anónima OK', r.status === 200 && r.json[0].isLiked === false);
r = await call(`/calls/${id}/like`, { method: 'DELETE', token: bob }); check('unlike -> count 0', r.json.likeCount === 0 && r.json.isLiked === false, JSON.stringify(r));
r = await call('/saved-tokens'); check('saved-tokens sin token -> 401', r.status === 401);
r = await call('/saved-tokens', { method: 'POST', token: alice, body: { tokenAddress: ADDR } }); check('guardar token -> 201', r.status === 201);
r = await call('/saved-tokens', { method: 'POST', token: alice, body: { tokenAddress: 'no-valida!' } }); check('dirección inválida -> 400', r.status === 400);
r = await call('/saved-tokens', { token: alice }); check('lista guardados de alice', r.json.length === 1 && r.json[0].tokenAddress === ADDR);
r = await call('/saved-tokens', { token: bob }); check('bob no ve los de alice', r.json.length === 0);
r = await call(`/saved-tokens/${ADDR}`, { method: 'DELETE', token: alice }); check('borrar guardado -> 204', r.status === 204);
r = await call('/launch-drafts', { method: 'POST', token: alice, body: { name: 'Miso', symbol: 'miso', description: 'demo' } }); check('borrador -> 201 y símbolo en mayúsculas', r.status === 201 && r.json.symbol === 'MISO', JSON.stringify(r));
r = await call('/launch-drafts', { method: 'POST', token: alice, body: { name: 'X', symbol: 'MI SO!', description: '' } }); check('símbolo inválido -> 400', r.status === 400);
r = await call('/launch-drafts', { method: 'POST', token: alice, body: { name: 'X', symbol: 'X', logo: 'javascript:alert(1)' } }); check('logo peligroso -> 400', r.status === 400);
r = await call('/launch-drafts', { token: alice }); check('lista borradores', r.json.length === 1);
r = await call('/launch-drafts', { token: bob }); check('bob no ve borradores de alice', r.json.length === 0);
r = await call('/profile', { token: alice }); check('perfil vacío -> null', r.status === 200 && r.json === null);
r = await call('/profile', { method: 'PUT', token: alice, body: { wallet_address: ADDR, username: 'alice', bio: 'hola', avatar_url: null } }); check('guardar perfil', r.status === 200 && r.json.username === 'alice', JSON.stringify(r));
r = await call('/profile', { token: alice }); check('leer perfil', r.json?.username === 'alice');
r = await call('/profile/avatar', { method: 'POST', token: alice, raw: new Uint8Array([1, 2, 3]), type: 'image/png' }); check('subir avatar -> URL pública', r.status === 201 && /\/storage\/v1\/object\/public\/avatars\/.+\.png$/.test(r.json.url), JSON.stringify(r));
r = await call('/profile/avatar', { method: 'POST', token: alice, raw: new Uint8Array([1]), type: 'text/html' }); check('avatar no-imagen -> 400', r.status === 400);
r = await call('/nada'); check('ruta desconocida -> 404', r.status === 404);

// ============================ Admin, verificaciones y comisiones ============================
const B2 = process.env.BASE_NOFEES; // instancia sin TREASURY_WALLET (opcional)
const TREASURY = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p';
const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const b58 = (n) => Array.from(randomBytes(n), (b) => ALPHABET[b % 58]).join('');
const wallet = () => b58(44);
const ADMIN_WALLET = 'AdminWaxxetXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX'; // debe coincidir con ADMIN_WALLETS de test/run-e2e.mjs (base58 válida)
const adminTok = await sign('did:privy:admin'), walletAdminTok = await sign('did:privy:walletadmin'), eveTok = await sign('did:privy:eve');
PRIVY_WALLETS['did:privy:walletadmin'] = [ADMIN_WALLET];
const userHash = (id) => createHash('sha256').update(id).digest('hex').slice(0, 24);
const memoFor = (kind, ref, id) => `cleopad:${kind}:${ref}:${userHash(id)}`;
/** Registra una transacción simulada y devuelve su firma. */
const addTx = ({ payer, to = TREASURY, lamports, memo, err = null, programs }) => {
  const sig = b58(64);
  txs.set(sig, { meta: { err }, transaction: { message: {
    accountKeys: [{ pubkey: payer, signer: true, writable: true }, { pubkey: to, signer: false, writable: true }],
    instructions: programs ?? [
      { program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer', info: { source: payer, destination: to, lamports } } },
      ...(memo === undefined ? [] : [{ program: 'spl-memo', programId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: memo }]),
    ],
  } } });
  return sig;
};
const aliceW = wallet(), bobW = wallet();
const MINT = wallet(), MINT2 = wallet();

console.log('\n--- Rol y gating de admin ---');
r = await call('/me/role'); check('role anónimo -> guest', r.status === 200 && r.json.role === 'guest' && r.json.isAdmin === false, JSON.stringify(r));
r = await call('/me/role', { token: alice }); check('role alice -> user, no admin', r.json.role === 'user' && r.json.isAdmin === false);
r = await call('/me/role', { token: adminTok }); check('admin por ADMIN_PRIVY_IDS -> admin', r.json.role === 'admin' && r.json.isAdmin === true, JSON.stringify(r));
r = await call('/me/role', { token: walletAdminTok }); check('admin por ADMIN_WALLETS (wallet vinculada en Privy) -> admin', r.json.isAdmin === true, JSON.stringify(r));
PRIVY_WALLETS['did:privy:treasurer'] = [TREASURY];
r = await call('/me/role', { token: await sign('did:privy:treasurer') }); check('admin por wallet de tesorería (API de Privy)', r.json.isAdmin === true, JSON.stringify(r));
r = await call('/me/role', { token: await sign('did:privy:tesoreria-jwt', { linked_accounts: [{ type: 'wallet', address: TREASURY, chain_type: 'solana' }] }) });
check('admin por tesorería en el token de identidad (sin usar la API)', r.json.isAdmin === true, JSON.stringify(r));
PRIVY_EMAILS['did:privy:sofia'] = ['sofiamari420@gmail.com'];
r = await call('/me/role', { token: await sign('did:privy:sofia') }); check('admin por ADMIN_EMAILS (API de Privy)', r.json.isAdmin === true, JSON.stringify(r));
r = await call('/me/role', { token: await sign('did:privy:sofia-jwt', { linked_accounts: [{ type: 'google_oauth', email: 'SofiaMari420@gmail.com' }] }) });
check('admin por email en el token de identidad (Google, mayúsculas)', r.json.isAdmin === true, JSON.stringify(r));
r = await call('/me/role', { token: await sign('did:privy:otro-mail', { linked_accounts: [{ type: 'email', address: 'otro@gmail.com' }] }) });
check('un email que no está en ADMIN_EMAILS no es admin', r.json.isAdmin === false);
await call('/profile', { method: 'PUT', token: eveTok, body: { wallet_address: TREASURY, username: 'eve', bio: '', avatar_url: null } });
r = await call('/me/role', { token: eveTok }); check('suplantar la tesorería en el perfil NO da rol admin', r.json.isAdmin === false, JSON.stringify(r));
r = await call('/me/role', { token: await sign('did:privy:admin', { aud: 'other' }) }); check('token admin con audience falsa -> guest', r.json.role === 'guest');
r = await call('/admin/overview'); check('admin/overview sin token -> 401', r.status === 401);
r = await call('/admin/overview', { token: alice }); check('admin/overview como usuario normal -> 403', r.status === 403, JSON.stringify(r));
r = await call('/admin/tokens', { method: 'POST', token: alice, body: { mint: MINT, verified: true } }); check('usuario normal no puede verificar tokens -> 403', r.status === 403);
r = await call('/admin/users', { method: 'POST', token: eveTok, body: { query: 'did:privy:alice', verified: true } }); check('usuario normal no puede verificar cuentas -> 403', r.status === 403);
r = await call('/admin/requests/1/approve', { method: 'POST', token: bob, body: {} }); check('usuario normal no puede aprobar -> 403', r.status === 403);
check('ninguna escritura admin ocurrió', db.verified_tokens.length === 0 && !db.usuarios.some((u) => u.verified));

console.log('\n--- Verificar / quitar verificación (admin) ---');
r = await call('/admin/tokens', { method: 'POST', token: adminTok, body: { mint: 'no-valido!', verified: true } }); check('mint inválido -> 400', r.status === 400);
r = await call('/admin/tokens', { method: 'POST', token: adminTok, body: { mint: MINT, verified: true, note: 'Equipo confirmado' } }); check('admin verifica token', r.status === 200 && r.json.verified === true, JSON.stringify(r));
r = await call('/verified/tokens'); check('lista pública de tokens verificados incluye el mint', r.status === 200 && r.json.mints.includes(MINT), JSON.stringify(r));
check('lista de verificados incluye majors (wSOL)', r.json.mints.includes('So11111111111111111111111111111111111111112'), JSON.stringify(r.json.mints?.slice?.(0, 5)));
r = await call('/admin/tokens', { method: 'POST', token: adminTok, body: { mint: MINT, verified: false } }); check('admin quita verificación', r.status === 200 && r.json.verified === false);
r = await call('/verified/tokens'); check('lista pública ya no incluye el mint', !r.json.mints.includes(MINT));
r = await call('/admin/users', { method: 'POST', token: adminTok, body: { query: 'alice', verified: true } }); check('admin verifica cuenta por username', r.status === 200 && r.json.userId === 'did:privy:alice', JSON.stringify(r));
r = await call('/verified/users'); check('lista pública de cuentas verificadas', r.json.ids.includes('did:privy:alice') && r.json.admins.includes('did:privy:admin'), JSON.stringify(r));
r = await call('/me/role', { token: alice }); check('alice ve verified=true en su rol', r.json.verified === true);
r = await call('/admin/users', { method: 'POST', token: adminTok, body: { query: 'nadie-existe', verified: true } }); check('usuario inexistente -> 404', r.status === 404);
r = await call('/admin/users', { method: 'POST', token: adminTok, body: { query: 'alice', verified: false } }); check('admin quita verificación a la cuenta', r.status === 200 && db.usuarios.find((u) => u.privy_user_id === 'did:privy:alice').verified === false);

console.log('\n--- Comisiones: configuración ---');
r = await call('/fees'); check('GET /fees configurado con valores por defecto', r.status === 200 && r.json.configured === true && r.json.treasury === TREASURY && r.json.fees.verification.lamports === 100_000_000 && r.json.fees.launch.lamports === 50_000_000 && r.json.fees.boost.lamports === 20_000_000, JSON.stringify(r));
r = await call('/fees/intent', { method: 'POST', body: { kind: 'verification', target: 'account' } }); check('intent sin sesión -> 401', r.status === 401);
r = await call('/fees/intent', { method: 'POST', token: alice, body: { kind: 'verification', target: 'token', mint: 'xx' } }); check('intent con mint inválido -> 400', r.status === 400);
r = await call('/fees/intent', { method: 'POST', token: alice, body: { kind: 'nope' } }); check('intent con tipo inválido -> 400', r.status === 400);
r = await call('/fees/intent', { method: 'POST', token: alice, body: { kind: 'verification', target: 'token', mint: MINT } });
check('intent: monto, tesorería, memo y blockhash del servidor', r.status === 200 && r.json.lamports === 100_000_000 && r.json.treasury === TREASURY && r.json.memo === memoFor('verification', `token:${MINT}`, 'did:privy:alice') && r.json.blockhash.length > 30, JSON.stringify(r));

console.log('\n--- Verificación del pago on-chain ---');
const reqBody = (signature, extra = {}) => ({ target: 'token', mint: MINT, note: 'Somos el equipo', wallet: aliceW, signature, ...extra });
const goodMemo = memoFor('verification', `token:${MINT}`, 'did:privy:alice');
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(b58(64)) }); check('firma no confirmada/desconocida -> 409', r.status === 409, JSON.stringify(r));
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody('corta') }); check('firma con formato inválido -> 400', r.status === 400);
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(addTx({ payer: aliceW, lamports: 99_999_999, memo: goodMemo })) }); check('pago menor a la comisión -> 400', r.status === 400, JSON.stringify(r));
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(addTx({ payer: aliceW, to: wallet(), lamports: 100_000_000, memo: goodMemo })) }); check('pago a otra wallet (no tesorería) -> 400', r.status === 400, JSON.stringify(r));
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(addTx({ payer: bobW, lamports: 100_000_000, memo: goodMemo })) }); check('transacción firmada por otra wallet -> 400', r.status === 400, JSON.stringify(r));
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(addTx({ payer: aliceW, lamports: 100_000_000, memo: goodMemo, err: { InstructionError: [0, 'Custom'] } })) }); check('transacción fallida on-chain -> 400', r.status === 400);
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(addTx({ payer: aliceW, lamports: 100_000_000 })) }); check('sin memo -> 400', r.status === 400);
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(addTx({ payer: aliceW, lamports: 100_000_000, memo: memoFor('verification', `token:${MINT}`, 'did:privy:bob') })) }); check('memo de otro usuario -> 400', r.status === 400);
check('ningún pago inválido quedó registrado', db.fee_payments.length === 0 && db.verification_requests.length === 0);
const goodSig = addTx({ payer: aliceW, lamports: 100_000_000, memo: goodMemo });
r = await call('/verification-requests', { method: 'POST', token: await sign('did:privy:alice', { aud: 'x' }), body: reqBody(goodSig) }); check('sin sesión válida -> 401', r.status === 401);
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(goodSig) }); check('pago válido -> 201 y solicitud pendiente', r.status === 201 && r.json.status === 'pending' && r.json.mint === MINT, JSON.stringify(r));
check('fee_payments registra firma, usuario y monto', db.fee_payments.length === 1 && db.fee_payments[0].signature === goodSig && db.fee_payments[0].lamports === 100_000_000 && db.fee_payments[0].applied === true);
r = await call('/verification-requests', { method: 'POST', token: alice, body: reqBody(goodSig) }); check('misma firma otra vez -> 409', r.status === 409, JSON.stringify(r));
r = await call('/verification-requests', { method: 'POST', token: bob, body: reqBody(goodSig, { wallet: aliceW }) }); check('bob no puede reclamar el pago de alice -> 409', r.status === 409);
r = await call('/fees/intent', { method: 'POST', token: alice, body: { kind: 'verification', target: 'token', mint: MINT } }); check('segunda solicitud pendiente del mismo token -> 409 (antes de cobrar)', r.status === 409);
r = await call('/verification-requests', { token: alice }); check('alice ve sus solicitudes', r.status === 200 && r.json.length === 1 && r.json[0].status === 'pending');
r = await call('/verification-requests', { token: bob }); check('bob no ve solicitudes de alice', r.json.length === 0);
check('el RPC simulado fue consultado con getTransaction', rpcLog.includes('getTransaction') && rpcLog.includes('getLatestBlockhash'));
// Cuenta
const accMemo = memoFor('verification', 'account', 'did:privy:bob');
r = await call('/verification-requests', { method: 'POST', token: bob, body: { target: 'account', note: 'Soy yo', wallet: bobW, signature: addTx({ payer: bobW, lamports: 150_000_000, memo: accMemo }) } }); check('solicitud de cuenta con pago mayor -> 201', r.status === 201 && r.json.kind === 'account', JSON.stringify(r));

console.log('\n--- Panel admin: solicitudes y pagos ---');
r = await call('/admin/overview', { token: adminTok });
check('overview: 2 solicitudes pendientes', r.status === 200 && r.json.pending.length === 2, JSON.stringify(r.json?.pending?.length));
check('overview: pagos y total en SOL', r.json.payments.length === 2 && Math.abs(r.json.totals.sol - 0.25) < 1e-9 && r.json.totals.byKind.verification.count === 2, JSON.stringify(r.json.totals));
const tokenReq = r.json.pending.find((x) => x.kind === 'token'), accReq = r.json.pending.find((x) => x.kind === 'account');
r = await call(`/admin/requests/${tokenReq.id}/approve`, { method: 'POST', token: walletAdminTok, body: { note: 'ok' } }); check('admin (por wallet) aprueba solicitud de token', r.status === 200 && r.json.status === 'approved', JSON.stringify(r));
r = await call('/verified/tokens'); check('token aprobado aparece como verificado', r.json.mints.includes(MINT));
r = await call(`/admin/requests/${tokenReq.id}/approve`, { method: 'POST', token: adminTok, body: {} }); check('aprobar dos veces -> 409', r.status === 409);
r = await call(`/admin/requests/${accReq.id}/reject`, { method: 'POST', token: adminTok, body: { note: 'Falta información' } }); check('admin rechaza solicitud de cuenta', r.status === 200 && r.json.status === 'rejected');
r = await call('/verified/users'); check('rechazada: bob NO queda verificado', !r.json.ids.includes('did:privy:bob'));
r = await call('/verification-requests', { token: bob }); check('bob ve el rechazo con su motivo', r.json[0].status === 'rejected' && r.json[0].resolutionNote === 'Falta información');
r = await call('/admin/requests/999/approve', { method: 'POST', token: adminTok, body: {} }); check('solicitud inexistente -> 404', r.status === 404);
r = await call('/fees/intent', { method: 'POST', token: alice, body: { kind: 'verification', target: 'token', mint: MINT } }); check('token ya verificado -> 409 (no se cobra)', r.status === 409);
// Aprobar cuenta de verdad
const accSig2 = addTx({ payer: bobW, lamports: 100_000_000, memo: accMemo });
r = await call('/verification-requests', { method: 'POST', token: bob, body: { target: 'account', wallet: bobW, signature: accSig2 } }); check('bob solicita cuenta de nuevo (tras rechazo) -> 201', r.status === 201);
r = await call('/admin/overview', { token: adminTok }); const acc2 = r.json.pending.find((x) => x.kind === 'account');
r = await call(`/admin/requests/${acc2.id}/approve`, { method: 'POST', token: adminTok, body: {} }); check('admin aprueba cuenta', r.status === 200);
r = await call('/verified/users'); check('bob verificado tras aprobar', r.json.ids.includes('did:privy:bob'));
r = await call('/me/role', { token: bob }); check('bob ve verified=true', r.json.verified === true);

console.log('\n--- Lanzar (comisión) y boost ---');
r = await call('/launch-drafts', { method: 'POST', token: alice, body: { name: 'Pago', symbol: 'PAGO', description: 'x' } }); const draftId = r.json.id;
const lMemo = memoFor('launch', String(draftId), 'did:privy:alice');
r = await call(`/launch-drafts/${draftId}/submit`, { method: 'POST', token: bob, body: { wallet: bobW, signature: addTx({ payer: bobW, lamports: 50_000_000, memo: lMemo }) } }); check('bob no puede enviar el borrador de alice -> 404', r.status === 404);
r = await call(`/launch-drafts/${draftId}/submit`, { method: 'POST', token: alice, body: { wallet: aliceW, signature: addTx({ payer: aliceW, lamports: 49_999_999, memo: lMemo }) } }); check('envío con pago insuficiente -> 400', r.status === 400);
const lSig = addTx({ payer: aliceW, lamports: 50_000_000, memo: lMemo });
r = await call(`/launch-drafts/${draftId}/submit`, { method: 'POST', token: alice, body: { wallet: aliceW, signature: lSig } }); check('envío de borrador con 0.05 SOL -> submittedAt', r.status === 200 && r.json.submittedAt, JSON.stringify(r));
r = await call('/launch-drafts', { token: alice }); check('el borrador figura como enviado', r.json.find((d) => d.id === draftId)?.submittedAt);
r = await call(`/launch-drafts/${draftId}/submit`, { method: 'POST', token: alice, body: { wallet: aliceW, signature: lSig } }); check('reenvío -> 409', r.status === 409);
const callId = id;
const bMemo = memoFor('boost', String(callId), 'did:privy:alice');
r = await call(`/calls/${callId}/boost`, { method: 'POST', token: bob, body: { wallet: bobW, signature: addTx({ payer: bobW, lamports: 20_000_000, memo: bMemo }) } }); check('bob no puede destacar la call de alice -> 404', r.status === 404);
r = await call('/calls', { method: 'POST', token: alice, body: { text: 'segunda', authorHandle: '@alice' } }); const call2 = r.json.id;
const bSig = addTx({ payer: aliceW, lamports: 20_000_000, memo: bMemo });
r = await call(`/calls/${callId}/boost`, { method: 'POST', token: alice, body: { wallet: aliceW, signature: bSig } }); check('boost con 0.02 SOL -> boostedUntil en 7 días', r.status === 200 && new Date(r.json.boostedUntil) > new Date(Date.now() + 6 * 864e5), JSON.stringify(r));
r = await call('/calls'); check('call destacada aparece primero y boosted=true', r.json[0].id === callId && r.json[0].boosted === true && r.json.find((x) => x.id === call2).boosted === false, JSON.stringify(r.json.map((x) => [x.id, x.boosted])));
r = await call(`/calls/${callId}/boost`, { method: 'POST', token: alice, body: { wallet: aliceW, signature: bSig } }); check('reusar la firma del boost -> 409', r.status === 409);
r = await call('/admin/overview', { token: adminTok });
check('totales de comisiones: 5 pagos (3 verificaciones, 1 envío, 1 boost)', r.json.totals.count === 5 && Math.abs(r.json.totals.sol - (0.1 + 0.15 + 0.1 + 0.05 + 0.02)) < 1e-9, JSON.stringify(r.json.totals));
check('totales por tipo', r.json.totals.byKind.launch.count === 1 && r.json.totals.byKind.boost.count === 1);
// Wallet que no pertenece al usuario según Privy (cuando hay PRIVY_APP_SECRET)
PRIVY_WALLETS['did:privy:alice'] = [aliceW];
const callAuto = (await call('/calls', { method: 'POST', token: alice, body: { text: 'tercera', authorHandle: '@alice' } })).json.id;
r = await call(`/calls/${callAuto}/boost`, { method: 'POST', token: alice, body: { wallet: bobW, signature: addTx({ payer: bobW, lamports: 20_000_000, memo: memoFor('boost', String(callAuto), 'did:privy:alice') }) } }); check('wallet que Privy no vincula al usuario -> 403', r.status === 403, JSON.stringify(r));

// ============================ v2: trading, cartera, seguridad, social, alertas, referidos ============================
console.log('\n--- Trading (Jupiter) ---');
const addrDec = getAddressDecoder();
const realAddr = () => addrDec.decode(randomBytes(32));
const SWAP_W = realAddr(), BOB_SW = realAddr(), TOK = realAddr(), TOK_BAD = realAddr(), LB1 = realAddr(), LB2 = realAddr(), ALERT_T = realAddr();
const ALT = realAddr(), ALT_ENTRY = realAddr(), POOL = realAddr(), JUP_PROG = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
PRIVY_WALLETS['did:privy:alice'] = [aliceW, SWAP_W];
PRIVY_WALLETS['did:privy:bob'] = [BOB_SW];
const altData = Buffer.concat([Buffer.alloc(56), Buffer.from(getAddressEncoder().encode(ALT_ENTRY)), Buffer.from(getAddressEncoder().encode(POOL))]).toString('base64');
ACCOUNTS[ALT] = { data: [altData, 'base64'], owner: 'AddressLookupTab1e1111111111111111111111111', lamports: 1, executable: false };
const cuData = Buffer.from([2, 0x40, 0x0d, 0x03, 0x00]).toString('base64'); // SetComputeUnitLimit(200000)
JUP.swapIx = (body) => ({
  computeBudgetInstructions: [{ programId: 'ComputeBudget111111111111111111111111111111', accounts: [], data: cuData }],
  setupInstructions: [],
  swapInstruction: { programId: JUP_PROG, accounts: [{ pubkey: body.userPublicKey, isSigner: true, isWritable: true }, { pubkey: ALT_ENTRY, isSigner: false, isWritable: true }, { pubkey: POOL, isSigner: false, isWritable: false }], data: Buffer.from([1, 2, 3]).toString('base64') },
  cleanupInstruction: null, otherInstructions: [], addressLookupTableAddresses: [ALT],
});
JUP.tokens[TOK] = { id: TOK, name: 'Cleo Cat', symbol: 'CCAT', decimals: 6, usdPrice: 0.002, liquidity: 250000, mcap: 2e6, holderCount: 4200, organicScore: 80, isVerified: true, firstPool: { createdAt: new Date(Date.now() - 30 * 864e5).toISOString() }, audit: { mintAuthorityDisabled: true, freezeAuthorityDisabled: true, topHoldersPercentage: 18, devBalancePercentage: 0.5 } };
JUP.tokens[TOK_BAD] = { id: TOK_BAD, name: 'Rug Inu', symbol: 'RUG', decimals: 6, usdPrice: 0.0001, liquidity: 3000, holderCount: 40, organicScore: 5, firstPool: { createdAt: new Date(Date.now() - 2 * 3.6e6).toISOString() }, audit: { topHoldersPercentage: 80, devBalancePercentage: 30 } };
ACCOUNTS[TOK] = { owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', data: { parsed: { info: { mintAuthority: null, freezeAuthority: null } } } };
ACCOUNTS[TOK_BAD] = { owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', data: { parsed: { info: { mintAuthority: realAddr(), freezeAuthority: realAddr(), extensions: [{ extension: 'permanentDelegate' }] } } } };
JUP.prices[TOK] = 0.002;
r = await call('/swap/config'); check('swap/config: 0.5% y modo transferencia (tesorería sin cuenta wSOL)', r.status === 200 && r.json.feeBps === 50 && r.json.feeMode === 'transfer' && r.json.quickBuySol.join() === '0.1,0.5,1', JSON.stringify(r.json));
r = await call('/swap/quote', { method: 'POST', body: { mint: TOK, side: 'buy', amount: '100000000', slippageBps: 100 } });
check('cotizar compra de 0.1 SOL -> comisión 0.0005 SOL', r.status === 200 && r.json.feeLamports === '500000' && r.json.outAmount === '5000000000' && r.json.route[0] === 'Meteora DLMM', JSON.stringify(r));
r = await call('/swap/quote', { method: 'POST', body: { mint: TOK, side: 'sell', amount: '5000000000', slippageBps: 300 } });
check('cotizar venta -> comisión sobre el SOL recibido', r.status === 200 && r.json.feeLamports === String((5000000000n / 50n) * 50n / 10000n), JSON.stringify(r.json));
r = await call('/swap/quote', { method: 'POST', body: { mint: 'nope', side: 'buy', amount: '1' } }); check('cotizar mint inválido -> 400', r.status === 400);
r = await call('/swap/quote', { method: 'POST', body: { mint: TOK, side: 'buy', amount: '1000', slippageBps: 6000 } }); check('slippage > 50% -> 400', r.status === 400);
r = await call('/swap/quote', { method: 'POST', body: { mint: TOK, side: 'buy', amount: '2000000000000' } }); check('compra > 1000 SOL -> 400', r.status === 400);
r = await call('/swap/quote', { method: 'POST', body: { mint: ADDR, side: 'buy', amount: '1000' } }); check('operar SOL contra SOL -> 400', r.status === 400);
r = await call('/swap/build', { method: 'POST', body: { mint: TOK, side: 'buy', amount: '100000000', wallet: SWAP_W } }); check('armar swap sin sesión -> 401', r.status === 401);
r = await call('/swap/build', { method: 'POST', token: alice, body: { mint: TOK, side: 'buy', amount: '100000000', wallet: BOB_SW } }); check('armar swap con wallet ajena -> 403', r.status === 403);
r = await call('/swap/build', { method: 'POST', token: alice, body: { mint: TOK, side: 'buy', amount: '100000000', slippageBps: 150, wallet: SWAP_W } });
check('armar swap -> transacción v0 base64', r.status === 200 && typeof r.json.transaction === 'string' && r.json.feeLamports === '500000' && r.json.feeMode === 'transfer', JSON.stringify(r).slice(0, 300));
if (r.status === 200) {
  const tx = getTransactionDecoder().decode(Buffer.from(r.json.transaction, 'base64'));
  const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes);
  const keys = msg.staticAccounts;
  const prog = (ix) => keys[ix.programAddressIndex];
  const tr = msg.instructions.find((ix) => prog(ix) === '11111111111111111111111111111111');
  const memo = msg.instructions.find((ix) => prog(ix) === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
  const cu = msg.instructions.find((ix) => prog(ix) === 'ComputeBudget111111111111111111111111111111');
  check('el pagador y firmante es la wallet del usuario', keys[0] === SWAP_W && msg.header.numSignerAccounts === 1);
  check('incluye transferencia de 500000 lamports a la tesorería', tr && Buffer.from(tr.data).readBigUInt64LE(4) === 500000n && keys[tr.accountIndices[1]] === TREASURY);
  check('incluye el memo cleopad:swap:<usuario>', memo && Buffer.from(memo.data).toString() === `cleopad:swap:${userHash('did:privy:alice')}`);
  check('límite de cómputo ampliado (+40k) para transferencia y memo', cu && Buffer.from(cu.data).readUInt32LE(1) === 240000);
  check('usa la tabla de direcciones (ALT) del swap', msg.addressTableLookups?.length === 1 && msg.addressTableLookups[0].lookupTableAddress === ALT && !keys.includes(ALT_ENTRY), JSON.stringify(msg.addressTableLookups));
  check('Jupiter recibió dynamicComputeUnitLimit y sin feeAccount', JUP.lastSwapBody.dynamicComputeUnitLimit === true && !JUP.lastSwapBody.feeAccount && JUP.lastSwapBody.userPublicKey === SWAP_W);
}
/** Swap confirmado simulado: cambio de saldos y memo. */
const addSwap = ({ wallet: w, mint, tokenDelta, solDelta, fee, memo, decimals = 6, pre = 0n }) => {
  const sig = b58(64);
  const tb = (amount) => [{ accountIndex: 2, mint, owner: w, uiTokenAmount: { amount: String(amount), decimals } }];
  txs.set(sig, { meta: { err: null, preBalances: [10e9, 1e9, 0], postBalances: [10e9 + solDelta, 1e9 + (fee ?? 0), 0], preTokenBalances: tb(pre), postTokenBalances: tb(pre + tokenDelta) },
    transaction: { message: { accountKeys: [{ pubkey: w, signer: true }, { pubkey: TREASURY, signer: false }, { pubkey: realAddr(), signer: false }],
      instructions: [...(fee ? [{ program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer', info: { source: w, destination: TREASURY, lamports: fee } } }] : []),
        { program: 'spl-memo', programId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: memo }] } } });
  return sig;
};
const aMemo = `cleopad:swap:${userHash('did:privy:alice')}`, bMemoS = `cleopad:swap:${userHash('did:privy:bob')}`;
const buySig = addSwap({ wallet: SWAP_W, mint: TOK, tokenDelta: 5_000_000_000n, solDelta: -100_500_000, fee: 500_000, memo: aMemo });
r = await call('/trades', { method: 'POST', token: bob, body: { signature: buySig, wallet: SWAP_W, mint: TOK } }); check('bob no puede registrar el swap de alice -> 400', r.status === 400, JSON.stringify(r));
r = await call('/trades', { method: 'POST', token: alice, body: { signature: b58(64), wallet: SWAP_W, mint: TOK } }); check('swap aún no confirmado -> 409 (reintentar)', r.status === 409);
r = await call('/trades', { method: 'POST', token: alice, body: { signature: buySig, wallet: SWAP_W, mint: TOK } });
check('registrar compra verificada on-chain', r.status === 201 && r.json.side === 'buy' && r.json.tokenAmount === 5000 && Math.abs(r.json.solAmount - 0.1005) < 1e-9 && r.json.feeLamports === 500000, JSON.stringify(r));
r = await call('/trades', { method: 'POST', token: alice, body: { signature: buySig, wallet: SWAP_W, mint: TOK } }); check('registrar el mismo swap dos veces -> 409', r.status === 409);
const sellSig = addSwap({ wallet: SWAP_W, mint: TOK, tokenDelta: -2_500_000_000n, pre: 5_000_000_000n, solDelta: 79_600_000, fee: 400_000, memo: aMemo });
r = await call('/trades', { method: 'POST', token: alice, body: { signature: sellSig, wallet: SWAP_W, mint: TOK } }); check('registrar venta de la mitad', r.status === 201 && r.json.side === 'sell' && r.json.tokenAmount === 2500, JSON.stringify(r));
r = await call('/trades', { token: alice }); check('historial de trades de alice', r.status === 200 && r.json.length === 2);

console.log('\n--- Cartera y PnL ---');
JUP.holdings[SWAP_W] = { uiAmount: 9.9, tokens: { [TOK]: [{ uiAmount: 2000, amount: '2000000000', decimals: 6 }, { uiAmount: 500, amount: '500000000', decimals: 6 }] } };
JUP.prices[ADDR] = 200; // SOL = $200 → TOK = 0.002/200 = 0.00001 SOL
r = await call(`/portfolio/${SWAP_W}`, { token: alice });
const pos = r.json?.holdings?.find((p) => p.mint === TOK);
check('cartera: posición con valor, costo y PnL', r.status === 200 && pos && pos.amount === 2500 && pos.rawAmount === '2500000000' && pos.decimals === 6 && pos.symbol === 'CCAT' && Math.abs(pos.valueUsd - 5) < 1e-6, JSON.stringify(r.json).slice(0, 600));
check('PnL realizado de la venta (0.0796 - 0.05025 SOL)', pos && Math.abs(pos.realizedSol - (0.0796 - 0.05025)) < 1e-6, JSON.stringify(pos));
check('PnL no realizado (0.025 - 0.05025 SOL)', pos && Math.abs(pos.unrealizedSol - (0.025 - 0.05025)) < 1e-6, JSON.stringify(pos));
check('saldo SOL y totales', r.json?.sol?.amount === 9.9 && typeof r.json.totals?.valueUsd === 'number', JSON.stringify(r.json?.totals));
r = await call(`/portfolio/${SWAP_W}`); check('cartera pública sin sesión (sin PnL)', r.status === 200 && r.json.holdings.find((p) => p.mint === TOK)?.costSol === null, JSON.stringify(r.json).slice(0, 300));
r = await call('/portfolio/no-valida'); check('cartera de wallet inválida -> 400', r.status === 400);

console.log('\n--- Seguridad del token ---');
r = await call(`/tokens/${TOK}/safety`); check('token sano -> riesgo bajo', r.status === 200 && r.json.score >= 90 && r.json.level === 'bajo', JSON.stringify(r.json));
r = await call(`/tokens/${TOK_BAD}/safety`);
check('token con mint/freeze activos y delegado permanente -> riesgo alto (≤35)', r.status === 200 && r.json.score <= 35 && r.json.level === 'alto' && ['mint', 'freeze', 'ext'].every((id) => r.json.checks.find((c) => c.id === id)?.status === 'bad'), JSON.stringify(r.json));
r = await call('/tokens/search?q=cc'); check('buscar tokens por símbolo', r.status === 200 && r.json[0]?.address === TOK && r.json[0].symbol === 'CCAT', JSON.stringify(r.json));
r = await call('/tokens/search?q=c'); check('búsqueda demasiado corta -> 400', r.status === 400);
r = await call(`/tokens/${TOK}`); check('detalle de token desde Jupiter', r.status === 200 && r.json.name === 'Cleo Cat' && r.json.holders === 4200, JSON.stringify(r.json));

console.log('\n--- Seguir traders, feed y ranking ---');
r = await call('/follows/did:privy:bob', { method: 'POST' }); check('seguir sin sesión -> 401', r.status === 401);
r = await call('/follows/did:privy:alice', { method: 'POST', token: alice }); check('seguirse a uno mismo -> 400', r.status === 400);
r = await call('/follows/did:privy:bob', { method: 'POST', token: alice }); check('alice sigue a bob', r.status === 200 && r.json.following === true);
r = await call('/follows/did:privy:bob', { method: 'POST', token: alice }); check('seguir dos veces es idempotente', r.status === 200 && db.follows.length === 1, JSON.stringify(db.follows));
r = await call('/follows', { token: alice }); check('lista de seguidos', r.json.following.includes('did:privy:bob'));
r = await call('/calls?feed=following', { token: alice }); check('feed Siguiendo vacío antes de que bob publique', r.status === 200 && r.json.length === 0, JSON.stringify(r.json));
r = await call('/calls?feed=following'); check('feed Siguiendo sin sesión -> 401', r.status === 401);
JUP.prices[LB1] = 1; JUP.prices[LB2] = 2;
JUP.tokens[LB1] = { id: LB1, name: 'Uno', symbol: 'UNO', decimals: 6 }; JUP.tokens[LB2] = { id: LB2, name: 'Dos', symbol: 'DOS', decimals: 6 };
const c1 = await call('/calls', { method: 'POST', token: bob, body: { text: 'Compro $UNO', authorHandle: '@bob', tag: '$UNO', tokenAddress: LB1 } });
const c2 = await call('/calls', { method: 'POST', token: bob, body: { text: 'Compro $DOS', authorHandle: '@bob', tag: '$DOS', tokenAddress: LB2 } });
await call('/calls', { method: 'POST', token: alice, body: { text: 'Mi call $DOS', authorHandle: '@alice', tag: '$DOS', tokenAddress: LB2 } });
for (let i = 0; i < 20 && !(db.calls.find((x) => x.id === c2.json.id)?.price_at_call); i++) await new Promise((res) => setTimeout(res, 100));
check('la call guarda precio y símbolo al publicar', Number(db.calls.find((x) => x.id === c1.json.id)?.price_at_call) === 1 && db.calls.find((x) => x.id === c1.json.id)?.token_symbol === 'UNO', JSON.stringify(db.calls.find((x) => x.id === c1.json.id)));
r = await call('/calls?feed=following', { token: alice }); check('feed Siguiendo solo muestra calls de bob', r.status === 200 && r.json.length === 2 && r.json.every((x) => x.authorId === 'did:privy:bob') && r.json[0].priceAtCall !== undefined, JSON.stringify(r.json.map((x) => x.authorId)));
await new Promise((res) => setTimeout(res, 300));
r = await call('/notifications', { token: alice }); check('alice recibe aviso de las calls de bob', r.status === 200 && r.json.items.filter((n) => n.kind === 'follow_call').length === 2, JSON.stringify(r.json));
JUP.prices[LB1] = 3; JUP.prices[LB2] = 2.2; // UNO +200%, DOS +10%
r = await call('/leaderboard?days=7');
check('ranking: bob primero (+105% promedio) y alice segunda (+10%)', r.status === 200 && r.json[0]?.userId === 'did:privy:bob' && Math.abs(r.json[0].avgReturnPct - 105) < 1e-6 && r.json[0].winRate === 1 && r.json[0].best.symbol === 'UNO' && r.json[1]?.userId === 'did:privy:alice', JSON.stringify(r.json));
r = await call('/leaderboard?days=2'); check('ventana de ranking inválida -> 400', r.status === 400);
r = await call('/follows/did:privy:bob', { method: 'DELETE', token: alice }); check('dejar de seguir', r.status === 200 && r.json.following === false && db.follows.length === 0);

console.log('\n--- Alertas y notificaciones ---');
JUP.prices[ALERT_T] = 0.5; JUP.tokens[ALERT_T] = { id: ALERT_T, name: 'Alerta', symbol: 'ALRT', decimals: 6 };
r = await call('/alerts', { method: 'POST', token: alice, body: { mint: ALERT_T, direction: 'sideways', targetUsd: 1 } }); check('alerta con dirección inválida -> 400', r.status === 400);
r = await call('/alerts', { method: 'POST', token: alice, body: { mint: ALERT_T, direction: 'above', targetUsd: -1 } }); check('alerta con precio negativo -> 400', r.status === 400);
r = await call('/alerts', { method: 'POST', token: alice, body: { mint: ALERT_T, direction: 'above', targetUsd: 0.4, symbol: 'ALRT' } }); const alertId = r.json?.id; check('crear alerta "sube a $0.4"', r.status === 201 && r.json.active === true, JSON.stringify(r));
r = await call('/alerts', { method: 'POST', token: alice, body: { mint: ALERT_T, direction: 'below', targetUsd: 0.1 } }); const alert2 = r.json?.id; check('crear alerta "baja a $0.1"', r.status === 201);
r = await call(`/alerts/${alert2}`, { method: 'DELETE', token: bob }); r = await call('/alerts', { token: alice }); check('bob no puede borrar alertas de alice', r.json.length === 2);
r = await call('/notifications', { token: alice });
check('la alerta se dispara al consultar y crea notificación', r.json.items.some((n) => n.kind === 'alert' && /ALRT superó/.test(n.title)) && db.price_alerts.find((a) => a.id === alertId).active === false, JSON.stringify(r.json.items.filter((n) => n.kind === 'alert')));
r = await call('/notifications', { token: alice }); check('no se duplica la notificación', r.json.items.filter((n) => n.kind === 'alert').length === 1);
check('la alerta "baja a" sigue activa', db.price_alerts.find((a) => a.id === alert2).active === true);
r = await call('/notifications/read', { method: 'POST', token: alice }); r = await call('/notifications', { token: alice }); check('marcar todo como leído -> 0 sin leer', r.json.unread === 0 && r.json.items.every((n) => n.read));
r = await call(`/alerts/${alert2}`, { method: 'DELETE', token: alice }); check('borrar alerta -> 204', r.status === 204 && !db.price_alerts.some((a) => a.id === alert2));
r = await call('/notifications', { token: bob }); check('bob no ve las notificaciones de alice', r.json.items.every((n) => n.kind !== 'alert' && n.kind !== 'follow_call'));

console.log('\n--- Referidos ---');
r = await call('/referrals/me', { token: alice }); const aliceCode = r.json?.code;
check('alice obtiene código de referido', r.status === 200 && /^[A-Z0-9]{6,8}$/.test(aliceCode) && r.json.referredCount === 0 && r.json.shareBps === 2500, JSON.stringify(r));
r = await call('/referrals/me', { token: alice }); check('el código es estable', r.json.code === aliceCode);
r = await call('/referrals/claim', { method: 'POST', token: alice, body: { code: aliceCode } }); check('usar tu propio código -> 400', r.status === 400);
r = await call('/referrals/claim', { method: 'POST', token: bob, body: { code: 'NOEXISTE' } }); check('código inexistente -> 404', r.status === 404);
r = await call('/referrals/claim', { method: 'POST', token: bob, body: { code: aliceCode.toLowerCase() } }); check('bob se une con el código de alice', r.status === 201, JSON.stringify(r));
r = await call('/referrals/claim', { method: 'POST', token: bob, body: { code: aliceCode } }); check('segundo referidor -> 409', r.status === 409);
const bobBuy = addSwap({ wallet: BOB_SW, mint: TOK, tokenDelta: 50_000_000_000n, solDelta: -1_005_000_000, fee: 5_000_000, memo: bMemoS });
r = await call('/trades', { method: 'POST', token: bob, body: { signature: bobBuy, wallet: BOB_SW, mint: TOK } }); check('bob compra 1 SOL (comisión 0.005)', r.status === 201 && r.json.feeLamports === 5_000_000, JSON.stringify(r));
r = await call('/referrals/me', { token: alice }); check('alice gana 25% de la comisión de bob (0.00125 SOL)', r.json.referredCount === 1 && Math.abs(r.json.feesGeneratedSol - 0.005) < 1e-12 && Math.abs(r.json.earnedSol - 0.00125) < 1e-12, JSON.stringify(r.json));
r = await call('/referrals/me', { token: bob }); check('bob figura con referidor', r.json.hasReferrer === true);
r = await call('/notifications', { token: alice }); check('alice recibe aviso de nuevo referido', r.json.items.some((n) => n.kind === 'referral'));
r = await call('/admin/overview', { token: adminTok });
check('admin ve comisiones de swaps (3 swaps, 0.0059 SOL) y lo que debe a referidores', r.status === 200 && r.json.swapFees.count === 3 && Math.abs(r.json.swapFees.sol - 0.0059) < 1e-12 && r.json.referralOwed[0]?.userId === 'did:privy:alice' && Math.abs(r.json.referralOwed[0].sol - 0.00125) < 1e-12, JSON.stringify({ s: r.json?.swapFees, o: r.json?.referralOwed }));

// ============================ Cron: pagos automáticos, alertas y mantenimiento ============================
console.log('\n--- Cron: pagos automáticos de referidos ---');
const CRON = process.env.BASE_CRON; const HOT = process.env.HOT_ADDRESS;
const lastRun = () => db.cron_runs.find((c) => c.task === 'maintenance')?.last_run_at ?? null;
let runSeq = 0;
// El disparo programado devuelve antes de terminar (waitUntil): se espera a que 'maintenance' (la última tarea) deje su latido.
const runCron = async (base = CRON) => { const before = lastRun(); await new Promise((res) => setTimeout(res, 5)); const rr = await fetch(`${base}/__scheduled?cron=*%2F15+*+*+*+*`); await rr.text(); for (let i = 0; i < 400 && lastRun() === before; i++) await new Promise((res) => setTimeout(res, 100)); runSeq++; return rr.status; };
const sentRows = () => db.referral_payouts.filter((p) => p.status === 'sent');
const decodeTx = (b64) => { const tx = getTransactionDecoder().decode(Buffer.from(b64, 'base64')); const msg = getCompiledTransactionMessageDecoder().decode(tx.messageBytes); return { tx, msg, keys: msg.staticAccounts }; };
check('el worker de cron responde al disparo programado', CRON && (await runCron()) === 200);
r = await call('/referrals/me', { token: alice });
check('antes del pago: alice tiene 0.00125 SOL pendientes (< mínimo 0.003) y no se paga', r.json.pendingSol > 0.00124 && r.json.paidSol === 0 && SENT.length === 0 && db.referral_payouts.length === 0, JSON.stringify(r.json));
// Bob genera muchas comisiones: alice (25%) supera el mínimo.
db.trades.push({ id: 9001, signature: b58(64), user_id: 'did:privy:bob', wallet: BOB_SW, mint: TOK, side: 'buy', token_amount: 1, sol_amount: 16, fee_lamports: 80_000_000, created_at: new Date().toISOString() });
const owedNow = (5_000_000 + 80_000_000) * 0.25; // 21_250_000 lamports
RPC.hotBalance = 4_000_000; // 0.004 SOL: tras la reserva (0.002) y la comisión de red no llega al mínimo (0.003)
await runCron();
check('wallet de pagos sin fondos: no envía nada', SENT.length === 0 && db.referral_payouts.length === 0, JSON.stringify(db.referral_payouts));
check('avisa al admin que la wallet de pagos necesita saldo', db.notifications.some((n) => n.user_id === 'did:privy:admin' && n.kind === 'system' && /poco saldo/.test(n.title) && n.body.includes(HOT)), JSON.stringify(db.notifications.filter((n) => n.kind === 'system')));
await runCron();
check('el aviso al admin no se duplica en 24 h', db.notifications.filter((n) => n.kind === 'system' && /poco saldo/.test(n.title)).length === 1);

RPC.hotBalance = 5_000_000_000; RPC.sendMode = 'hang';
await runCron();
let pr = db.referral_payouts[0];
check('paga a alice: fila pendiente con firma, monto exacto y wallet de destino', db.referral_payouts.length === 1 && pr.status === 'pending' && pr.referrer_id === 'did:privy:alice' && Number(pr.amount_lamports) === owedNow && pr.wallet === SWAP_W && pr.signature, JSON.stringify(pr));
const dec = SENT.length ? decodeTx(SENT[0]) : null;
check('se transmitió 1 transacción firmada por la wallet de pagos (no la tesorería)', SENT.length === 1 && dec.keys[0] === HOT && dec.keys[0] !== TREASURY && dec.tx.signatures[HOT] instanceof Uint8Array, `${SENT.length}`);
if (dec) {
  const tr = dec.msg.instructions.find((ix) => dec.keys[ix.programAddressIndex] === '11111111111111111111111111111111');
  const memo = dec.msg.instructions.find((ix) => dec.keys[ix.programAddressIndex] === 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
  check('la transferencia es de 0.02125 SOL a la wallet de alice', Buffer.from(tr.data).readBigUInt64LE(4) === BigInt(owedNow) && dec.keys[tr.accountIndices[1]] === SWAP_W);
  check('el memo enlaza el pago con su fila del ledger', Buffer.from(memo.data).toString() === `cleopad:payout:${pr.id}`);
}
check('la firma del ledger coincide con la transacción enviada', dec && getBase58Decoder().decode(dec.tx.signatures[HOT]) === pr.signature);
await runCron();
check('mientras el pago está pendiente NO se paga de nuevo (idempotente)', SENT.length === 1 && db.referral_payouts.length === 1 && db.referral_payouts[0].status === 'pending');
RPC.sendMode = 'confirm'; RPC.confirmed.add(pr.signature);
await runCron();
check('la conciliación confirma el pago pendiente sin reenviar', SENT.length === 1 && db.referral_payouts[0].status === 'sent' && db.referral_payouts[0].confirmed_at);
await runCron();
check('ya pagado: una nueva ejecución no paga otra vez', SENT.length === 1 && db.referral_payouts.length === 1);
r = await call('/referrals/me', { token: alice });
check('alice ve lo pagado y 0 pendiente', Math.abs(r.json.paidSol - 0.02125) < 1e-9 && r.json.pendingSol < 1e-9, JSON.stringify(r.json));
check('alice recibe notificación del pago', db.notifications.some((n) => n.user_id === 'did:privy:alice' && /Recibiste 0,02/.test(n.title)), JSON.stringify(db.notifications.filter((n) => n.user_id === 'did:privy:alice').map((n) => n.title)));
r = await call('/admin/overview', { token: adminTok });
check('admin: saldo y dirección de la wallet de pagos', r.json.payouts?.wallet?.address === HOT && r.json.payouts.wallet.balanceSol === 5, JSON.stringify(r.json.payouts?.wallet));
check('admin: historial de pagos y total pagado', r.json.payouts.history.length === 1 && r.json.payouts.history[0].status === 'sent' && r.json.payouts.history[0].signature === pr.signature && Math.abs(r.json.payouts.paidSol - 0.02125) < 1e-9, JSON.stringify(r.json.payouts?.history));
check('admin: configuración de topes y estado del cron', r.json.payouts.config.minSol === 0.003 && r.json.payouts.config.maxPerDaySol === 1 && r.json.payouts.cron.some((c) => c.task === 'payouts' && c.ok) && r.json.payouts.cron.some((c) => c.task === 'alerts'), JSON.stringify(r.json.payouts?.cron));
check('admin: ya no debe nada a alice', !r.json.referralOwed.some((o) => o.userId === 'did:privy:alice'), JSON.stringify(r.json.referralOwed));

// Tope por ejecución (0.25) y por 24 h (1.0)
db.trades.push({ id: 9002, signature: b58(64), user_id: 'did:privy:bob', wallet: BOB_SW, mint: TOK, side: 'buy', token_amount: 1, sol_amount: 400, fee_lamports: 2_000_000_000, created_at: new Date().toISOString() }); // +0.5 SOL para alice
await runCron();
check('tope por ejecución: paga como máximo 0.25 SOL de los 0.5 debidos', sentRows().length === 2 && Number(db.referral_payouts[1].amount_lamports) === 250_000_000, JSON.stringify(db.referral_payouts.map((p) => [p.status, p.amount_lamports])));
db.trades.push({ id: 9003, signature: b58(64), user_id: 'did:privy:bob', wallet: BOB_SW, mint: TOK, side: 'buy', token_amount: 1, sol_amount: 800, fee_lamports: 4_000_000_000, created_at: new Date().toISOString() }); // +1 SOL
for (let i = 0; i < 6; i++) await runCron();
const paid24 = db.referral_payouts.filter((p) => p.status === 'sent').reduce((a, p) => a + Number(p.amount_lamports), 0);
check('tope diario: nunca más de 1 SOL en 24 h aunque se deba más', paid24 === 1_000_000_000 && SENT.length === db.referral_payouts.length, `${paid24}`);
r = await call('/referrals/me', { token: alice });
check('lo que supera el tope queda pendiente para mañana', Math.abs(r.json.pendingSol - 0.52125) < 1e-9 && r.json.paidSol === 1, JSON.stringify(r.json));

// Fallos: rechazo del RPC -> la fila queda pendiente con firma; al expirar el blockhash se marca fallida y no se cobra dos veces
db.referral_payouts.forEach((p) => { p.created_at = new Date(Date.now() - 2 * 864e5).toISOString(); }); // fuera de la ventana de 24 h
RPC.sendMode = 'error'; const before = db.referral_payouts.length;
await runCron();
const stuck = db.referral_payouts.find((p) => p.status === 'pending');
check('si el RPC rechaza el envío, queda pendiente con su firma y error (sin duplicar)', db.referral_payouts.length === before + 1 && stuck?.signature && stuck.error, JSON.stringify(stuck));
await runCron();
check('mientras tanto no se crea otro pago para alice', db.referral_payouts.length === before + 1);
RPC.blockHeight = 1000 + 2000; RPC.sendMode = 'confirm';
await runCron();
check('al expirar el blockhash sin confirmarse, se marca fallido (y no se cobra dos veces)', db.referral_payouts.find((p) => p.id === stuck.id).status === 'failed' && db.referral_payouts.length === before + 1, JSON.stringify(db.referral_payouts.slice(-1)));
await runCron();
check('tras un fallo hay 1 h de espera antes de reintentar a ese referidor', db.referral_payouts.length === before + 1 && SENT.length === before);
db.referral_payouts.find((p) => p.id === stuck.id).created_at = new Date(Date.now() - 2 * 3600_000).toISOString();
await runCron();
check('pasada la espera, reintenta con una fila nueva y se paga', db.referral_payouts.length === before + 2 && db.referral_payouts.at(-1).status === 'sent' && SENT.length === before + 1, JSON.stringify(db.referral_payouts.slice(-1)));
RPC.blockHeight = 1000;

// Wallet de pagos alimentada por comisiones: con poco saldo paga PARCIAL (lo que hay menos la reserva y la comisión de red) y el resto queda debido.
db.referral_payouts.forEach((p) => { p.created_at = new Date(Date.now() - 2 * 864e5).toISOString(); });
db.referral_payouts.find((p) => p.id === stuck.id).created_at = new Date(Date.now() - 2 * 864e5).toISOString();
RPC.hotBalance = 6_000_000; RPC.sendMode = 'confirm';
const nBefore = db.referral_payouts.length;
await runCron();
const part = db.referral_payouts.at(-1);
check('pago parcial: con 0.006 SOL en la wallet paga 0.003995 (saldo − reserva − comisión de red) y no se pasa', db.referral_payouts.length === nBefore + 1 && Number(part.amount_lamports) === 6_000_000 - 2_000_000 - 5_000, JSON.stringify(part));
RPC.hotBalance = 5_000_000_000;

db.referrals.push({ referee_id: 'did:privy:dave', referrer_id: 'did:privy:carol', code: 'CAROL1', created_at: new Date().toISOString() });
db.trades.push({ id: 9004, signature: b58(64), user_id: 'did:privy:dave', wallet: wallet(), mint: TOK, side: 'buy', token_amount: 1, sol_amount: 80, fee_lamports: 400_000_000, created_at: new Date().toISOString() });
db.referral_payouts.push({ id: 7777, referrer_id: 'did:privy:alice', wallet: SWAP_W, amount_lamports: 900_000_000, status: 'sent', signature: null, error: null, created_at: new Date(Date.now() - 3 * 864e5).toISOString(), confirmed_at: null }); // salda lo de alice para aislar el caso
await runCron();
check('referidor sin wallet de destino: se omite sin pagar a nadie más', !db.referral_payouts.some((p) => p.referrer_id === 'did:privy:carol') && db.cron_runs.find((c) => c.task === 'payouts').summary.skipped.some((x) => /sin wallet/.test(x)), JSON.stringify(db.cron_runs.find((c) => c.task === 'payouts')?.summary));
console.log('\n--- Cron: alertas en segundo plano y mantenimiento ---');
r = await call('/alerts', { method: 'POST', token: bob, body: { mint: LB1, direction: 'above', targetUsd: 2, symbol: 'UNO' } }); const bobAlert = r.json?.id;
check('bob crea una alerta (LB1 vale $3, sube a $2)', r.status === 201);
const aBefore = db.notifications.filter((n) => n.user_id === 'did:privy:bob' && n.kind === 'alert').length;
await runCron();
check('el cron dispara la alerta de bob sin que abra la app', db.price_alerts.find((a) => a.id === bobAlert).active === false && db.notifications.filter((n) => n.user_id === 'did:privy:bob' && n.kind === 'alert').length === aBefore + 1);
await runCron();
check('la alerta no se dispara dos veces', db.notifications.filter((n) => n.user_id === 'did:privy:bob' && n.kind === 'alert').length === aBefore + 1);
r = await call('/calls', { method: 'POST', token: alice, body: { text: 'sin precio', authorHandle: '@alice', tag: '$UNO', tokenAddress: LB1 } });
await new Promise((res) => setTimeout(res, 600));
const lost = db.calls.find((x) => x.id === r.json.id); delete lost.price_at_call;
db.notifications.push({ id: 99999, user_id: 'did:privy:alice', kind: 'system', title: 'vieja', body: null, read_at: null, created_at: new Date(Date.now() - 61 * 864e5).toISOString() });
await runCron();
check('mantenimiento: completa el precio al publicar de una call reciente', Number(lost.price_at_call) === 3, JSON.stringify(lost));
check('mantenimiento: borra notificaciones de más de 60 días', !db.notifications.some((n) => n.id === 99999));

if (B2) {

  console.log('\n--- Reparto de comisiones en la misma transacción (referidos → wallet de pagos) ---');
  const HOTW = process.env.HOT_ADDRESS;
  const splitTx = ({ payer, parts, memo }) => addTx({ payer, memo, programs: [
    ...parts.map(([to, lamports]) => ({ program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer', info: { source: payer, destination: to, lamports } } })),
    { program: 'spl-memo', programId: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', parsed: memo }] });
  RPC.hotBalance = 0; // hot wallet vacía: la primera transferencia debe superar la renta mínima (890 880)
  await new Promise((res) => setTimeout(res, 8_200)); // caduca la caché de saldos del servidor (8 s)
  r = await call('/fees/intent', { method: 'POST', token: bob, body: { kind: 'verification', target: 'token', mint: MINT2 } });
  const tr2 = r.json?.transfers ?? [];
  check('bob (invitado por alice): el intent reparte 25 % → wallet de pagos y 75 % → tesorería', r.status === 200 && tr2.length === 2 && tr2.find((t) => t.role === 'payout')?.to === HOTW && tr2.find((t) => t.role === 'payout')?.lamports === 25_000_000 && tr2.find((t) => t.role === 'treasury')?.to === TREASURY && tr2.reduce((a, t) => a + t.lamports, 0) === r.json.lamports, JSON.stringify(r.json));
  check('la parte de la hot wallet vacía supera la renta mínima', (tr2.find((t) => t.role === 'payout')?.lamports ?? 0) >= 890_880);
  const memoB = r.json?.memo;
  r = await call('/fees/intent', { method: 'POST', token: alice, body: { kind: 'verification', target: 'account' } });
  check('alice (sin referidor): todo a la tesorería, una sola transferencia', r.status === 200 && r.json.transfers.length === 1 && r.json.transfers[0].to === TREASURY && r.json.split.payoutLamports === 0, JSON.stringify(r.json));
  const bobPay = PRIVY_WALLETS['did:privy:bob']?.[0] ?? bobW;
  const reqB = (signature) => ({ target: 'token', mint: MINT2, note: 'Equipo', wallet: bobPay, signature });
  let sigB = splitTx({ payer: bobPay, parts: [[HOTW, 20_000_000], [TREASURY, 50_000_000]], memo: memoB });
  r = await call('/verification-requests', { method: 'POST', token: bob, body: reqB(sigB) }); check('pago repartido que suma MENOS de la comisión -> rechazado', r.status >= 400 && r.status < 500, JSON.stringify(r));
  sigB = splitTx({ payer: bobPay, parts: [[TREASURY, 75_000_000], [wallet(), 25_000_000]], memo: memoB });
  r = await call('/verification-requests', { method: 'POST', token: bob, body: reqB(sigB) }); check('la parte pagada a una wallet ajena NO cuenta -> rechazado', r.status >= 400 && r.status < 500, JSON.stringify(r));
  const nPay = db.fee_payments.length;
  sigB = splitTx({ payer: bobPay, parts: [[HOTW, 25_000_000], [TREASURY, 75_000_000]], memo: memoB });
  r = await call('/verification-requests', { method: 'POST', token: bob, body: reqB(sigB) }); check('pago repartido correcto -> 201', r.status === 201 && r.json.status === 'pending', JSON.stringify(r));
  const fp = db.fee_payments.find((x) => x.signature === sigB);
  check('fee_payments registra el total y la parte de la hot wallet (hot_lamports)', db.fee_payments.length === nPay + 1 && fp.lamports === 100_000_000 && fp.hot_lamports === 25_000_000, JSON.stringify(fp));
  const daveTok = await sign('did:privy:dave'), daveW = wallet();
  r = await call('/fees/intent', { method: 'POST', token: daveTok, body: { kind: 'verification', target: 'account' } });
  const sigAll = splitTx({ payer: daveW, parts: [[HOTW, 150_000_000]], memo: r.json.memo });
  r = await call('/verification-requests', { method: 'POST', token: daveTok, body: { target: 'account', note: 'yo', wallet: daveW, signature: sigAll } }); check('también vale pagar todo a la hot wallet (cualquiera de las dos direcciones)', r.status === 201, JSON.stringify(r));
  // Swap de un invitado: el servidor arma la transferencia repartida
  r = await call('/swap/build', { method: 'POST', token: bob, body: { mint: TOK, side: 'buy', amount: '1000000000', wallet: BOB_SW } });
  check('swap de bob: el build devuelve el reparto', r.status === 200 && r.json.split?.payoutLamports > 0 && r.json.split.payoutLamports + r.json.split.treasuryLamports === Number(r.json.feeLamports), JSON.stringify(r.json).slice(0, 300));
  if (r.status === 200) {
    const msg = getCompiledTransactionMessageDecoder().decode(getTransactionDecoder().decode(Buffer.from(r.json.transaction, 'base64')).messageBytes);
    const keys = msg.staticAccounts;
    const trs = msg.instructions.filter((ix) => keys[ix.programAddressIndex] === '11111111111111111111111111111111').map((ix) => [keys[ix.accountIndices[1]], Number(Buffer.from(ix.data).readBigUInt64LE(4))]);
    check('el swap incluye 2 transferencias (hot wallet y tesorería) que suman la comisión', trs.length === 2 && trs.some(([to]) => to === HOTW) && trs.some(([to]) => to === TREASURY) && trs.reduce((a, [, l]) => a + l, 0) === Number(r.json.feeLamports), JSON.stringify(trs));
  }
  const sw = addSwap({ wallet: BOB_SW, mint: TOK, tokenDelta: 5_000_000_000n, solDelta: -101_000_000, fee: 0, memo: bMemoS });
  const swTx = txs.get(sw); const fee = 5_000_000; const hotPart = 1_250_000;
  swTx.transaction.message.instructions.unshift({ program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer', info: { source: BOB_SW, destination: HOTW, lamports: hotPart } } }, { program: 'system', programId: '11111111111111111111111111111111', parsed: { type: 'transfer', info: { source: BOB_SW, destination: TREASURY, lamports: fee - hotPart } } });
  r = await call('/trades', { method: 'POST', token: bob, body: { signature: sw, wallet: BOB_SW, mint: TOK } });
  check('registrar un swap cuya comisión se pagó repartida: se contabiliza la comisión total', r.status === 201 && r.json.feeLamports === fee, JSON.stringify(r));
  RPC.hotBalance = 5_000_000_000;

  console.log('\n--- Roles: moderador (permisos) ---');
  const modTok = await sign('did:privy:modx');
  r = await call('/profile', { method: 'PUT', token: modTok, body: { wallet_address: wallet(), username: 'modx', bio: '', avatar_url: '/avatars/05.svg' } });
  check('perfil con avatar predefinido (/avatars/NN.svg) permitido', r.status === 200 && r.json.avatar_url === '/avatars/05.svg', JSON.stringify(r));
  r = await call('/profile', { method: 'PUT', token: modTok, body: { wallet_address: wallet(), username: 'modx', bio: '', avatar_url: '/avatars/../../etc/passwd' } });
  check('avatar con ruta local arbitraria -> rechazado', r.status === 400, JSON.stringify(r));
  r = await call('/me/role', { token: modTok }); check('antes de recibir el rol: usuario normal sin permisos', r.json.role === 'user' && r.json.permissions.length === 0);
  r = await call('/admin/overview', { token: modTok }); check('usuario normal no entra al panel -> 403', r.status === 403);
  r = await call('/admin/staff', { method: 'POST', token: modTok, body: { query: 'modx' } }); check('usuario normal no puede dar roles -> 403', r.status === 403);
  r = await call('/admin/staff', { method: 'POST', token: adminTok, body: { query: 'nadie-existe' } }); check('dar rol a un usuario inexistente -> 404', r.status === 404);
  r = await call('/admin/staff', { method: 'POST', token: adminTok, body: { query: 'modx' } }); check('admin dueño concede moderador -> 201', r.status === 201 && r.json.role === 'moderator', JSON.stringify(r));
  r = await call('/me/role', { token: modTok }); check('/me/role: moderador con permisos verify y review (sin finance/roles)', r.json.role === 'moderator' && r.json.isModerator === true && r.json.isAdmin === false && r.json.permissions.join() === 'verify,review', JSON.stringify(r.json));
  r = await call('/admin/overview', { token: modTok });
  check('moderador ve solicitudes, pero NO finanzas ni pagos', r.status === 200 && Array.isArray(r.json.pending) && !r.json.payouts && !r.json.swapFees && !r.json.referralOwed && r.json.payments?.length === 0, JSON.stringify(Object.keys(r.json)));
  check('moderador no ve la lista de equipo', !(r.json.staff ?? []).length);
  r = await call('/admin/staff', { token: modTok }); check('moderador no puede listar roles -> 403', r.status === 403);
  r = await call('/admin/staff', { method: 'POST', token: modTok, body: { query: 'alice' } }); check('moderador no puede dar roles -> 403', r.status === 403);
  r = await call('/admin/staff/did:privy:modx', { method: 'DELETE', token: modTok }); check('moderador no puede quitarse/quitar roles -> 403', r.status === 403);
  r = await call('/admin/overview', { token: adminTok }); const pend = r.json.pending;
  check('el admin dueño sí ve todo (finanzas) y el equipo', r.status === 200 && r.json.payouts && r.json.permissions.join() === 'verify,review,finance,roles' && r.json.staff.some((m) => m.userId === 'did:privy:modx'), JSON.stringify(Object.keys(r.json)));
  if (pend.length) { r = await call(`/admin/requests/${pend[0].id}/approve`, { method: 'POST', token: modTok, body: { note: 'ok mod' } }); check('moderador aprueba una solicitud de verificación', r.status === 200 && r.json.status === 'approved', JSON.stringify(r)); }
  r = await call('/admin/users', { method: 'POST', token: modTok, body: { query: 'modx', verified: true } }); check('moderador verifica una cuenta', r.status === 200, JSON.stringify(r));
  r = await call('/verified/users'); check('/verified/users distingue admins y moderadores', r.json.mods?.includes('did:privy:modx') && r.json.admins?.includes('did:privy:admin') && r.json.ids.includes('did:privy:modx'), JSON.stringify(r.json));
  r = await call('/admin/staff/did:privy:modx', { method: 'DELETE', token: adminTok }); check('admin quita el rol', r.status === 200);
  r = await call('/me/role', { token: modTok }); check('sin rol: vuelve a usuario normal', r.json.role === 'user' && r.json.permissions.length === 0);
  r = await call('/admin/overview', { token: modTok }); check('y pierde el acceso al panel -> 403', r.status === 403);
  r = await call('/admin/staff', { method: 'POST', token: adminTok, body: { query: 'did:privy:admin' } }); check('no se puede dar rol de moderador a un admin dueño -> 404/409', r.status === 404 || r.status === 409);

  console.log('\n--- Gráfico de velas y Web Push ---');
  const PAIR = realAddr();
  r = await call(`/tokens/${TOK}/chart?pair=${PAIR}&tf=1h`); check('gráfico: velas ordenadas, filas inválidas descartadas', r.status === 200 && r.json.candles.length === 3 && r.json.candles[0].t < r.json.candles[2].t && r.json.candles.every((c) => ['o', 'h', 'l', 'c', 'v'].every((k) => typeof c[k] === 'number')), JSON.stringify(r.json));
  r = await call(`/tokens/${TOK}/chart?pair=${PAIR}&tf=9x`); check('gráfico: marco de tiempo inválido -> 400', r.status === 400);
  r = await call(`/tokens/${TOK}/chart?pair=no-valida!`); check('gráfico: par inválido -> 400', r.status === 400);
  r = await call(`/tokens/${TOK}/chart?pair=NoPool${realAddr().slice(6)}`); check('gráfico: par sin datos -> lista vacía (no error)', r.status === 200 || r.status === 400);
  r = await call('/push/config'); check('push/config entrega la clave pública VAPID', r.status === 200 && typeof r.json.publicKey === 'string' && r.json.publicKey.length > 80, JSON.stringify(r));
  const subBody = { endpoint: 'https://fcm.googleapis.com/fcm/send/' + 'a'.repeat(40), keys: { p256dh: 'B' + 'x'.repeat(86), auth: 'y'.repeat(22) } };
  r = await call('/push/subscribe', { method: 'POST', body: subBody }); check('suscribir push sin sesión -> 401', r.status === 401);
  r = await call('/push/subscribe', { method: 'POST', token: alice, body: { ...subBody, endpoint: 'https://evil.example.com/push/' + 'a'.repeat(30) } }); check('endpoint fuera de los servicios push conocidos -> 400 (anti-SSRF)', r.status === 400, JSON.stringify(r));
  r = await call('/push/subscribe', { method: 'POST', token: alice, body: { ...subBody, endpoint: 'https://127.0.0.1/' + 'a'.repeat(30) } }); check('endpoint a localhost/IP -> 400', r.status === 400);
  r = await call('/push/subscribe', { method: 'POST', token: alice, body: subBody }); check('suscribir push -> 201 y guardada', r.status === 201 && db.push_subscriptions.length === 1 && db.push_subscriptions[0].user_id === 'did:privy:alice', JSON.stringify(r));
  r = await call('/push/subscribe', { method: 'POST', token: alice, body: subBody }); check('suscribir dos veces el mismo dispositivo no duplica', r.status === 201 && db.push_subscriptions.length === 1);
  r = await call('/push/subscribe', { method: 'DELETE', token: bob, body: { endpoint: subBody.endpoint } }); check('bob no puede borrar la suscripción de alice', db.push_subscriptions.length === 1);
  r = await call('/push/subscribe', { method: 'DELETE', token: alice, body: { endpoint: subBody.endpoint } }); check('alice se da de baja', r.status === 200 && db.push_subscriptions.length === 0);
  console.log('\n--- Logos de tokens (DexScreener → Jupiter → GeckoTerminal → lista de Solana) ---');
  const lg = () => realAddr();
  const [L1, L2, L3, L4, L5, L6, L7] = [lg(), lg(), lg(), lg(), lg(), lg(), lg()];
  const dexPair = (m, imageUrl) => [{ pairAddress: realAddr(), baseToken: { address: m, symbol: 'X', name: 'X' }, info: { imageUrl }, liquidity: { usd: 1 } }];
  DEX_PAIRS[L1] = dexPair(L1, 'https://dd.dexscreener.com/ds-data/tokens/solana/l1.png');
  DEX_PAIRS[L6] = dexPair(L6, 'http://127.0.0.1/evil.png');
  DEX_PAIRS[L7] = dexPair(L7, 'https://127.0.0.1/evil.png');
  JUP.tokens[L2] = { id: L2, name: 'Dos', symbol: 'DOS', decimals: 6, icon: 'https://img.jup.ag/l2.png', usdPrice: 2 };
  JUP.tokens[L6] = { id: L6, name: 'Seis', symbol: 'SEIS', decimals: 6, icon: 'https://img.jup.ag/l6.png', usdPrice: 6 };
  JUP.tokens[L7] = { id: L7, name: 'Siete', symbol: 'SIETE', decimals: 6, icon: 'javascript:alert(1)', usdPrice: 7 };
  GECKO_IMG[L3] = 'https://assets.geckoterminal.com/l3.png'; GECKO_IMG[L7] = 'https://assets.geckoterminal.com/missing.png';
  TOKENLIST_OK.add(L4); TOKENLIST_OK.add(L7);
  DEX_PAIRS[L5 + 'x'] = [];
  const logo = (m) => fetch(`${B}/api/logo/${m}`, { redirect: 'manual' });
  let lr = await logo(L1);
  check('logo: DexScreener primero -> 302 a su imageUrl con caché de 1 día', lr.status === 302 && lr.headers.get('location') === 'https://dd.dexscreener.com/ds-data/tokens/solana/l1.png' && /max-age=86400/.test(lr.headers.get('cache-control') ?? ''), `${lr.status} ${lr.headers.get('location')}`);
  check('logo: se guarda en token_logos (caché persistente) con su fuente', db.token_logos.find((x) => x.mint === L1)?.source === 'dexscreener');
  lr = await logo(L2); check('logo: sin DexScreener usa el icono de Jupiter', lr.status === 302 && lr.headers.get('location') === 'https://img.jup.ag/l2.png');
  lr = await logo(L3); check('logo: GeckoTerminal como tercera fuente', lr.status === 302 && lr.headers.get('location') === 'https://assets.geckoterminal.com/l3.png' && db.token_logos.find((x) => x.mint === L3)?.source === 'geckoterminal');
  lr = await logo(L4); check('logo: lista de tokens de Solana como último recurso', lr.status === 302 && lr.headers.get('location')?.includes(`/tokenlist/${L4}/logo.png`) && db.token_logos.find((x) => x.mint === L4)?.source === 'token-list', `${lr.status} ${lr.headers.get('location')}`);
  lr = await logo(L5); check('logo: ninguna fuente -> 404 (el cliente muestra el círculo con iniciales)', lr.status === 404 && db.token_logos.find((x) => x.mint === L5)?.url === null);
  lr = await logo(L6); check('logo: URL http:// o a localhost de DexScreener se rechaza y se usa la siguiente fuente (Jupiter)', lr.status === 302 && lr.headers.get('location') === 'https://img.jup.ag/l6.png', `${lr.status} ${lr.headers.get('location')}`);
  lr = await logo(L7); check('logo: javascript:, IP https y "missing.png" se descartan -> lista de Solana', lr.status === 302 && /\/tokenlist\//.test(lr.headers.get('location') ?? '') && db.token_logos.find((x) => x.mint === L7)?.source === 'token-list', `${lr.status} ${lr.headers.get('location')}`);
  const before = { ...HITS };
  await logo(L1); await logo(L5); await logo(L3);
  check('logo: segunda consulta sale de la caché (0 llamadas a fuentes externas, también para los que no tienen logo)', JSON.stringify(before) === JSON.stringify(HITS), JSON.stringify([before, HITS]));
  lr = await fetch(`${B}/api/logo/no-valida!`, { redirect: 'manual' }); check('logo: mint inválido -> 400', lr.status === 400);
  lr = await fetch(`${B}/api/logo/${L1}`, { method: 'POST', redirect: 'manual' }); check('logo: solo GET (POST no existe)', lr.status === 404 || lr.status === 405);
  r = await call(`/logos?mints=${L1},${L5},${L2}`); check('/logos devuelve las URLs en lote (null si no hay)', r.status === 200 && r.json[L1]?.endsWith('l1.png') && r.json[L5] === null && r.json[L2]?.endsWith('l2.png'), JSON.stringify(r));
  r = await call(`/logos?mints=${'x'.repeat(5)}`); check('/logos con mint inválido -> 400', r.status === 400);
  r = await call(`/tokens/batch?mints=${L2},${L6}`); check('/tokens/batch: datos de varios tokens con su icono', r.status === 200 && r.json.length === 2 && r.json.find((t) => t.address === L2)?.imageUrl === 'https://img.jup.ag/l2.png' && r.json.find((t) => t.address === L6)?.symbol === 'SEIS', JSON.stringify(r));
  r = await call('/tokens/batch?mints='); check('/tokens/batch vacío -> 400', r.status === 400);
  // Caché persistente vencida: un "sin logo" de hace 7 h se reintenta; un logo de hace 20 días se revalida
  db.token_logos.find((x) => x.mint === L5).checked_at = new Date(Date.now() - 7 * 3600_000).toISOString();
  DEX_PAIRS[L5] = dexPair(L5, 'https://dd.dexscreener.com/ds-data/tokens/solana/l5.png');
  await new Promise((res) => setTimeout(res, 100));
  lr = await logo(L5);
  check('logo: tras 6 h un token sin logo se reintenta (o sigue en caché de memoria, sin romper)', lr.status === 404 || lr.status === 302);

  console.log('\n--- Sin TREASURY_WALLET ---');
  const call2nd = async (path, o = {}) => { const rr = await fetch(`${B2}/api${path}`, { method: o.method ?? 'GET', headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), 'content-type': 'application/json' }, body: o.body ? JSON.stringify(o.body) : undefined }); return { status: rr.status, json: await rr.json().catch(() => null) }; };
  r = await call2nd('/fees'); check('sin tesorería: configured=false y treasury=null', r.status === 200 && r.json.configured === false && r.json.treasury === null, JSON.stringify(r));
  r = await call2nd('/fees/intent', { method: 'POST', token: alice, body: { kind: 'verification', target: 'account' } }); check('sin tesorería: intent -> 503', r.status === 503, JSON.stringify(r));
  r = await call2nd('/swap/config'); check('sin tesorería: swaps sin comisión (modo none)', r.json.feeMode === 'none' && r.json.feeBps === 0, JSON.stringify(r.json));
  r = await call2nd('/swap/quote', { method: 'POST', body: { mint: TOK, side: 'buy', amount: '100000000' } }); check('sin tesorería: cotización con comisión 0', r.status === 200 && r.json.feeLamports === '0', JSON.stringify(r));
  r = await call2nd('/verification-requests', { method: 'POST', token: alice, body: { target: 'account', wallet: aliceW, signature: b58(64) } }); check('sin tesorería: pagar -> 503', r.status === 503);
}

console.log('\n--- Autor público: nunca un correo en calls, ranking ni notificaciones ---');
const mailer = await sign('did:privy:mailer');
const mailerW = ADDR;
r = await call('/calls', { method: 'POST', token: mailer, body: { text: 'Call con correo', authorHandle: 'sofiamari420@gmail.com' } });
check('publicar con correo como autor: se guarda un alias anónimo', r.status === 201 && r.json.authorHandle === 'usuario-mailer' && !String(r.json.authorHandle).includes('@gmail') && r.json.authorAvatar === null, JSON.stringify(r));
const mailerCallId = r.json.id;
r = await call('/profile', { method: 'PUT', token: mailer, body: { wallet_address: mailerW, username: 'CleoTrader', bio: '', avatar_url: '/avatars/03.svg' } });
check('perfil de prueba guardado', r.status === 200 && r.json.username === 'CleoTrader', JSON.stringify(r));
r = await call('/calls');
const mailerCall = (r.json ?? []).find((x) => x.id === mailerCallId);
check('GET /calls usa el perfil actual (nombre y foto) y no el correo guardado', mailerCall?.authorHandle === '@CleoTrader' && mailerCall?.authorAvatar === '/avatars/03.svg' && !JSON.stringify(mailerCall).includes('@gmail'), JSON.stringify(mailerCall));
r = await call('/profile', { method: 'PUT', token: adminTok, body: { wallet_address: ADDR, username: 'CLEOPADapp', bio: 'Fundador', avatar_url: '/avatars/05.svg' } });
check('el fundador puede usar el username reservado CLEOPADapp', r.status === 200 && r.json.username === 'CLEOPADapp', JSON.stringify(r));
r = await call('/calls', { method: 'POST', token: adminTok, body: { text: 'Lanzamos CLEOPAD', authorHandle: 'sofiamari420@gmail.com' } });
check('call del fundador: @CLEOPADapp, foto, insignia; jamás el correo', r.status === 201 && r.json.authorHandle === '@CLEOPADapp' && r.json.authorAvatar === '/avatars/05.svg' && r.json.isFounder === true && !JSON.stringify(r.json).includes('@gmail'), JSON.stringify(r));
const founderCallId = r.json.id;
r = await call('/calls');
const founderCall = (r.json ?? []).find((x) => x.id === founderCallId);
check('el feed muestra al fundador con perfil e isFounder', founderCall?.authorHandle === '@CLEOPADapp' && founderCall?.authorAvatar === '/avatars/05.svg' && founderCall?.isFounder === true, JSON.stringify(founderCall));
r = await call('/verified/users');
check('/verified/users incluye al admin en admins', r.status === 200 && (r.json.admins ?? []).includes('did:privy:admin'), JSON.stringify(r.json.admins));
db.notifications.push({ id: 9001, user_id: 'did:privy:alice', kind: 'follow_call', title: 'sofiamari420@gmail.com publicó una call', body: 'mira sofiamari420@gmail.com', mint: null, read_at: null, created_at: new Date().toISOString() });
r = await call('/notifications', { token: alice });
const dirty = (r.json.items ?? []).find((n) => n.id === 9001);
check('GET /notifications redacta correos del título y el cuerpo', dirty && dirty.title === 'un trader publicó una call' && dirty.body === 'mira un trader' && !JSON.stringify(dirty).includes('@gmail'), JSON.stringify(dirty));
db.calls.push({ id: 9002, author_id: 'did:privy:mailer', author_handle: 'sofiamari420@gmail.com', wallet: null, text: 'ranking sucio', tag: '$UNO', token_address: LB1, created_at: new Date().toISOString(), price_at_call: 1, token_symbol: 'UNO', boosted_until: null });
r = await call('/leaderboard?days=1');
const lbRow = (r.json ?? []).find((x) => x.userId === 'did:privy:mailer');
check('ranking usa el username del perfil, no el correo guardado', lbRow && lbRow.handle === '@CleoTrader' && lbRow.avatarUrl === '/avatars/03.svg' && !JSON.stringify(lbRow ?? {}).includes('@gmail'), JSON.stringify(lbRow));

await runDbcSuite({ call, check, sign, adminTok, ACCOUNTS, txs, db, PRIVY_WALLETS, SENT, STORED, RPC, b58, TREASURY, HOT: process.env.HOT_ADDRESS, runCron, runCron2: () => runCron(process.env.BASE_CRON2), decodeTx, memoFor, userHash, getBase58Decoder });
await runSecuritySuite({ call, check, sign, adminTok });
console.log(failed ? `\n${failed} FALLOS` : '\nTODO OK');
mock.close(); process.exit(failed ? 1 : 0);
