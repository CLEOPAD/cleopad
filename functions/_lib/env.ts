export interface Env {
  /** https://<project-ref>.supabase.co */
  SUPABASE_URL?: string;
  /** Secret: service_role key (solo en el servidor, nunca en el frontend). */
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** Opcional: sobrescribe el app id de Privy. */
  PRIVY_APP_ID?: string;
  /** Opcional: RPC de Solana propio (p. ej. Helius, plan gratis) para más cuota. */
  SOLANA_RPC_URL?: string;
  /** Opcional (solo pruebas locales): JWKS alternativo. */
  PRIVY_JWKS_URL?: string;
}

export const DEFAULT_PRIVY_APP_ID = 'cmun0nkpw00640cjwdvfbdbn0';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
