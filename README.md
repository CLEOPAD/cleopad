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

1. **Supabase**: SQL Editor → pegar y ejecutar, en orden, `001_cleopad.sql` … `006_token_logos.sql` (todas idempotentes; la 006 es solo caché de logos).
2. **Cloudflare Pages**: conectar el repo (build `npm run build`, salida `dist`) o `npm run pages:deploy`.
   Variables: `SUPABASE_URL`; secreto `SUPABASE_SERVICE_ROLE_KEY`. Opcional: `SOLANA_RPC_URL` (Helius gratis), `SITE_URL` (URL pública para la imagen OG; en build).
3. **Privy dashboard** (app `cmx6xq67b00bv0ijs1oct4w30`): añadir el dominio `https://<proyecto>.pages.dev` (y el propio si lo hay) en *Allowed origins*. Opcional: activar identity tokens y guardar `PRIVY_APP_SECRET` en Cloudflare (para el admin automático por email/tesorería).

## Lanzamientos reales: curva de bonding con Meteora DBC

La pestaña **Lanzar** crea monedas de verdad en Solana con el programa **Meteora Dynamic Bonding Curve** (`dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN`,
SDK `@meteora-ag/dynamic-bonding-curve-sdk`). No desplegamos ningún programa propio ni pagamos infraestructura (todo corre en Pages Functions + el Worker de cron).
El borrador clásico sigue disponible en la pestaña «Borrador».

**Config de CLEOPAD (una sola vez).** Una *partner config* on-chain fija la curva: 1 000 000 000 de tokens (6 decimales, sin mint ni freeze authority),
capitalización inicial ≈ 28 SOL, graduación (≈ 410 SOL de capitalización) al reunir **85 SOL** (configurable con `DBC_MIGRATION_SOL`), comisión de trading con anti-sniper (5 % → 1.5 % en 150 s),
**30 % de la comisión para el creador** (`DBC_CREATOR_FEE_PCT`), el resto para el partner (CLEOPAD) menos el 20 % del protocolo de Meteora,
migración a un pool **DAMM v2** y **toda la liquidez bloqueada para siempre** (50 % CLEOPAD / 50 % creador: nadie puede retirarla).
**Piloto automático (el fundador no toca nada).** La config la crea **sola** el Worker de cron con la **wallet de pagos** (`2rqt…Mc7`) como pagadora y firmante (la clave ya vive en el Worker):
- Hasta que existe, la pestaña Lanzar dice «Activando los lanzamientos…» (no es un error). La config cuesta ≈ 0.006 SOL; el cron la crea al tener la wallet de pagos ≥ `DBC_BOOTSTRAP_MIN_SOL` (0.015 SOL).
- **Arranque sin dinero previo:** mientras la wallet de pagos tenga menos de `HOT_TARGET_SOL` (colchón, 0.1 SOL), **cada comisión** que entra (swaps, verificaciones, boosts, tarifas de lanzamiento) se desvía a ella primero. En cuanto llega lo mínimo, el cron crea la config, la guarda en Supabase (`dbc_settings`) y la publica en Meteora con el nombre/logo de CLEOPAD (reintenta cada hora si falla). Enviarle ≈ 2–3 USD a mano solo lo acelera (opcional).
- **feeClaimer = wallet de pagos** (por defecto). El cron cobra las comisiones del partner y las de creación de pool, y en la **misma transacción** reenvía a la tesorería (`BCxX…mc6p`) todo lo que exceda el colchón + la reserva de pagos + los referidos pendientes. Cada ciclo además barre el excedente de la wallet de pagos a la tesorería (`SWEEP_MIN_SOL`, 0.01).
- **Migración automática** a DAMM v2 (`DBC_AUTO_MIGRATE`, activa por defecto; poner `0` para apagarla).
- Si el fundador prefiere crear la config a mano con la **tesorería** como cobradora (Admin → Lanzamientos → «Crearla yo mismo»), el cobro vuelve a ser manual (CLEOPAD no tiene esa clave).

