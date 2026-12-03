# CLEOPAD

Terminal móvil de tokens de Solana: Explorar, En Vivo (DexScreener), Calls (con likes y tokens guardados),
Lanzar (**solo borradores**) y Perfil (Privy + saldo SOL real). Incluye un **admin único** (verifica tokens y cuentas)
y **comisiones en SOL** a una tesorería.

## Arquitectura (gratis, sin servidor encendido)

```
Navegador ── estático (Vite/React) ──► Cloudflare Pages (CDN)
   │
   └── /api/* ──► Cloudflare Pages Functions (functions/api/[[path]].ts)
                    ├─ /market/explore|live   → DexScreener (sin key, caché 25 s)
                    ├─ /solana/balance/:addr  → RPC público de Solana (con respaldo)
                    └─ calls, likes, saved-tokens, launch-drafts, profile, avatar
                         → verifica JWT de Privy (JWKS) → Supabase con service_role
```

* El navegador **nunca** habla con Supabase: RLS activo sin políticas; solo las Functions escriben,
  tras verificar la sesión de Privy. No hace falta la anon key ni el JWT secret de Supabase.
* Si Supabase no está configurado, mercado y saldo SOL siguen funcionando; calls/perfil responden 503 con mensaje claro.

## Local

```bash
npm install
npm run typecheck && npm run build
cp .dev.vars.example .dev.vars   # rellena SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
npm run pages:dev                # http://127.0.0.1:8788  (frontend + /api)
```

`node test/e2e.mjs` prueba toda la API autenticada contra un Supabase y un JWKS de Privy simulados
(con `pages:dev` usando `.dev.vars` que apunte a `http://127.0.0.1:9999`, ver cabecera del archivo).

## Puesta en línea (resumen)

1. **Supabase**: SQL Editor → pegar y ejecutar, en orden, `001_cleopad.sql` … `004_payouts.sql` (todas idempotentes).
2. **Cloudflare Pages**: conectar el repo (build `npm run build`, salida `dist`) o `npm run pages:deploy`.
   Variables: `SUPABASE_URL`; secreto `SUPABASE_SERVICE_ROLE_KEY`. Opcional: `SOLANA_RPC_URL` (Helius gratis).
3. **Privy dashboard** (app `cmx6xq67b00bv0ijs1oct4w30`): añadir el dominio `https://<proyecto>.pages.dev` (y el propio si lo hay) en *Allowed origins*. Opcional: activar identity tokens y guardar `PRIVY_APP_SECRET` en Cloudflare (para el admin automático por email/tesorería).

## Lanzar = borrador (y qué haría falta para una curva de bonding real)

"Lanzar" guarda un borrador en `launch_drafts`; **no crea tokens**. El envío a revisión cobra la comisión y el admin lo revisa.
No hay API oficial, gratuita y sin clave de pump.fun para crear tokens (PumpPortal es de terceros), así que no se finge.
Un lanzamiento real con curva de bonding necesitaría:

1. **Programa on-chain**: o integrar el programa de pump.fun (IDL público de `6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P`, instrucción
   `create` + `buy`), o desplegar uno propio (Anchor) con curva de producto constante virtual, *vault* de SOL, migración automática
   a un pool (Raydium/PumpSwap/Meteora) al llegar al umbral, y **auditoría de seguridad** (5–30 k USD) antes de mover dinero real.
2. **Metadata**: subir imagen + JSON (Metaplex Token Metadata) a IPFS/Arweave (Pinata, NFT.Storage o Irys; algunos piden clave/pago).
3. **Firmas**: el usuario firma con su wallet de Privy la creación (~0.02 SOL de renta + fee) — igual que ya se firman los swaps.
4. **Comisiones del creador**: con programa propio, el 1 % de cada compra/venta a la tesorería y una parte al creador (como pump.fun 0.30 %).
5. **Legal**: términos de uso, avisos de riesgo y revisar la regulación de tu país (emisión de activos, KYC si aplica).

## Admin único y verificados

El rol de admin se decide **solo en el servidor**, con el JWT de Privy ya verificado (el navegador nunca lo decide). App id: `cmx6xq67b00bv0ijs1oct4w30`.

Al iniciar sesión, eres admin automáticamente si se cumple **una** de estas (las cuentas se leen del token de identidad o de la API de Privy, nunca de lo que el cliente ponga en el perfil):

* tu email vinculado está en `ADMIN_EMAILS` (por defecto `sofiamari420@gmail.com`, en `wrangler.toml`);
* una wallet Solana vinculada (embebida o externa) es la tesorería `TREASURY_WALLET`;
* tu id está en `ADMIN_PRIVY_IDS` (`did:privy:...`, opcional: no hace falta si aún no has iniciado sesión);
* una wallet vinculada está en `ADMIN_WALLETS` (lista extra, opcional).

