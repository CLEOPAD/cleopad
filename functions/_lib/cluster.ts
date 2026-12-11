// Red de Solana por petición. Por defecto mainnet (producción sin cambios).
// Devnet si SOLANA_CLUSTER=devnet o si el host empieza por "devnet." (devnet.cleopad.pages.dev).
import type { Env } from './env';

export const DEVNET_PUBLIC_RPCS = ['https://api.devnet.solana.com'];
export const isDevnet = (env: Env) => env.SOLANA_CLUSTER === 'devnet';

export function withCluster(request: Request, env: Env): Env {
  let host = '';
  try { host = new URL(request.url).hostname; } catch { /* sin host */ }
  if (env.SOLANA_CLUSTER !== 'devnet' && !host.startsWith('devnet.')) return env;
  return {
    ...env,
    SOLANA_CLUSTER: 'devnet',
    // RPC de devnet: secreto DEVNET_RPC_URL (p. ej. Helius devnet) o el público de Solana. Nunca el RPC de mainnet.
    SOLANA_RPC_URL: env.DEVNET_RPC_URL?.trim() || DEVNET_PUBLIC_RPCS[0],
    SOLANA_RPC_STRICT: '0',
    // Config DBC de devnet (nunca la de mainnet guardada en Supabase).
    DBC_CONFIG: env.DEVNET_DBC_CONFIG?.trim() || '',
  };
}