**Cómo cobra CLEOPAD por cada moneda** (`FEE_DBC_LAUNCH_SOL`, 0.01 SOL por defecto = solo la tarifa on-chain, sin recorte de la app):
1. La curva cobra on-chain una tarifa de creación (`DBC_POOL_CREATION_FEE_SOL`, 0.01 SOL; 90 % para el partner) que **no se puede saltar** aunque alguien llame al programa directamente. Esa tarifa queda fijada en la config existente y no cambia sin una config nueva.
2. CLEOPAD **no añade** un recorte extra por lanzar (`FEE_DBC_LAUNCH_SOL` igual a la tarifa de la curva → recorte de la app = 0). Si en el futuro `FEE_DBC_LAUNCH_SOL` es mayor, el resto se reparte con la wallet de pagos si el creador llegó por un referido.
3. La compra inicial (dev buy, opcional) paga además la comisión de swap (0.5 %).
4. Todo en **una** transacción que arma el servidor; el creador la firma con su wallet de Privy. El servidor verifica on-chain (pago + memo + que el pool exista y sea de nuestra config) y recién entonces publica la moneda.
5. Cada swap en la curva paga la comisión de swap de CLEOPAD (0.5 %, con el mismo reparto de referidos) más las comisiones propias de la curva (creador + partner).

**Imágenes de las monedas.** El creador sube **su propia imagen** al lanzar (galería o cámara; en Android abre el selector con `accept="image/*"`): el navegador la recorta en cuadrado, la reduce a ≤ 512 px y la guarda en WebP/PNG (tope 900 KB). El servidor valida el tipo (PNG/JPEG/WebP por los bytes, nunca SVG) y la sube al bucket público.
Desde **Perfil → Mis monedas → ✏️** el creador puede cambiar imagen, descripción y redes (`POST /dbc/update`, 20 s entre cambios); la imagen nueva se ve en todas partes porque todos los logos de monedas lanzadas pasan por `/api/logo` (el servicio guarda un caché corto).
**Moderación:** el equipo con permiso de verificar tiene el botón «Ocultar imagen» en la ficha (`POST /dbc/image/hide`): deja de servirse la imagen y el JSON de metadatos apunta al logo de CLEOPAD; se puede revertir.

**Detección «Lanzado en CLEOPAD».** Se deriva la dirección del pool (`SOL + mint + config`): si existe, nació de nuestra config, aunque se haya creado fuera de la app. El mini-logo aparece en cada lista y en la ficha.

**Trading.** Antes de graduarse, `/swap/quote` y `/swap/build` usan `swap2`/`swapQuote2` del programa (matemática exacta); al graduarse pasan a Jupiter solos.
**Cron** (`functions/_lib/dbc-run.ts`): sincroniza curvas, avisa al creador («🔥 llenó la curva», «🎓 se graduó»), cobra solo (si la cobradora es la wallet de pagos) y, con `DBC_AUTO_MIGRATE=1`,
migra a DAMM v2 una curva llena que el *keeper* de Meteora no migró en 10 min (la migración no necesita permiso; la paga la wallet de pagos, unos centésimos de SOL de renta de cuentas).

**Costes (SOL):** config ≈ 0.006 (una vez, la paga el fundador) · crear una moneda ≈ 0.01 de tarifa on-chain de la curva + ≈ 0.025 de renta de cuentas (el creador paga ≈ 0.035 SOL; sin recorte de CLEOPAD) ·
cada compra/venta ≈ renta de ATAs la primera vez. Infraestructura: **$0**.