**`PRIVY_APP_SECRET`**: hace falta para confirmar email o wallet si el cliente envía un access token normal (sin `linked_accounts`). El frontend prefiere el *identity token* de Privy, que sí las trae y no requiere el secreto, pero hay que activar "Use identity tokens" en el dashboard de Privy. Lo práctico al publicar: poner el app secret (dashboard de Privy → App settings → Secret) como secreto de Cloudflare Pages y del Worker de cron. Sin secreto y sin token de identidad, solo aplica `ADMIN_PRIVY_IDS`.

`GET /api/me/role` → `{ role: 'admin' | 'user' | 'guest', isAdmin, userId, verified }`. Todo `/api/admin/*` responde 403 a quien no sea admin.

Panel en **Perfil** (solo admin): aprobar/rechazar solicitudes, verificar/quitar tokens (por mint) y cuentas (usuario, wallet o `did:privy:`),
y ver los pagos con el total recaudado. Insignia azul en tokens (Explorar, En Vivo, detalle) y cuentas (calls, perfil); marco dorado y
"Fundador · Admin" para el admin. Listas públicas: `GET /api/verified/tokens` y `GET /api/verified/users`.
Tablas: `verified_tokens`, `usuarios.verified`, `verification_requests` (migración 002).

## Comisiones en SOL

| Variable | Por defecto | Para qué |
|---|---|---|
| `TREASURY_WALLET` | – (sin ella: "no configurado" y pagos desactivados) | wallet que recibe las comisiones (pública; ya está en `wrangler.toml`) |
| `FEE_VERIFICATION_SOL` | `0.1` | solicitar verificación de token o cuenta |
| `FEE_LAUNCH_SOL` | `0.05` | enviar un borrador de Lanzar a revisión |
| `FEE_BOOST_SOL` | `0.02` | destacar una call 7 días |
| `SOLANA_RPC_URL` / `SOLANA_RPC_STRICT=1` | – | RPC propio; con STRICT no se usan los RPC públicos de respaldo |

Flujo: `POST /api/fees/intent` (el servidor valida el objetivo y fija monto, destino, memo y blockhash) → el frontend arma una
transferencia de SOL a la tesorería **+ memo** `cleopad:<tipo>:<ref>:<hash del usuario>` y la firma/envía con la wallet embebida de Privy →
`POST` de la firma a `/api/verification-requests`, `/api/launch-drafts/:id/submit` o `/api/calls/:id/boost` → el servidor consulta
`getTransaction` por RPC (con el mismo respaldo de RPC) y exige: confirmada y sin error, firmada por la wallet indicada, **≥ comisión a la tesorería**,
memo exacto (liga el pago a ese usuario y objetivo: nadie puede reclamar el pago de otro) y firma **no usada antes** (`fee_payments.signature` única).
Solo entonces crea la solicitud / marca el borrador / aplica el boost. `GET /api/fees` devuelve la configuración. Las comisiones no son reembolsables.

El borrador de Lanzar sigue sin crear ningún token: "enviar a revisión" solo cobra y marca el borrador.

## Trading, cartera y social (v2)

| Variable | Por defecto | Para qué |
|---|---|---|
| `SWAP_FEE_BPS` | `50` (0,5 %, máx. 300) | comisión de CLEOPAD en cada compra/venta (`0` = sin comisión) |
| `REFERRAL_SHARE_BPS` | `2500` (25 %) | parte de la comisión de trading que se acredita al referidor |
| `JUPITER_API_KEY` | – | opcional: usa `api.jup.ag` con clave (más límite); sin ella, `lite-api.jup.ag` gratis |
| `JUPITER_API_URL` | – | solo pruebas (mock) |

* **Comprar / vender cualquier token** (detalle del token): Jupiter elige la mejor ruta. El servidor arma la transacción
  (`POST /api/swap/build`) con el swap + **la comisión en la misma transacción** + memo `cleopad:swap:<hash del usuario>`; la firma la wallet de Privy.
  Comisión: si la tesorería tiene **cuenta de wSOL**, se usa `platformFeeBps` nativo de Jupiter; si no, una transferencia de SOL a la tesorería
  (por defecto ahora). Botones rápidos 0.1 / 0.5 / 1 SOL, vender 25 / 50 / 100 %, slippage configurable (se guarda en el navegador).
  Probado contra mainnet (simulación): compra y venta de BONK con la comisión y el memo, sin errores.
* **Cartera + PnL** (pestaña *Cartera*): saldos (Jupiter Ultra, con respaldo RPC), costo promedio y PnL realizado/no realizado de los swaps
  hechos en CLEOPAD (tabla `trades`, cada swap verificado on-chain con `getTransaction`). **Tarjeta PnL** en imagen para compartir/descargar.
