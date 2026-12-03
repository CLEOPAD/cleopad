// Pruebas unitarias sin red: reparto de comisiones (planSplit) y Web Push (cifrado aes128gcm + firma VAPID).
// Uso: node test/unit.mjs
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createECDH, createPublicKey, createVerify, createDecipheriv, hkdfSync, generateKeyPairSync } from 'node:crypto';

const dir = mkdtempSync(join(tmpdir(), 'cleopad-unit-'));
let failed = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : extra}`); if (!ok) failed++; };
try {
  const bundle = async (entry, out) => { await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile: join(dir, out), logLevel: 'silent' }); return import(pathToFileURL(join(dir, out)).href); };
  const split = await bundle('functions/_lib/split.ts', 'split.mjs');
  const wp = await bundle('functions/_lib/webpush.ts', 'webpush.mjs');

  console.log('\n--- planSplit (reparto y renta mínima) ---');
  const { planSplit, RENT_EXEMPT_MIN } = split;
  const T = 'BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p', H = '2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7';
  const base = { shareBps: 2500, split: true, treasury: T, payout: H, treasuryBalance: 5e9, payoutBalance: 0 };
  const sum = (p) => p.transfers.reduce((a, t) => a + t.lamports, 0);
  check('RENT_EXEMPT_MIN = 890880', RENT_EXEMPT_MIN === 890_880);
  let p = planSplit({ ...base, fee: 100_000_000 });
  check('100M: 25M a la hot wallet y 75M a tesorería', p.payoutLamports === 25_000_000 && p.treasuryLamports === 75_000_000 && sum(p) === 100_000_000, JSON.stringify(p));
  p = planSplit({ ...base, fee: 1_000_000 });
  check('1M: la parte (250k) < renta: sube la hot wallet a 890 880 y el resto a tesorería', p.payoutLamports === 890_880 && sum(p) === 1_000_000, JSON.stringify(p));
  p = planSplit({ ...base, fee: 500_000 });
  check('500k < renta mínima: todo a tesorería (la parte queda como deuda)', p.payoutLamports === 0 && p.treasuryLamports === 500_000 && p.transfers.length === 1, JSON.stringify(p));
  p = planSplit({ ...base, fee: 500_000, payoutBalance: 600_000 });
  check('hot wallet con 600k + 125k ≥ renta: reparto normal sin arranque', p.payoutLamports === 125_000 || p.payoutLamports >= 290_880, JSON.stringify(p));
  p = planSplit({ ...base, fee: 4_000_000, payoutBalance: 2_000_000 });
  check('hot wallet ya con saldo: 25 % exacto', p.payoutLamports === 1_000_000, JSON.stringify(p));
  p = planSplit({ ...base, fee: 100_000_000, split: false });
  check('sin reparto (pagador sin referidor): todo a tesorería', p.transfers.length === 1 && p.transfers[0].to === T, JSON.stringify(p));
  p = planSplit({ ...base, fee: 100_000_000, payout: null });
  check('sin hot wallet configurada: todo a tesorería', p.payoutLamports === 0 && sum(p) === 100_000_000);
  p = planSplit({ ...base, fee: 2_000_000, treasuryBalance: 0, shareBps: 100 });
  check('tesorería vacía: su parte debe ser ≥ renta o todo va a la hot wallet', p.treasuryLamports === 0 || p.treasuryLamports >= RENT_EXEMPT_MIN, JSON.stringify(p));
  for (const fee of [1, 5_000, 890_879, 890_880, 1_000_000, 3_333_333, 1e9]) for (const pb of [0, 1, 890_880, 5e6]) for (const tb of [0, 5e9]) {
    if (tb === 0 && fee < RENT_EXEMPT_MIN && pb + fee < RENT_EXEMPT_MIN) continue; // ninguna cuenta puede recibirla: imposible para cualquier plan
    const q = planSplit({ ...base, fee, payoutBalance: pb, treasuryBalance: tb });
    const okSum = sum(q) === fee;
    const okHot = q.payoutLamports === 0 || pb + q.payoutLamports >= RENT_EXEMPT_MIN;
    const okTre = q.treasuryLamports === 0 || tb + q.treasuryLamports >= RENT_EXEMPT_MIN;
    if (!okSum || !okHot || !okTre) { check(`invariantes fee=${fee} hot=${pb} tre=${tb}`, false, JSON.stringify(q)); }
  }
  check('invariantes: suma exacta y ninguna cuenta queda bajo la renta (barrido de casos)', failed === 0);

  console.log('\n--- Colchón operativo de la wallet de pagos (auto-arranque) ---');
  const TARGET = 100_000_000;
  p = planSplit({ ...base, split: false, fee: 40_000_000, payoutBalance: 0, payoutTarget: TARGET });
  check('sin referidor y wallet vacía: toda la comisión (40M) rellena el colchón', p.payoutLamports === 40_000_000 && p.treasuryLamports === 0 && p.reason.includes('colchón'), JSON.stringify(p));
  p = planSplit({ ...base, split: false, fee: 40_000_000, payoutBalance: 80_000_000, payoutTarget: TARGET });
  check('colchón a 20M de llenarse: 20M a la wallet y 20M a tesorería', p.payoutLamports === 20_000_000 && p.treasuryLamports === 20_000_000, JSON.stringify(p));
  p = planSplit({ ...base, split: false, fee: 40_000_000, payoutBalance: TARGET, payoutTarget: TARGET });
  check('colchón lleno y sin referidor: todo a tesorería', p.payoutLamports === 0 && p.treasuryLamports === 40_000_000, JSON.stringify(p));
  p = planSplit({ ...base, fee: 40_000_000, payoutBalance: 99_000_000, payoutTarget: TARGET });
  check('con referidor y colchón casi lleno: se mantiene el 25 % de referidos (el mayor de los dos)', p.payoutLamports === 10_000_000, JSON.stringify(p));
  p = planSplit({ ...base, split: false, fee: 500_000, payoutBalance: 0, payoutTarget: TARGET });
  check('comisión menor a la renta con wallet vacía: todo a tesorería (no se envía una transferencia inválida)', p.payoutLamports === 0 && p.treasuryLamports === 500_000, JSON.stringify(p));
  p = planSplit({ ...base, split: false, fee: 1_000_000, payoutBalance: 0, payoutTarget: TARGET, treasuryBalance: 0 });
  check('tesorería vacía y comisión de 1M: las dos cuentas quedan válidas', (p.treasuryLamports === 0 || p.treasuryLamports >= RENT_EXEMPT_MIN) && (p.payoutLamports === 0 || p.payoutLamports >= RENT_EXEMPT_MIN), JSON.stringify(p));
  p = planSplit({ ...base, split: false, fee: 40_000_000, payoutBalance: 0 });
  check('sin colchón configurado (payoutTarget ausente): comportamiento anterior', p.payoutLamports === 0 && p.treasuryLamports === 40_000_000);
  for (const fee of [1, 890_879, 1_000_000, 40_000_000, 1e9]) for (const pb of [0, 890_880, 50_000_000, TARGET]) for (const tb of [0, 5e9]) for (const split of [true, false]) {
    if (tb === 0 && fee < RENT_EXEMPT_MIN && pb + fee < RENT_EXEMPT_MIN) continue;
    const q = planSplit({ ...base, fee, payoutBalance: pb, treasuryBalance: tb, split, payoutTarget: TARGET });
    if (sum(q) !== fee || (q.payoutLamports > 0 && pb + q.payoutLamports < RENT_EXEMPT_MIN) || (q.treasuryLamports > 0 && tb + q.treasuryLamports < RENT_EXEMPT_MIN)) check(`invariantes con colchón fee=${fee} hot=${pb} tre=${tb} split=${split}`, false, JSON.stringify(q));
  }
  check('invariantes con colchón: suma exacta y renta mínima en todos los casos', failed === 0);
  const { forwardable } = split;
  check('forwardable: con el colchón lleno se reenvía todo lo cobrado (menos nada)', forwardable(100_000_000, 50_000_000, 100_000_000) === 49_980_000, String(forwardable(100_000_000, 50_000_000, 100_000_000)));
  check('forwardable: con el colchón a medias, lo cobrado lo rellena primero', forwardable(60_000_000, 50_000_000, 100_000_000) === 10_000_000 - 20_000, String(forwardable(60_000_000, 50_000_000, 100_000_000)));
  check('forwardable: nunca negativo ni mayor a lo cobrado', forwardable(0, 50_000_000, 100_000_000) === 0 && forwardable(9e12, 5, 100) === 5);

  console.log('\n--- Web Push: cifrado y VAPID ---');
  const ua = createECDH('prime256v1'); ua.generateKeys();
  const auth = Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: wp.b64uEncode(ua.getPublicKey()), auth: wp.b64uEncode(auth) };
  const msg = JSON.stringify({ title: 'Hola', body: 'Recibiste 0,01 SOL', url: '/?tab=perfil' });
  const body = Buffer.from(await wp.encryptPayload(sub, new TextEncoder().encode(msg)));
  // Descifrado del lado del navegador (RFC 8291)
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), cipher = body.subarray(21 + idlen);
  const secret = ua.computeSecret(asPub);
  const ikm = Buffer.from(hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(cipher.subarray(cipher.length - 16));
  const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
  check('el cuerpo cifrado se descifra con la clave privada del navegador', plain.subarray(0, plain.length - 1).toString() === msg && plain[plain.length - 1] === 2);
  check('cabecera aes128gcm: registro de 4096 y clave pública de 65 bytes', body.readUInt32BE(16) === 4096 && idlen === 65);

  const vk = generateKeyPairSync('ec', { namedCurve: 'P-256' }); const jwk = vk.privateKey.export({ format: 'jwk' });
  const vpub = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]).toString('base64url');
  const env = { VAPID_PUBLIC_KEY: vpub, VAPID_PRIVATE_KEY: jwk.d, VAPID_SUBJECT: 'mailto:test@example.com' };
  let seen = null; const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(null, { status: 201 }); };
  const res = await wp.sendWebPush(env, sub, { title: 'x' });
  globalThis.fetch = async () => new Response(null, { status: 410 });
  const gone = await wp.sendWebPush(env, sub, { title: 'x' });
  globalThis.fetch = realFetch;
  check('sendWebPush: 201 -> ok', res.ok === true && res.status === 201);
  check('sendWebPush: 410 -> suscripción caducada (se borra)', gone.gone === true && gone.ok === false);
  const h = seen.init.headers;
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(h.authorization);
  check('cabecera Authorization con formato vapid t=…, k=<pública>', !!m && m[2] === vpub, h.authorization);
  const [hd, cl, sg] = m[1].split('.');
  const claims = JSON.parse(Buffer.from(cl, 'base64url').toString());
  check('JWT: aud = origen del servicio push, exp futura, sub configurado', claims.aud === 'https://fcm.googleapis.com' && claims.exp > Date.now() / 1000 && claims.sub === 'mailto:test@example.com', JSON.stringify(claims));
  const verify = createVerify('SHA256').update(`${hd}.${cl}`);
  check('JWT: firma ES256 válida con la clave pública VAPID', verify.verify({ key: createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sg, 'base64url')));
  check('encabezados: aes128gcm y TTL', h['content-encoding'] === 'aes128gcm' && Number(h.ttl) > 0);
  const { PUSH_HOSTS } = wp;
  check('allowlist de servicios push: acepta FCM/Mozilla/Apple/Windows', ['https://fcm.googleapis.com/x/1', 'https://updates.push.services.mozilla.com/wpush/v2/1', 'https://web.push.apple.com/Q1', 'https://wns2-par02p.notify.windows.com/w/?token=1'].every((u) => PUSH_HOSTS.test(u)));
  check('allowlist: rechaza http, IPs, localhost y dominios parecidos', ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.com/fcm.googleapis.com/', 'https://googleapis.com.evil.com/x', 'https://169.254.169.254/'].every((u) => !PUSH_HOSTS.test(u)));

  console.log('\n--- Perfil público (nunca un correo) ---');
  const pub = await bundle('functions/_lib/public-profile.ts', 'public-profile.mjs');
  const { looksLikeEmail, publicHandle, publicDisplayName, publicAuthor, redactPublicText } = pub;
  check('detecta correo completo y recortado', looksLikeEmail('sofiamari420@gmail.com') && looksLikeEmail('sofiamari420@gmail....') && looksLikeEmail('user@dominio.co'));
  check('no confunde un handle de X con un correo', !looksLikeEmail('@CLEOPADapp') && !looksLikeEmail('CLEOPADapp') && !looksLikeEmail('usuario-abc123'));
  check('prioriza el username del perfil y añade @', publicHandle({ username: 'CLEOPADapp', storedHandle: 'sofiamari420@gmail.com', userId: 'did:privy:cmx7wnzl1027s0gjs8x0gns8j' }) === '@CLEOPADapp');
  check('si el handle guardado es un correo y no hay perfil, usa alias anónimo', publicHandle({ storedHandle: 'sofiamari420@gmail.com', userId: 'did:privy:mailer' }) === 'usuario-mailer');
  check('conserva un handle ya válido', publicHandle({ storedHandle: '@alice', userId: 'did:privy:alice' }) === '@alice');
  check('en la tarjeta del creador, sin username no se inventa un alias', publicDisplayName({ storedHandle: 'sofiamari420@gmail.com' }) === null);
  const author = publicAuthor({ profile: { privy_user_id: 'did:privy:cmx7wnzl1027s0gjs8x0gns8j', username: 'CLEOPADapp', avatar_url: '/avatars/05.svg' }, storedHandle: 'sofiamari420@gmail.com', userId: 'did:privy:cmx7wnzl1027s0gjs8x0gns8j', founderIds: new Set(['did:privy:cmx7wnzl1027s0gjs8x0gns8j']) });
  check('autor público: handle, foto e insignia de fundador', author.handle === '@CLEOPADapp' && author.avatarUrl === '/avatars/05.svg' && author.isFounder === true, JSON.stringify(author));
  check('redacta correos en notificaciones', redactPublicText('sofiamari420@gmail.com publicó una call') === 'un trader publicó una call');
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} FALLOS` : '\nTODO OK');
process.exit(failed ? 1 : 0);