**Variables** (todas opcionales salvo la config): `DBC_CONFIG`, `FEE_DBC_LAUNCH_SOL`, `DBC_POOL_CREATION_FEE_SOL`, `DBC_MIGRATION_SOL`, `DBC_PCT_ON_MIGRATION`, `DBC_START_FEE_BPS`, `DBC_END_FEE_BPS`,
`DBC_CREATOR_FEE_PCT`, `DBC_MAX_DEV_BUY_SOL`, `SITE_URL`, `HOT_TARGET_SOL`, `DBC_BOOTSTRAP_MIN_SOL`; solo cron: `DBC_AUTO_MIGRATE`, `DBC_AUTO_CLAIM_MIN_SOL`, `SWEEP_MIN_SOL`. Los parámetros de la curva se leen **solo al crear la config**.
Migraciones **007** (`dbc_settings`, `dbc_launches`, `dbc_claims`, bucket público `launch-assets` de 1 MB para imagen y metadatos, RLS sin políticas) y **008** (ocultar imágenes, edición, cobros tipo `sweep`/`config`).
**Plan de Cloudflare:** el cálculo de transacciones DBC usa 20–100 ms de CPU por petición; el plan **Workers Free da 10 ms**. Para el lanzamiento real hace falta **Workers Paid (5 USD/mes)**; ver `test/cpu-estimate.mjs` y la auditoría. Tamaño de transacciones: máx. 2 cobros de pools por tx (`test/dbc-tx-size.mjs`).
Las monedas son memecoins de alto riesgo; la app lo dice y no da consejo financiero. Revisa los términos legales de tu país antes de abrir al público.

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

Opcional, no incluido: copy-trading automático
(requiere custodiar claves o permisos de sesión — riesgo alto), y streams en vivo (coste de vídeo).

## Automatización (Worker de cron)

`workers/cron/` es un Worker aparte (`wrangler.toml` propio, Cron Trigger `*/15 * * * *`, gratis). Cada ejecución:

1. **Paga referidos** desde una **wallet caliente de pagos** (que **se llena sola** con el reparto de comisiones, ver *Reparto de comisiones*) (`PAYOUT_WALLET_ADDRESS`, distinta de la tesorería: del tesoro no tenemos la clave y no hace falta).
   Debido = 25 % × comisiones de swaps de sus referidos − lo ya pagado (vistas SQL `referral_earnings` / `referral_paid`). Destino: la wallet con la que operó,
   o la vinculada en Privy, o la de su perfil. Reglas: mínimo `PAYOUT_MIN_SOL` (0.003), tope por ejecución `PAYOUT_MAX_SOL_PER_RUN` (0.25) y por 24 h
   `PAYOUT_MAX_SOL_PER_DAY` (1), reserva `PAYOUT_RESERVE_SOL` (0.002) que nunca se gasta. **Paga solo lo que hay**: si la wallet tiene menos de lo debido, paga parcial (saldo − reserva − comisión de red) y el resto queda pendiente; avisa al admin (notificación) una vez al día si queda poco saldo.
   Cron: `*/5` (alertas + push) y `*/15` (todo).
2. **Idempotencia**: la fila del ledger (`referral_payouts`, índice único "un solo pending por referidor") se crea *antes* de enviar y guarda la firma *antes* de transmitir;
   si algo falla queda `pending` y la siguiente ejecución lo concilia con `getSignatureStatuses` (confirmado → `sent`; blockhash expirado + margen → `failed` y reintento tras 1 h). Nunca se paga dos veces.
3. **Alertas de precio** de todos los usuarios → filas en `notifications` (campana), sin que abran la app.
4. **Mantenimiento**: precio al publicar de calls que no lo guardaron, borra notificaciones de +60 días y alertas disparadas de +30 días. Latido por tarea en `cron_runs` (lo ve el admin).

Wallet de pagos: la clave está **solo** en `.dev.vars` (`PAYOUT_WALLET_SECRET`, base64 de 64 bytes; ignorado por git) y, en producción, como secreto del Worker de cron.
Despliegue (cuando lo apruebes): `npx wrangler secret put SUPABASE_URL|SUPABASE_SERVICE_ROLE_KEY|PAYOUT_WALLET_SECRET|SOLANA_RPC_URL|ADMIN_PRIVY_IDS --config workers/cron/wrangler.toml` y `npm run cron:deploy`.
`REFERRAL_SHARE_BPS`/`SWAP_FEE_BPS` deben ser iguales en Pages y en el cron. Prueba local: `cp .dev.vars workers/cron/.dev.vars` y `npx wrangler dev --config workers/cron/wrangler.toml --test-scheduled`.
Ya no hace falta fondear a mano la wallet de pagos: cada comisión de un usuario invitado reparte la parte de referidos hacia `PAYOUT_WALLET_ADDRESS` dentro de la misma transacción (ver abajo). El panel admin muestra el saldo.
Límites conocidos: los swaps que el navegador no llegó a registrar (cierra la pestaña tras firmar) no cuentan para referidos; la wallet caliente es una clave en un secreto de Cloudflare — mantén poco saldo (los topes limitan la pérdida máxima a 1 SOL/día).

