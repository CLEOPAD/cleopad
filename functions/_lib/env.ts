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
  /** Red: "devnet" o mainnet (por defecto). También se activa devnet por el host devnet.* (ver cluster.ts). */
  SOLANA_CLUSTER?: string;
  /** Secreto opcional: RPC de devnet (p. ej. Helius devnet). */
  DEVNET_RPC_URL?: string;
  /** Dirección de la config DBC de devnet. */
  DEVNET_DBC_CONFIG?: string;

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
  /** Reparto de comisiones: "referred" (por defecto: solo si quien paga tiene referidor) o "all" (siempre). */
  FEE_SPLIT_MODE?: string;
  // ---- Web Push (VAPID, gratis) ----
  /** Clave pública VAPID (base64url, 65 bytes). No secreta: también la usa el navegador para suscribirse. */
  VAPID_PUBLIC_KEY?: string;
  /** Secret (solo cron): clave privada VAPID (base64url, 32 bytes). */
  VAPID_PRIVATE_KEY?: string;
  /** Contacto VAPID, p. ej. mailto:tu@correo.com */
  VAPID_SUBJECT?: string;
  /** Solo pruebas locales: base alternativa de GeckoTerminal (gráficos / API on-chain de CoinGecko). */
  GECKOTERMINAL_API_URL?: string;
  /** Base de la API pública de CoinGecko (precios, logos y respaldo de velas). Por defecto https://api.coingecko.com/api/v3 */
  COINGECKO_API_URL?: string;
  /** Opcional: clave demo o pro de CoinGecko (cabecera x-cg-demo-api-key o x-cg-pro-api-key). */
  COINGECKO_API_KEY?: string;
  TOKENLIST_BASE_URL?: string;
  // ---- Lanzamientos reales: Meteora Dynamic Bonding Curve (DBC) ----
  /** Dirección de la config DBC de CLEOPAD (la crea UNA vez el fundador desde Admin → Lanzamientos; también se guarda en Supabase). */
  DBC_CONFIG?: string;
  /** Total de tarifa de lanzamiento en SOL (incluye la tarifa on-chain de la curva). Por defecto 0.01 = solo la curva, sin recorte de CLEOPAD. */
  FEE_DBC_LAUNCH_SOL?: string;
  /** Tarifa de creación que cobra la propia curva on-chain (se fija al crear la config; 90 % para CLEOPAD). Por defecto 0.01 SOL. */
  DBC_POOL_CREATION_FEE_SOL?: string;
  /** SOL a reunir en la curva para graduar (migrar a DAMM v2). Por defecto 85 (como Pump.fun). */
  DBC_MIGRATION_SOL?: string;
  /** % del suministro que queda para la liquidez al graduar. Por defecto 20.7 (≈ Pump.fun). */
  DBC_PCT_ON_MIGRATION?: string;
  /** Comisión de trading al inicio (anti-sniper) y final, en bps. Por defecto 500 → 150. */
  DBC_START_FEE_BPS?: string;
  DBC_END_FEE_BPS?: string;
  /** % de la comisión de trading (sin protocolo) que se lleva el creador de la moneda. Por defecto 30. */
  DBC_CREATOR_FEE_PCT?: string;
  /** Tope de compra inicial del creador (dev buy), en SOL. Por defecto 5. */
  DBC_MAX_DEV_BUY_SOL?: string;
  /** URL pública de la app (metadatos de los tokens y perfil de socio en Meteora). */
  SITE_URL?: string;
  /** Cron: activo por defecto; ponlo en "0" para desactivarlo. Migra a DAMM v2 una curva completa que el keeper de Meteora no migró en 10 min (paga la wallet de pagos). */
  DBC_AUTO_MIGRATE?: string;
  /** Cron: mínimo de comisiones DBC a cobrar automáticamente, en SOL (solo si la wallet de pagos es la feeClaimer). Por defecto 0.02. */
  DBC_AUTO_CLAIM_MIN_SOL?: string;
  /** Colchón operativo de la wallet de pagos en SOL (por defecto 0.1): por debajo, las comisiones la rellenan; por encima, el cron barre el excedente a la tesorería. */
  HOT_TARGET_SOL?: string;
  /** Cron: SOL mínimos en la wallet de pagos para crear sola la config DBC (por defecto 0.015). */
  DBC_BOOTSTRAP_MIN_SOL?: string;
  /** Cron: excedente mínimo (SOL) para barrer a la tesorería (por defecto 0.01). */
  SWEEP_MIN_SOL?: string;
  /** Solo pruebas locales: base alternativa de DexScreener. */
  DEXSCREENER_API_URL?: string;
}

export const DEFAULT_PRIVY_APP_ID = 'cmx6xq67b00bv0ijs1oct4w30';

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
