# CLEOPAD — paquete de mudanza

Documento para un bot o computador **nuevo y vacío**. El usuario puede pasar el trabajo a un Grok Bot en la cuenta de @CleopadApp. Este archivo no contiene claves.

## 1. Qué es

CLEOPAD es una terminal y launchpad de memecoins de Solana, **en español y pensada para el celular**, «algo grande para la comunidad hispana». Sitio en vivo: https://cleopad.pages.dev

La app no despliega contratos propios: los lanzamientos usan la curva de bonding de **Meteora DBC** (ya auditada). Los swaps van por **Jupiter**. El login es **Privy** (correo o X, sin contraseña de la app).

## 2. Stack

| Pieza | Dato |
|---|---|
| Frontend | Vite + React, PWA, `/workspace/cleopad` (git branch **`master`**) |
| API | Cloudflare Pages Functions: `functions/api/[[path]].ts` |
| Proyecto Pages | `cleopad` → producción en `https://cleopad.pages.dev` |
| Cron | Worker `cleopad-cron` (`workers/cron/`), crons `*/5` (alertas/push) y `*/15` (pagos, sync DBC, barrido) |
| Base de datos | Supabase proyecto **`eaefdquezqcxpnhmxupp`** (`https://eaefdquezqcxpnhmxupp.supabase.co`). Todas las tablas con RLS **sin políticas**: solo `service_role` lee o escribe. |
| Auth | Privy (app id público en `wrangler.toml` / `VITE_PRIVY_APP_ID`) |
| RPC | Secreto `SOLANA_RPC_URL` (Helius) en Pages y en el cron. El cliente **nunca** ve esa clave: usa publicnode / mainnet-beta y, para el precio en vivo, `/api/tokens/:mint/live`. |
| Curva | Meteora DBC config **`ASTahW8hYeNQBWAF8gjcBZVUai6ZUqgFZWBXbFQrtvGY`** (también en `dbc_settings` de Supabase si falta la var) |
| Wallet de pagos (hot, pubkey) | `2rqtkwvyPJb1tdeVqdyBBiywQd5xUbd533XfjCnk9Mc7` — feeClaimer de la config; su **clave secreta** no está en git |
| Tesorería (pubkey) | `BCxX3UFEFhyjSgsWAsw5uBmsKEmPQWFxvxs9bpJqmc6p` — **no tenemos su clave** |
| Moneda de la casa | mint **`FkMBsTNW42UW942TArUJDxx79gahEUNdTJzLZ7XM2wuC`** (CLEOPAD) |

Costo de infra: se mantiene en **$0** (plan free de Pages, Supabase, Helius, Privy).

## 3. Cómo desplegar

```bash
cd cleopad
npm ci
npm run typecheck
npm run build
# Producción: el git es `master`, pero Pages debe ir a la rama `main`:
npx wrangler pages deploy dist --project-name cleopad --branch main
# Cron (no se publica con Pages):
npx wrangler deploy --config workers/cron/wrangler.toml
```

En el computador nuevo hace falta `wrangler login` con la **misma cuenta de Cloudflare** donde ya está el proyecto `cleopad`. No crear un proyecto nuevo. Tras el login, los secretos que ya están en el dashboard siguen ahí.

## 4. Migraciones de Supabase

Carpeta: `supabase/migrations/`. **Los ejecutores no pueden correr SQL.** Se aplican a mano en el SQL Editor:

https://supabase.com/dashboard/project/eaefdquezqcxpnhmxupp/sql/new

Pegar el archivo por el portapapeles (`xclip`, `DISPLAY :1` o `:9`); teclear el SQL rompe los corchetes. Ya aplicadas (no repetir a menos que un entorno esté vacío):

| Archivo | Qué hace |
|---|---|
| `001_cleopad.sql` | Esquema base |
| `002_admin_fees.sql` | Admin, verificados, pagos de comisiones |
| `003_trading_social.sql` | Swaps, follows, alertas, referidos |
| `004_payouts.sql` | Pagos automáticos de referidos |
| `005_roles_push_split.sql` | Roles (moderador), Web Push, reparto |
| `006_token_logos.sql` | Caché de logos |
| `007_dbc_launches.sql` | Lanzamientos DBC |
| `008_launch_images_autopilot.sql` | Imágenes editables / ocultables, piloto automático |
| `009_service_role_grants.sql` | Grants a `service_role` |
| `010_public_author_handles.sql` | Handles públicos (nunca el correo) |
| `011_chat_traders.sql` | Chat por token, traders |
| `012_call_social.sql` | Likes, comentarios y vistas en Calls |

