// Rol de admin. Se decide SOLO en el servidor a partir del JWT verificado de Privy
// (y, si hace falta, de la API de Privy). El navegador nunca lo decide.
import type { Env } from './env';
import { DEFAULT_PRIVY_APP_ID } from './env';
import { BASE58 } from './market';
import { accountsFromAuthHeader, type PrivyAccounts } from './privy';
import { treasuryOf } from './fees';

const list = (raw: string | undefined) => (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const emptyAccounts = (): PrivyAccounts => ({ wallets: [], emails: [] });
const merge = (a: PrivyAccounts, b: PrivyAccounts): PrivyAccounts => ({
  wallets: [...new Set([...a.wallets, ...b.wallets])],
  emails: [...new Set([...a.emails, ...b.emails])],
});

export const adminIds = (env: Env) => list(env.ADMIN_PRIVY_IDS);
export const adminEmails = (env: Env) => list(env.ADMIN_EMAILS).map((e) => e.toLowerCase()).filter((e) => e.includes('@'));

/** Wallets admin: la tesorería siempre cuenta (bootstrap sin did:privy) + ADMIN_WALLETS. */
export function adminWallets(env: Env): string[] {
  const treasury = treasuryOf(env);
  return [...new Set([...(treasury ? [treasury] : []), ...list(env.ADMIN_WALLETS).filter((w) => BASE58.test(w))])];
}

type PrivyUser = { linked_accounts?: { type?: string; address?: string; email?: string; chain_type?: string; chainType?: string }[] };

function accountsFromPrivyUser(user: PrivyUser): PrivyAccounts {
  const out = emptyAccounts();
  for (const a of user.linked_accounts ?? []) {
    const chain = a.chain_type ?? a.chainType;
    if (a.type === 'wallet' && a.address && BASE58.test(a.address) && (!chain || chain === 'solana')) out.wallets.push(a.address);
    const email = (a.type === 'email' ? a.address : a.email)?.trim().toLowerCase();
    if (email?.includes('@')) out.emails.push(email);
  }
  return { wallets: [...new Set(out.wallets)], emails: [...new Set(out.emails)] };
}

/** Cuentas vinculadas según la API de Privy (fuente de verdad; requiere PRIVY_APP_SECRET). */
export async function privyUserAccounts(userId: string, env: Env): Promise<PrivyAccounts> {
  if (!env.PRIVY_APP_SECRET) return emptyAccounts();
  const appId = env.PRIVY_APP_ID || DEFAULT_PRIVY_APP_ID;
  const base = env.PRIVY_API_URL || 'https://auth.privy.io';
  try {
    const response = await fetch(`${base}/api/v1/users/${encodeURIComponent(userId)}`, {
      headers: { 'privy-app-id': appId, authorization: `Basic ${btoa(`${appId}:${env.PRIVY_APP_SECRET}`)}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return emptyAccounts();
    return accountsFromPrivyUser((await response.json()) as PrivyUser);
  } catch {
    return emptyAccounts();
  }
}

/** Wallets Solana vinculadas al usuario (API de Privy; requiere PRIVY_APP_SECRET). */
export async function privyLinkedWallets(userId: string, env: Env): Promise<string[]> {
  return (await privyUserAccounts(userId, env)).wallets;
}

/**
 * El usuario es admin si:
 *  - su id está en ADMIN_PRIVY_IDS, o
 *  - una wallet Solana vinculada (en el token de identidad o en la API de Privy) es la tesorería o está en ADMIN_WALLETS, o
 *  - un email vinculado está en ADMIN_EMAILS.
 * La wallet del perfil la escribe el cliente y no se usa.
 * Sin token de identidad (sin linked_accounts) ni PRIVY_APP_SECRET, solo aplica ADMIN_PRIVY_IDS.
 */
export async function isAdminUser(userId: string | null, env: Env, request?: Request): Promise<boolean> {
  if (!userId) return false;
  if (adminIds(env).includes(userId)) return true;
  const wallets = adminWallets(env);
  const emails = adminEmails(env);
  if (wallets.length === 0 && emails.length === 0) return false;
  const fromToken = request ? await accountsFromAuthHeader(request, env) : emptyAccounts();
  const fromApi = await privyUserAccounts(userId, env);
  const acc = merge(fromToken, fromApi);
  return acc.wallets.some((w) => wallets.includes(w)) || acc.emails.some((e) => emails.includes(e));
}
