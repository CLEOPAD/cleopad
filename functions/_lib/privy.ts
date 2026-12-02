import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import { DEFAULT_PRIVY_APP_ID, HttpError, type Env } from './env';

const jwksCache = new Map<string, JWTVerifyGetKey>();

function jwksFor(url: string) {
  let jwks = jwksCache.get(url);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(url));
    jwksCache.set(url, jwks);
  }
  return jwks;
}

/** Verifica el token de acceso de Privy (JWT ES256) y devuelve el id de usuario (`did:privy:...`). */
export async function verifyPrivyUser(request: Request, env: Env, required: true): Promise<string>;
export async function verifyPrivyUser(request: Request, env: Env, required: false): Promise<string | null>;
export async function verifyPrivyUser(request: Request, env: Env, required: boolean): Promise<string | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    if (required) throw new HttpError(401, 'Se requiere una sesión de Privy válida.');
    return null;
  }
  const appId = env.PRIVY_APP_ID || DEFAULT_PRIVY_APP_ID;
  const jwksUrl = env.PRIVY_JWKS_URL || `https://auth.privy.io/api/v1/apps/${appId}/jwks.json`;
  try {
    const { payload } = await jwtVerify(token, jwksFor(jwksUrl), { issuer: 'privy.io', audience: appId });
    if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('sin sub');
    return payload.sub;
  } catch {
    if (required) throw new HttpError(401, 'La sesión de Privy no es válida o expiró. Vuelve a iniciar sesión.');
    return null;
  }
}