Si se añade una migración nueva, el número siguiente es **013**, idempotente, y hay que aplicarla en ese editor.

## 5. Secretos y variables (solo NOMBRES)

**Nunca** subir valores a git, ni imprimirlos en el chat, ni meterlos en este documento. En local viven en `.dev.vars` y `.secrets` (ignorados por git). En producción: Cloudflare → Pages → `cleopad` → Settings → Variables and Secrets, y lo mismo en el Worker `cleopad-cron` (`wrangler secret put NOMBRE --config workers/cron/wrangler.toml`).

### Secretos (valores privados)

| Nombre | Dónde |
|---|---|
| `SUPABASE_SERVICE_ROLE_KEY` | Pages **y** cron |
| `PRIVY_APP_SECRET` | Pages **y** cron (dashboard de Privy → App settings) |
| `SOLANA_RPC_URL` | Pages **y** cron (URL de Helius; en el box viejo también existía `HELIUS_API_KEY` para armarla). **Nunca** exponerla al cliente. |
| `PAYOUT_WALLET_SECRET` | **Solo cron.** Clave de la wallet de pagos (hot wallet). El usuario debe guardarla en un lugar privado. Sin ella el cron no paga referidos ni cobra/barra. |
| `VAPID_PRIVATE_KEY` | **Solo cron** (Web Push). La pública no es secreta y ya está en `wrangler.toml`. |
| `JUPITER_API_KEY` | Opcional, Pages |
| `COINGECKO_API_KEY` | Opcional, Pages (aún no está; ver pendientes) |

### Variables públicas (ya en `wrangler.toml` / `workers/cron/wrangler.toml`)

`SUPABASE_URL`, `PRIVY_APP_ID`, `SITE_URL`, `TREASURY_WALLET`, `PAYOUT_WALLET_ADDRESS`, `SWAP_FEE_BPS`, `REFERRAL_SHARE_BPS`, `FEE_DBC_LAUNCH_SOL`, `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` (cron), `DBC_CONFIG` (o se lee de Supabase).

### Admins (solo nombres de variables)

El admin se decide **solo en el servidor**, con:

- `ADMIN_EMAILS`
- `ADMIN_PRIVY_IDS`
- `ADMIN_WALLETS` (opcional)
- o una wallet vinculada igual a `TREASURY_WALLET`

Los valores actuales están en `wrangler.toml` (no los repitas en chats públicos). No mostrar correos en la app.

## 6. Comisiones y reglas de negocio

- Swap: **0.5 %** (`SWAP_FEE_BPS=50`). El **25 %** de esa comisión va al referidor (`REFERRAL_SHARE_BPS=2500`).
- Lanzar un token: **sin recorte de CLEOPAD**. El creador paga ~0.035 SOL de red/renta; 0.01 SOL es la tarifa on-chain de la curva (`FEE_DBC_LAUNCH_SOL` = `DBC_POOL_CREATION_FEE_SOL` = 0.01) y vuelve a la app.
- Graduación: **85 SOL** en la curva (`DBC_MIGRATION_SOL`). Comisión de trading en curva con anti-sniper (5 % → 1.5 %); **30 %** de la comisión para el creador.
- Wallet de pagos: se recarga con comisiones hasta `HOT_TARGET_SOL` (0.1 SOL) y luego el excedente se barre a la tesorería. Auto-claim a partir de `DBC_AUTO_CLAIM_MIN_SOL` (0.02 SOL) si la feeClaimer es esa wallet.
- Referidos: el cron paga desde la wallet de pagos (mínimos y topes en vars `PAYOUT_*`).
- Tarifas opcionales de verificación / boost / borrador: `FEE_VERIFICATION_SOL`, `FEE_BOOST_SOL`, `FEE_LAUNCH_SOL` (comentadas en `wrangler.toml`).

## 7. Funciones (con commits de referencia)

- App estática + Functions + Supabase — `a0cc685`
- Admin, verificados, comisiones — `7841ff9`
- Trading Jupiter, cartera/PnL, alertas, follows, ranking, referidos — `8548232` / `eb60fd9`
- Cron de pagos y alertas — `399a4d3`
- PWA, avatares, roles, gráfico, onboarding — `f8e2782`
- Logos de tokens, watchlist — `0b9d102`
- Lanzamientos reales Meteora DBC — `2b32864` / `42244e7`
- Lanzar sin comisión de la app, tarjeta de referidos — `b265927`
- Calls: nombre y foto de perfil, **nunca el correo** — `cd07758`
- Majors verificados (SOL, USDC, USDT, BTC, ETH, JUP, BONK, etc.), gráfico CoinGecko, toque para operar — `45c1394`
- Chat en vivo, top traders, «Comprar igual», Comprar SOL (P2P) — `4c4be28` (migración 011)
- P2P en la moneda del país (geo + selector) — `73e0ab5`
- Gráfico velas/línea 1m–1d; Calls con likes, comentarios, compartir, vistas — `db5efa3` (migración 012)
- Precio en vivo: WS a curva pump.fun / DBC / vaults PumpSwap + poll ~2 s y `/api/tokens/:mint/live` (Helius en el servidor) — `fdf571e` / `9ceea5a`
- Protección anti-abuso (cupo por IP, spam, cabeceras) — `0f9937b`