## Reparto de comisiones (la wallet de pagos se financia sola) — coste de infraestructura: $0

Cada comisión de la plataforma (swaps, verificación, lanzamiento y boost) se divide **en la misma transacción on-chain**:
`REFERRAL_SHARE_BPS` (25 %) → wallet de pagos `PAYOUT_WALLET_ADDRESS` y el resto → tesorería. El servidor fija las transferencias
(`/api/fees/intent`, `/api/swap/build`, campo `transfers` / `split`) y al verificar acepta cualquier combinación de pagos a tesorería y wallet de pagos
que sume ≥ la comisión (`fee_payments.hot_lamports` guarda la parte de la wallet de pagos). Lo que no coincida se rechaza.

* `FEE_SPLIT_MODE=referred` (por defecto): solo se reparte si quien paga fue invitado (`referrals`), porque lo que se debe es 25 % de *sus* comisiones: así la wallet de pagos recibe exactamente lo que luego paga. `all`: se reparte siempre.
* **Renta de Solana**: una cuenta de sistema debe quedar con ≥ el mínimo exento de renta tras recibir fondos o la transacción falla. `planSplit` (`functions/_lib/split.ts`) lo respeta con la constante conservadora `RENT_EXEMPT_MIN = 890 880` lamports (mainnet hoy exige 650 240): si la parte de referidos no llega y la wallet de pagos está vacía, **sube solo hasta el mínimo** si la comisión alcanza ("arranque"); si ni así, toda la comisión va a la tesorería y la parte queda como deuda (nunca se pierde: el cron paga con lo que haya).
* Verificado: `npm run test:unit` (invariantes, suma exacta, ninguna cuenta bajo renta) y `npm run test:live` (**simulación en mainnet**, sin firmar ni enviar nada: una transferencia de 650 239 lamports a la wallet vacía falla por renta, 650 240 y 890 880 pasan, y los planes de reparto para comisiones de 100M/5M/1M/891 000/500 000 lamports simulan sin error).
* Coste: Cloudflare Pages/Workers/Cron, Supabase y Privy en planes gratuitos; Web Push no usa servicios de pago. Lo único que se paga son comisiones de red de Solana (≈0,000005 SOL por tx) que ya pagan los usuarios y la wallet de pagos al enviar.

## PWA, notificaciones y permisos

