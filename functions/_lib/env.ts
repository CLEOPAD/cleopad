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
  /** Opcional: si es "1", solo se usa SOLANA_RPC_URL (sin RPC públicos de respaldo). */
  SOLANA_RPC_STRICT?: string;

  // ---- Admin único (se comprueba SOLO en el servidor) ----
  /** Ids de usuario de Privy con rol admin, separados por comas (did:privy:...). */
  ADMIN_PRIVY_IDS?: string;
  /** Emails admin, separados por comas. Se comparan con los emails vinculados en Privy (no con lo que escriba el cliente). */
  ADMIN_EMAILS?: string;
  /** Wallets Solana admin extra, separadas por comas (la tesorería ya cuenta sola). Requiere token de identidad o PRIVY_APP_SECRET. */
  ADMIN_WALLETS?: string;
  /** Secret: app secret de Privy (dashboard → Settings → Basics). Hace falta para confirmar email/wallet vía API si el JWT no trae las cuentas vinculadas. */
  PRIVY_APP_SECRET?: string;
  /** Opcional (solo pruebas locales): base de la API REST de Privy. */
  PRIVY_API_URL?: string;

  // ---- Comisiones en SOL ----
  /** Wallet Solana que recibe las comisiones. Sin ella, las comisiones aparecen como "no configurado". */
  TREASURY_WALLET?: string;
  /** SOL por solicitud de verificación (token o cuenta). Por defecto 0.1. */
  FEE_VERIFICATION_SOL?: string;
  /** SOL por enviar un borrador de lanzamiento. Por defecto 0.05. */
  FEE_LAUNCH_SOL?: string;
  /** SOL por destacar (boost) una call. Por defecto 0.02. */
  FEE_BOOST_SOL?: string;

  // ---- Trading (Jupiter) ----
  /** Base de la API de Jupiter. Por defecto https://lite-api.jup.ag (sin key). */
  JUPITER_API_URL?: string;
  /** Opcional: API key de Jupiter (portal.jup.ag); si existe se usa https://api.jup.ag. */
  JUPITER_API_KEY?: string;
  /** Comisión de plataforma en swaps, en puntos básicos (50 = 0.5%). Máx. 300. */
  SWAP_FEE_BPS?: string;
  /** Parte de la comisión de swaps que se acredita al referidor, en bps de la comisión (2500 = 25%). */
  REFERRAL_SHARE_BPS?: string;
  // ---- Pagos automáticos de referidos (wallet caliente; NO es la tesorería) ----
  /** Secret (solo en el cron): clave de la wallet de pagos, base64 de 64 bytes (semilla+pública) o JSON [..64 bytes..]. */
  PAYOUT_WALLET_SECRET?: string;
  /** Dirección pública de la wallet de pagos (no secreta): el panel admin la usa para mostrar saldo. */
  PAYOUT_WALLET_ADDRESS?: string;
  /** Mínimo a pagar a un referidor, en SOL. Por defecto 0.01. */
  PAYOUT_MIN_SOL?: string;
  /** Tope por ejecución del cron, en SOL. Por defecto 0.25. */
  PAYOUT_MAX_SOL_PER_RUN?: string;
  /** Tope en 24 h móviles, en SOL. Por defecto 1. */
  PAYOUT_MAX_SOL_PER_DAY?: string;
  /** SOL que la wallet de pagos nunca gasta (renta + comisiones de red). Por defecto 0.01. */
  PAYOUT_RESERVE_SOL?: string;
  /** Cuánto espera el cron la confirmación de cada pago antes de dejarlo a la conciliación (ms). Por defecto 20000. */
  PAYOUT_CONFIRM_WAIT_MS?: string;
  /** Solo pruebas locales: base alternativa de DexScreener. */
  DEXSCREENER_API_URL?: string;
}

export const DEFAULT_PRIVY_APP_ID = 'cmx6xq67b00bv0ijs1oct4w30';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
