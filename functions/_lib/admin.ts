// Rol de admin único. Se decide SOLO en el servidor a partir del JWT verificado de Privy.
import type { Env } from './env';
import { BASE58 } from './market';

const list = (raw: string | undefined) => (raw ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export const adminIds = (env: Env) => list(env.ADMIN_PRIVY_IDS);
export const adminWallets = (env: Env) => list(env.ADMIN_WALLETS).filter((w) => BASE58.test(w));

/** Wallets Solana vinculadas al usuario según la API de Privy (fuente de verdad; requiere PRIVY_APP_SECRET). */
export async function privyLinkedWallets(userId: string, env: Env): Promise<string[]> {
  if (!env.PRIVY_APP_SECRET) return [];
  const appId = env.PRIVY_APP_ID || 'cmun0nkpw00640cjwdvfbdbn0';
  const base = env.PRIVY_API_URL || 'https://auth.privy.io';
  try {
    const response = await fetch(`${base}/api/v1/users/${encodeURIComponent(userId)}`, {
      headers: { 'privy-app-id': appId, authorization: `Basic ${btoa(`${appId}:${env.PRIVY_APP_SECRET}`)}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return [];
    const user = (await response.json()) as { linked_accounts?: { type?: string; address?: string; chain_type?: string }[] };
    return (user.linked_accounts ?? []).filter((a) => a.type === 'wallet' && a.address && (!a.chain_type || a.chain_type === 'solana')).map((a) => a.address as string);
  } catch {
    return [];
  }
}

export async function isAdminUser(userId: string | null, env: Env): Promise<boolean> {
  if (!userId) return false;
  if (adminIds(env).includes(userId)) return true;
  const wallets = adminWallets(env);
  if (wallets.length === 0) return false;
  const linked = await privyLinkedWallets(userId, env);
  return linked.some((w) => wallets.includes(w));
}