* **Instalable**: `public/manifest.webmanifest`, iconos 192/512/maskable, `public/sw.js` (caché del shell y de los activos; `offline.html` sin conexión; los datos de mercado se sirven de caché si no hay red). Splash propio en `index.html`.
* **Logo y avatares propios**: `scripts/gen-brand.mjs` (logo, favicons, iconos PWA, OG; `npm run brand`) y `scripts/gen-avatars.mjs` (24 SVG en `public/avatars/` + `src/lib/avatars.ts`). Selector en el primer inicio de sesión y en Editar perfil (también "Sorpréndeme" y subir foto propia); sin elegir, cada usuario recibe un avatar por defecto estable.
* **Notificaciones**: campana dentro de la app (con sonido/vibración al llegar una nueva) + **Web Push (VAPID, gratis)**: el cron las envía cada 5 min (`functions/_lib/webpush.ts`, sin librerías; solo hosts push conocidos). Genera claves con `node scripts/gen-vapid.mjs`; pública → `VAPID_PUBLIC_KEY` (en `wrangler.toml`), privada → secreto `VAPID_PRIVATE_KEY` **solo en el Worker de cron** (`wrangler secret put VAPID_PRIVATE_KEY --config workers/cron/wrangler.toml`). Sin claves, todo sigue funcionando con la campana. En iPhone el push solo funciona con la app instalada en pantalla de inicio.
* **Permisos** (Perfil → Permisos y ajustes): notificaciones, instalar la app, portapapeles/compartir (tarjeta PnL, enlace de referido, direcciones) y sonido/vibración (preferencias locales).
* **Roles**: *admin* (dueño: `ADMIN_EMAILS`/tesorería/ids) con permisos `verify`, `review`, `finance`, `roles`; *moderador* (lo concede el admin en Panel → Equipo, tabla `staff_roles`) con `verify` y `review`: verifica tokens/cuentas y resuelve solicitudes, **sin** finanzas ni roles. Todo se decide en el servidor.
* **Gráfico y radar**: velas 5m/1h/1d en el detalle del token (CoinGecko / GeckoTerminal, gratis y sin clave, caché 30 s; si no hay datos externos se usan trades propios del launchpad), filtros del radar (Nuevos/Subiendo/Volumen/Verificados), edad del par, cambio 1h y presión compradora, refresco cada 20 s.

## Logos de tokens

Cada token se muestra con su logo redondo (`src/components/coin.tsx`): símbolo + market cap debajo, precio y % de cambio en color a la derecha, y una **insignia azul de verificado** abajo a la derecha si el token está verificado. Se usa en Explorar (top monedas, watchlist, radar), En Vivo, detalle del token, Cartera (posiciones y operaciones recientes), búsqueda, notificaciones/alertas, calls, cola de verificación y lista de verificados del admin.

* **Resolución gratis y sin clave** (`GET /api/logo/:mint` → 302 a la imagen): CoinGecko (activos principales) → DexScreener `info.imageUrl` → Jupiter `icon` → GeckoTerminal `image_url` → lista de tokens de Solana (GitHub). Solo se aceptan URLs `https` públicas; las del CDN de DexScreener se piden a 128 px (en vez de 800). También `GET /api/logos?mints=a,b` (lote) y `GET /api/tokens/batch?mints=…` (datos para la watchlist).
* **Caché**: tabla `token_logos` en Supabase (migración 006; logo hallado 14 días, sin logo 6 h) + Cache API de Cloudflare + memoria; el navegador cachea 1 día (`Cache-Control`) y el service worker guarda los logos. Sin Supabase o sin la tabla sigue funcionando con las otras cachés.
* **Cliente**: usa el logo que ya trae el dato, si falla `/api/logo/:mint`, y si falla un círculo de color con iniciales (estable por token). Los fallos se recuerdan 6 h en el dispositivo. `npm run test:logos` comprueba las fuentes reales.


## CoinGecko

Desde el 1 de diciembre de 2026, CLEOPAD usa la API pública de CoinGecko (y su API on-chain, GeckoTerminal) para estas funciones, sin clave en el plan demo:

* **Gráfico de velas** (5m / 1h / 1d) en el detalle de cada token: `GET https://api.geckoterminal.com/api/v2/networks/solana/pools/{pool}/ohlcv/{minute|hour|day}`. El proxy del servidor reintenta con `https://api.coingecko.com/api/v3/coins/{id}/ohlc` o `/coins/solana/contract/{mint}/market_chart`. Si Cloudflare recibe 429 (IP compartida, sin clave), la app pide las mismas APIs desde el navegador (CORS `*`). Los lanzamientos de CLEOPAD que aún no tienen datos externos caen a las operaciones registradas en la app.
* **Activos principales verificados** (SOL, USDC, USDT, wBTC, cbBTC, wETH, JUP, BONK, WIF, JTO, PYTH, RAY, mSOL, jitoSOL, …): la insignia aparece en cards, búsqueda y detalle. Buscar `BTC` o `ETH` prioriza los wrapped de Solana. Precios (`/simple/price`) y logos (`/coins/{id}`) salen de CoinGecko.
* La interfaz muestra la atribución «Datos por CoinGecko» junto al gráfico y en el detalle de un major.

