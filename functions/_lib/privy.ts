import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { DEFAULT_PRIVY_APP_ID, HttpError, type Env } from './env';
import { BASE58 } from './market';

const jwksCache = new Map<string, JWTVerifyGetKey>();

function jwksFor(url: string) {
  let jwks = jwksCache.get(url);
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(url));
    jwksCache.set(url, jwks);
  }
  return jwks;
}

export type PrivyAccounts = { wallets: string[]; emails: string[] };

type Linked = { type?: string; address?: string; email?: string; chain_type?: string; chainType?: string };

/** Cuentas vinculadas embebidas en el JWT (token de identidad de Privy). Un access token normal suele no traerlas. */
export function accountsFromPayload(payload: JWTPayload): PrivyAccounts {
  const raw = (payload.linked_accounts ?? payload.linkedAccounts) as Linked[] | undefined;
  const wallets: string[] = [];
  const emails: string[] = [];
  const addEmail = (value?: string) => {
    const e = value?.trim().toLowerCase();
    if (e?.includes('@')) emails.push(e);
  };
  for (const a of raw ?? []) {
    const chain = a.chain_type ?? a.chainType;
    if (a.type === 'wallet' && a.address && BASE58.test(a.address) && (!chain || chain === 'solana')) wallets.push(a.address);
    if (a.type === 'email') addEmail(a.address ?? a.email);
    else addEmail(a.email);
  }
  if (typeof payload.email === 'string') addEmail(payload.email);
  return { wallets: [...new Set(wallets)], emails: [...new Set(emails)] };
}

async function verifyPayload(token: string, env: Env): Promise<JWTPayload> {
  const appId = env.PRIVY_APP_ID || DEFAULT_PRIVY_APP_ID;
  const jwksUrl = env.PRIVY_JWKS_URL || `https://auth.privy.io/api/v1/apps/${appId}/jwks.json`;
  const { payload } = await jwtVerify(token, jwksFor(jwksUrl), { issuer: 'privy.io', audience: appId });
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('sin sub');
  return payload;
}

/** Si el Bearer es un token de identidad, devuelve wallets y emails; si no, listas vacías. Nunca lanza. */
export async function accountsFromAuthHeader(request: Request, env: Env): Promise<PrivyAccounts> {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return { wallets: [], emails: [] };
  try {
    return accountsFromPayload(await verifyPayload(token, env));
  } catch {
    return { wallets: [], emails: [] };
  }
}

/** Verifica el token de acceso (o de identidad) de Privy (JWT ES256) y devuelve el id de usuario (`did:privy:...`). */
export async function verifyPrivyUser(request: Request, env: Env, required: true): Promise<string>;
export async function verifyPrivyUser(request: Request, env: Env, required: false): Promise<string | null>;
export async function verifyPrivyUser(request: Request, env: Env, required: boolean): Promise<string | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) {
    if (required) throw new HttpError(401, 'Se requiere una sesión de Privy válida.');
    return null;
  }
  try {
    return (await verifyPayload(token, env)).sub as string;
  } catch {
    if (required) throw new HttpError(401, 'La sesión de Privy no es válida o expiró. Vuelve a iniciar sesión.');
    return null;
  }
}
