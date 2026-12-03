// Web Push gratis (sin librerías): VAPID (RFC 8292) + cifrado de mensajes aes128gcm (RFC 8291/8188) con WebCrypto,
// que funciona igual en Cloudflare Workers y Node 20+. No usa servicios de pago: el navegador entrega por FCM/Mozilla/Apple.
import type { Env } from './env';

const te = new TextEncoder();
// Los tipos de workers-types y de DOM difieren en detalles de WebCrypto (p. ej. `public` en ECDH); el comportamiento es el mismo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const subtle: any = crypto.subtle;
export const b64uEncode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const b64uDecode = (s: string) => {
  const pad = s.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
};
const concat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** Solo servicios push de navegadores conocidos: la API no acepta URLs arbitrarias (evita usar el cron como proxy). */
export const PUSH_HOSTS = /^https:\/\/([a-z0-9-]+\.)*(googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//i;

export type PushSubscriptionRow = { endpoint: string; p256dh: string; auth: string };

export const vapidConfigured = (env: Env) => Boolean(env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);

async function vapidHeader(env: Env, endpoint: string): Promise<string> {
  const pub = b64uDecode(env.VAPID_PUBLIC_KEY!);
  const key = await subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', d: env.VAPID_PRIVATE_KEY!, x: b64uEncode(pub.slice(1, 33)), y: b64uEncode(pub.slice(33, 65)), ext: true }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const header = b64uEncode(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64uEncode(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: env.VAPID_SUBJECT || 'mailto:admin@cleopad.app' })));
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(`${header}.${claims}`)));
  return `vapid t=${header}.${claims}.${b64uEncode(sig)}, k=${env.VAPID_PUBLIC_KEY}`;
}

/** Cifra `plaintext` para la suscripción (aes128gcm, un solo registro). Devuelve el cuerpo listo para enviar. */
export async function encryptPayload(sub: PushSubscriptionRow, plaintext: Uint8Array): Promise<Uint8Array> {
  const uaPublic = b64uDecode(sub.p256dh);
  const authSecret = b64uDecode(sub.auth);
  const asKeys = (await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const asPublic = new Uint8Array(await subtle.exportKey('raw', asKeys.publicKey));
  const uaKey = await subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = await subtle.importKey('raw', new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: uaKey }, asKeys.privateKey, 256)), 'HKDF', false, ['deriveBits']);
  // IKM = HKDF(salt=auth, ikm=ecdh, info="WebPush: info\0" || ua || as)
  const ikmKey = await subtle.importKey('raw', new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: authSecret, info: concat(te.encode('WebPush: info\0'), uaPublic, asPublic) }, ecdh, 256)), 'HKDF', false, ['deriveBits']);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('Content-Encoding: aes128gcm\0') }, ikmKey, 128));
  const nonce = new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: te.encode('Content-Encoding: nonce\0') }, ikmKey, 96));
  const aes = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const padded = concat(plaintext, new Uint8Array([2])); // 0x02 = delimitador del último registro
  const cipher = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aes, padded));
  const rs = new Uint8Array(4); new DataView(rs.buffer).setUint32(0, 4096);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

export type PushResult = { ok: boolean; status: number; gone: boolean };

export async function sendWebPush(env: Env, sub: PushSubscriptionRow, payload: unknown, ttlSeconds = 3600): Promise<PushResult> {
  if (!vapidConfigured(env)) return { ok: false, status: 0, gone: false };
  const body = await encryptPayload(sub, te.encode(JSON.stringify(payload)));
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { authorization: await vapidHeader(env, sub.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(ttlSeconds), urgency: 'normal' },
    body,
    signal: AbortSignal.timeout(8_000),
  }).catch(() => null);
  const status = res?.status ?? 0;
  return { ok: status >= 200 && status < 300, status, gone: status === 404 || status === 410 };
}
