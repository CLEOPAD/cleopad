// Prueba de extremo a extremo local: JWKS de Privy falso + PostgREST/Storage simulado.
// Uso: node test/e2e.mjs   (arranca el mock en :9999; wrangler debe usar .dev.vars apuntando a él)
import http from 'node:http';
import { generateKeyPair, exportJWK, SignJWT } from 'jose';

const { publicKey, privateKey } = await generateKeyPair('ES256');
const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
const APP = 'cmun0nkpw00640cjwdvfbdbn0';
const sign = (sub, { aud = APP, iss = 'privy.io', exp = '1h' } = {}) =>
  new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(sub).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(privateKey);

const db = { calls: [], likes: [], saved_tokens: [], launch_drafts: [], usuarios: [] };
let nextId = 1;
const mock = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)); };
  if (url.pathname === '/jwks') return send(200, { keys: [jwk] });
  if (req.headers.apikey !== 'testkey') return send(401, { message: 'bad key' });
  const chunks = []; for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks);
  if (url.pathname.startsWith('/storage/v1/object/avatars/')) return send(200, { Key: 'ok', bytes: raw.length });
  const table = url.pathname.replace('/rest/v1/', '');
  const rows = db[table]; if (!rows) return send(404, { code: 'PGRST205' });
  const q = url.searchParams; const body = raw.length ? JSON.parse(raw) : null;
  const eq = (k) => (q.get(k) ?? '').replace(/^eq\./, '');
  if (req.method === 'GET') {
    let out = rows.filter((r) => (!q.get('id') || String(r.id) === eq('id')) && (!q.get('user_id') || r.user_id === eq('user_id')) && (!q.get('privy_user_id') || r.privy_user_id === eq('privy_user_id')) && (!q.get('call_id') || q.get('call_id').startsWith('in.') ? true : String(r.call_id) === eq('call_id')));
    if (table === 'calls') out = out.map((r) => ({ ...r, likes: [{ count: db.likes.filter((l) => l.call_id === r.id).length }] })).sort((a, b) => b.id - a.id);
    return send(200, out);
  }
  if (req.method === 'POST') {
    const items = Array.isArray(body) ? body : [body];
    const made = items.map((it) => {
      if (table === 'likes' || table === 'saved_tokens') { const key = table === 'likes' ? ['call_id', 'user_id'] : ['user_id', 'token_address']; if (rows.some((r) => key.every((k) => r[k] === it[k]))) return null; if (table === 'likes' && !db.calls.some((c) => c.id === it.call_id)) return 'fk'; }
      if (table === 'usuarios') { const ex = rows.find((r) => r.privy_user_id === it.privy_user_id); if (ex) { Object.assign(ex, it); return ex; } }
      const row = { ...(['calls', 'launch_drafts'].includes(table) ? { id: nextId++ } : {}), created_at: new Date().toISOString(), ...it };
      rows.push(row); return row;
    });
    if (made.includes('fk')) return send(409, { code: '23503' });
    return (req.headers.prefer ?? '').includes('representation') ? send(201, made.filter(Boolean)) : send(201);
  }
  if (req.method === 'DELETE') {
    const before = rows.length;
    for (let i = rows.length - 1; i >= 0; i--) { const r = rows[i]; if ((!q.get('call_id') || String(r.call_id) === eq('call_id')) && (!q.get('user_id') || r.user_id === eq('user_id')) && (!q.get('token_address') || r.token_address === eq('token_address'))) rows.splice(i, 1); }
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
console.log(failed ? `\n${failed} FALLOS` : '\nTODO OK');
mock.close(); process.exit(failed ? 1 : 0);