* **Seguridad anti-rug** (0–100): autoridad de mint/freeze (on-chain), extensiones peligrosas Token-2022, concentración top-10,
  saldo del creador, liquidez, antigüedad del pool, holders y actividad orgánica (Jupiter). Mint/freeze activos ⇒ máximo 35.
* **Seguir traders** + feed *Siguiendo* + **Ranking de callers** (24h / 7d / 30d): rendimiento medio desde el precio al publicar cada call.
* **Alertas de precio** + **notificaciones** (campana): se evalúan al abrir la app (no hay cron; ver abajo). Avisos de calls de quien sigues y de referidos.
* **Referidos**: código propio, enlace `?ref=CÓDIGO`, el 25 % de las comisiones de trading de los referidos, **pagado automáticamente** (ver *Automatización*).

Opcional, no incluido: avisos push fuera de la app (las alertas llegan a la campana en segundo plano; push del sistema requiere un servicio), copy-trading automático
(requiere custodiar claves o permisos de sesión — riesgo alto), y streams en vivo (coste de vídeo).

## Automatización (Worker de cron)

`workers/cron/` es un Worker aparte (`wrangler.toml` propio, Cron Trigger `*/15 * * * *`, gratis). Cada ejecución:

1. **Paga referidos** desde una **wallet caliente de pagos** (`PAYOUT_WALLET_ADDRESS`, distinta de la tesorería: del tesoro no tenemos la clave y no hace falta).
   Debido = 25 % × comisiones de swaps de sus referidos − lo ya pagado (vistas SQL `referral_earnings` / `referral_paid`). Destino: la wallet con la que operó,
   o la vinculada en Privy, o la de su perfil. Reglas: mínimo `PAYOUT_MIN_SOL` (0.01), tope por ejecución `PAYOUT_MAX_SOL_PER_RUN` (0.25) y por 24 h
   `PAYOUT_MAX_SOL_PER_DAY` (1), reserva `PAYOUT_RESERVE_SOL` (0.01) que nunca se gasta, omite si no hay fondos y **avisa al admin** (notificación) una vez al día.
2. **Idempotencia**: la fila del ledger (`referral_payouts`, índice único "un solo pending por referidor") se crea *antes* de enviar y guarda la firma *antes* de transmitir;
   si algo falla queda `pending` y la siguiente ejecución lo concilia con `getSignatureStatuses` (confirmado → `sent`; blockhash expirado + margen → `failed` y reintento tras 1 h). Nunca se paga dos veces.
3. **Alertas de precio** de todos los usuarios → filas en `notifications` (campana), sin que abran la app.
4. **Mantenimiento**: precio al publicar de calls que no lo guardaron, borra notificaciones de +60 días y alertas disparadas de +30 días. Latido por tarea en `cron_runs` (lo ve el admin).

Wallet de pagos: la clave está **solo** en `.dev.vars` (`PAYOUT_WALLET_SECRET`, base64 de 64 bytes; ignorado por git) y, en producción, como secreto del Worker de cron.
Despliegue (cuando lo apruebes): `npx wrangler secret put SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|PAYOUT_WALLET_SECRET|SOLANA_RPC_URL|ADMIN_PRIVY_IDS --config workers/cron/wrangler.toml` y `npm run cron:deploy`.
`REFERRAL_SHARE_BPS`/`SWAP_FEE_BPS` deben ser iguales en Pages y en el cron. Prueba local: `cp .dev.vars workers/cron/.dev.vars` y `npx wrangler dev --config workers/cron/wrangler.toml --test-scheduled`.
Fondear la wallet de pagos desde la tesorería **no se puede automatizar** (no tenemos su clave): envía SOL a `PAYOUT_WALLET_ADDRESS`; el panel admin muestra el saldo y avisa cuando baja.
Límites conocidos: los swaps que el navegador no llegó a registrar (cierra la pestaña tras firmar) no cuentan para referidos; la wallet caliente es una clave en un secreto de Cloudflare — mantén poco saldo (los topes limitan la pérdida máxima a 1 SOL/día).

## Pruebas

```bash
npm run typecheck && npm run build
npm run test:migrations   # PGlite: aplica 001+002+003 dos veces y prueba restricciones, RLS sin políticas
npm run test:e2e          # arranca wrangler (Pages + Worker de cron) con mocks de Supabase/Privy/RPC/Jupiter (necesita `npm run build`)
node test/tx-build.mjs    # la transacción de comisión (transferencia + memo) se arma bien
```

## Vista previa para capturas (sin Privy real)

`node preview/screenshots.mjs` (y `preview/screenshots-v2.mjs` → `/workspace/cleopad-review/v2/`) compila una variante con `VITE_MOCK=1` (Privy y la wallet simulados, **solo** en `preview/`) y
captura pantallas de 390×844 con datos de ejemplo. El login real de Privy y el pago real on-chain no se pueden probar sin dominio permitido en Privy ni fondos.
