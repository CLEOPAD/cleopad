// Genera un par de claves VAPID para Web Push (gratis). Pública → VAPID_PUBLIC_KEY (wrangler.toml); privada → secreto VAPID_PRIVATE_KEY.
import { generateKeyPairSync } from 'node:crypto';
const j = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
const pub = Buffer.concat([Buffer.from([4]), Buffer.from(j.x, 'base64url'), Buffer.from(j.y, 'base64url')]).toString('base64url');
console.log(`VAPID_PUBLIC_KEY=${pub}\nVAPID_PRIVATE_KEY=${j.d}`);