Variables opcionales (ver `.env.example`): `GECKOTERMINAL_API_URL`, `COINGECKO_API_URL`, `COINGECKO_API_KEY`. El proxy vive en `GET /api/tokens/:mint/chart` con caché de 30 s.

## Legal y seguridad

La app incluye **Términos, Privacidad y Riesgos** en español (pie de página y casilla obligatoria antes de lanzar). Son textos genéricos, **no asesoría legal**: que los revise un abogado de tu país. Cabeceras: `public/_headers` (CSP de frame/base/objetos activa; CSP completa en modo *report-only* hasta probarla con el login real de Privy).
Pruebas de seguridad: `test/e2e-security.mjs` (401/403 en todos los endpoints privados y de admin, límites, nombres reservados, avatar, cuerpo grande, entradas maliciosas).

## Pruebas

```bash
npm run typecheck && npm run build
npm run test:unit         # reparto de comisiones (renta) + Web Push (cifrado y firma VAPID)
npm run test:live         # simulación en mainnet (nada se envía) de la regla de renta
npm run test:migrations   # PGlite: aplica 001…008 dos veces y prueba restricciones, RLS sin políticas
npm run test:dbc          # simulación en MAINNET (nada se envía): config, pool, lanzamiento, swap, cobro y migración de DBC
npm run test:dbc-size     # tamaño de las transacciones de cobro ≤ 1232 B
npm run test:cpu          # estimación de CPU por operación (límite de Cloudflare)
npm run test:e2e          # arranca wrangler (Pages + Worker de cron) con mocks de Supabase/Privy/RPC/Jupiter (necesita `npm run build`)
node test/tx-build.mjs    # la transacción de comisión (transferencia + memo) se arma bien
```

## Vista previa para capturas (sin Privy real)

`node preview/screenshots.mjs` (`preview/screenshots-v2.mjs` → `/workspace/cleopad-review/v2/`, `preview/screenshots-v3.mjs` → `/workspace/cleopad-review/v3/`, `preview/screenshots-v5.mjs` → `/workspace/cleopad-review/v5/`) compila una variante con `VITE_MOCK=1` (Privy y la wallet simulados, **solo** en `preview/`) y
captura pantallas de 390×844 con datos de ejemplo. El login real de Privy y el pago real on-chain no se pueden probar sin dominio permitido en Privy ni fondos.

## Devnet (pruebas)

La red se elige al compilar. Por defecto es **mainnet** (producción no cambia).

- Frontend: `VITE_SOLANA_CLUSTER=devnet` → RPC `api.devnet.solana.com`, cadena `solana:devnet` en Privy, insignia «DEVNET · pruebas» y compra con tarjeta desactivada.
- Functions: devnet si `SOLANA_CLUSTER=devnet` o si el host empieza por `devnet.` (ver `functions/_lib/cluster.ts`). Usan el secreto `DEVNET_RPC_URL` (Helius devnet, entorno *preview*) o el RPC público, la config DBC de `DEVNET_DBC_CONFIG` (nunca la de mainnet guardada en Supabase), no guardan lanzamientos en la base de producción y prefijan la caché con `devnet:`.

```bash
npm run dev -- --mode development   # con VITE_SOLANA_CLUSTER=devnet en el entorno
VITE_SOLANA_CLUSTER=devnet npm run build
npx wrangler pages deploy dist --project-name cleopad --branch devnet   # → https://devnet.cleopad.pages.dev
npm run build                                                           # volver a compilar mainnet antes de desplegar producción
```

Config DBC de devnet: `node /workspace/cleopad-respaldo/devnet/setup-devnet.mjs launch` (wallet de usar y tirar, fuera del repo; necesita SOL de devnet de faucet.solana.com). Después, fija `DEVNET_DBC_CONFIG` en el entorno *preview* de Cloudflare y vuelve a desplegar la rama devnet.