## 8. Límites conocidos

- El proxy de CoinGecko/GeckoTerminal desde IPs de Cloudflare a menudo recibe **429**; el navegador pide las velas como respaldo (IP del usuario).
- DexScreener se atrasa; no usarlo como única fuente de precio en vivo (ya se lee la cadena).
- El WS público (publicnode) puede fallar en algunos celulares; el poll de `/live` cada ~2 s es el respaldo.
- Las listas de Explorar / En Vivo **no** se actualizan al segundo (solo la ficha de operar).
- El cupo anti-abuso es por isolate (aprox.), no global: lecturas ~180/min, escrituras ~30/min, rutas sensibles ~12/min, más límites por usuario en chat/calls.
- CSP completa de la app está en **Report-Only** (`public/_headers`) para no romper Privy; la API JSON sí lleva CSP estricta.
- Superteam / hackathon Long Tail: Venezuela no aparece en su lista de países; no fingir otro país.
- No hay contratos propios que auditar: se usan los de Meteora.

## 9. Pendientes (solo si el usuario lo pide)

- Clave `COINGECKO_API_KEY` (el formulario de CoinGecko pedía país; Venezuela bloqueó el alta).
- Actualización en vivo de las listas de tokens.
- Premios semanales (el usuario los dejó para después).
- P2P con escrow propio (hoy es un enlace a Binance/OKX por país).
- Comprar y conectar el dominio **`cleopad.app`** (el usuario pensaba comprarlo en Cloudflare Registrar; al avisar, apuntar el proyecto Pages).
- Verificación en Jupiter cuando haya actividad en X.
- Revisión de términos y privacidad por un abogado (hoy son plantilla).
- Código público en GitHub (licencia, sin secretos) si se decide abrir el repo.
- Recordar al usuario **cambiar la contraseña que compartió en el chat** hace tiempo.

## 10. Reglas fijas

- **Nada de Telegram** (el usuario lo pidió explícito).
- **Nunca mostrar correos** en la app ni en Calls, chat o perfiles.
- **Nunca publicar ni enviar nada en X** sin aprobación explícita del usuario (qué se publica y en qué cuenta).
- **Nunca imprimir** secretos, `.dev.vars`, `.secrets`, la clave de Helius ni claves de wallets.
- **No tocar Gmail** `/mail/u/0/` (cuenta ajena al proyecto).
- La cuenta de marca en X es **@CleopadApp**. Los conectores `user-X` (@Barytasol) y `user-X--goteravef` (@Goteravef) no son esa cuenta; las acciones de @CleopadApp iban por el navegador del box, con sesión iniciada.
- Hablarle al usuario en **español**. Gastar poco crédito. Pedirle solo lo que no se puede hacer sin él (compras, logins, códigos, aprobación en X).

## 11. Cómo arrancar en el bot / computador nuevo

1. El usuario inicia sesión en Cloudflare, Supabase y Privy en el computador nuevo (no crear proyectos nuevos: reutilizar `cleopad`, `cleopad-cron` y `eaefdquezqcxpnhmxupp`).
2. Copiar este repo (este archivo + git) y `npm ci`.
3. Confirmar que los **secretos** siguen en el dashboard de Cloudflare (Pages y cron). Si faltara alguno, el usuario los pega él; no pedir que los escriba en el chat.
4. El usuario debe tener guardada en privado la clave de la wallet de pagos (`PAYOUT_WALLET_SECRET`). Sin ella no se pueden pagar referidos ni operar el piloto automático. La tesorería no tiene clave en este proyecto.
5. Desplegar como en la sección 3 si hay que publicar un cambio.
6. En Privy, los *Allowed origins* deben incluir `https://cleopad.pages.dev` y, cuando exista, `https://cleopad.app`.

Lectura útil: `README.md`, `wrangler.toml`, `workers/cron/wrangler.toml`, `.env.example`.
