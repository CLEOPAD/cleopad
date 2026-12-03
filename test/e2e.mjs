// Prueba de extremo a extremo local: JWKS de Privy falso + PostgREST/Storage simulado.
// Uso: node test/run-e2e.mjs   (arranca wrangler con variables de prueba y ejecuta este archivo)
// Mock en :9999: JWKS de Privy, PostgREST/Storage de Supabase, API REST de Privy y RPC de Solana (getTransaction, etc.).
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

const { publicKey, privateKey } = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
const APP = 'cmun0nkpw00640cjwdvfbdbn0';
const sign = (sub, { aud = APP, iss = 'privy.io', exp = '1h' } = {}) =>
  new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(sub).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(privateKey);

import { createHash, randomBytes } from 'node:crypto';

const TABLES = {
  calls: { id: true, defaults: { boosted_until: null } },
  likes: { unique: ['call_id', 'user_id'] },
  saved_tokens: { unique: ['user_id', 'token_address'] },
  launch_drafts: { id: true, defaults: { submitted_at: null } },
  usuarios: { unique: ['privy_user_id'], defaults: { verified: false } },
  verified_tokens: { unique: ['mint'] },
  fee_payments: { id: true, unique: ['signature'], defaults: { applied: false } },
  verification_requests: { id: true, defaults: { status: 'pending', resolved_at: null, resolution_note: null } },
};
const db = Object.fromEntries(Object.keys(TABLES).map((t) => [t, []]));
let nextId = 1;
const txs = new Map(); // firma -> resultado de getTransaction (simulado)
const PRIVY_WALLETS = {}; // did -> wallets vinculadas (API REST de Privy simulada)
const rpcLog = [];

const matchesFilters = (row, q) => {
  for (const [key, raw] of q.entries()) {
    if (['select', 'order', 'limit', 'on_conflict'].includes(key)) continue;
    const [op, ...rest] = raw.split('.'); const val = rest.join('.');
    const cell = String(row[key]);
    if (op === 'eq' && cell !== val) return false;
    if (op === 'neq' && cell === val) return false;
    if (op === 'in' && !val.replace(/^\(|\)$/g, '').split(',').includes(cell)) return false;
  }
  return true;
};
const mock = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  if (url.pathname === '/jwks') return send(200, { keys: [jwk] });
  if (url.pathname === '/rpc') { // Solana RPC simulado
    const { method, params } = JSON.parse(raw); rpcLog.push(method);
    if (method === 'getTransaction') return send(200, { jsonrpc: '2.0', id: 1, result: txs.get(params[0]) ?? null });
    if (method === 'getLatestBlockhash') return send(200, { jsonrpc: '2.0', id: 1, result: { value: { blockhash: 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N', lastValidBlockHeight: 1234 } } });
    if (method === 'getBalance') return send(200, { jsonrpc: '2.0', id: 1, result: { value: 5_000_000_000 } });
    return send(200, { jsonrpc: '2.0', id: 1, error: { message: 'método no simulado' } });
  }
  if (url.pathname.startsWith('/api/v1/users/')) { // API REST de Privy simulada (wallets vinculadas)
    const expected = `Basic ${Buffer.from(`${APP}:testsecret`).toString('base64')}`;
    if (req.headers.authorization !== expected) return send(401, {});
    const did = decodeURIComponent(url.pathname.split('/').pop());
    return send(200, { id: did, linked_accounts: (PRIVY_WALLETS[did] ?? []).map((address) => ({ type: 'wallet', address, chain_type: 'solana' })) });
  }
  if (req.headers.apikey !== 'testkey') return send(401, { message: 'bad key' });
  if (url.pathname.startsWith('/storage/v1/object/avatars/')) return send(200, { Key: 'ok', bytes: raw.length });
  const table = url.pathname.replace('/rest/v1/', '');
  const rows = db[table]; const cfg = TABLES[table]; if (!rows) return send(404, { code: 'PGRST205' });
  const q = url.searchParams; const body = raw.length ? JSON.parse(raw) : null;
  const prefer = req.headers.prefer ?? '';
  if (req.method === 'GET') {
    let out = rows.filter((r) => matchesFilters(r, q));
    const order = q.get('order'); if (order) { const [col, dir] = order.split('.'); out = out.slice().sort((x, y) => (String(x[col]) < String(y[col]) ? -1 : 1) * (dir === 'desc' ? -1 : 1)); }
    if (table === 'calls') out = out.map((r) => ({ ...r, likes: [{ count: db.likes.filter((l) => l.call_id === r.id).length }] })).sort((x, y) => y.id - x.id);
    if (q.get('limit')) out = out.slice(0, Number(q.get('limit')));
    return send(200, out);
  }
  if (req.method === 'POST') {
    const items = Array.isArray(body) ? body : [body];
    const made = [];
    for (const it of items) {
      if (table === 'likes' && !db.calls.some((c) => c.id === it.call_id)) return send(409, { code: '23503' });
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
await call('/profile', { method: 'PUT', token: eveTok, body: { wallet_address: ADMIN_WALLET, username: 'eve', bio: '', avatar_url: null } });
r = await call('/me/role', { token: eveTok }); check('suplantar la wallet del admin en el perfil NO da rol admin', r.json.isAdmin === false, JSON.stringify(r));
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

if (B2) {
  console.log('\n--- Sin TREASURY_WALLET ---');
  const call2nd = async (path, o = {}) => { const rr = await fetch(`${B2}/api${path}`, { method: o.method ?? 'GET', headers: { ...(o.token ? { authorization: `Bearer ${o.token}` } : {}), 'content-type': 'application/json' }, body: o.body ? JSON.stringify(o.body) : undefined }); return { status: rr.status, json: await rr.json().catch(() => null) }; };
  r = await call2nd('/fees'); check('sin tesorería: configured=false y treasury=null', r.status === 200 && r.json.configured === false && r.json.treasury === null, JSON.stringify(r));
  r = await call2nd('/fees/intent', { method: 'POST', token: alice, body: { kind: 'verification', target: 'account' } }); check('sin tesorería: intent -> 503', r.status === 503, JSON.stringify(r));
  r = await call2nd('/verification-requests', { method: 'POST', token: alice, body: { target: 'account', wallet: aliceW, signature: b58(64) } }); check('sin tesorería: pagar -> 503', r.status === 503);
}
console.log(failed ? `\n${failed} FALLOS` : '\nTODO OK');
mock.close(); process.exit(failed ? 1 : 0);
