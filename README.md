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

1. **Supabase**: SQL Editor → pegar y ejecutar, en orden, `supabase/migrations/001_cleopad.sql` y `002_admin_fees.sql` (ambas idempotentes).
2. **Cloudflare Pages**: conectar el repo (build `npm run build`, salida `dist`) o `npm run pages:deploy`.
   Variables: `SUPABASE_URL`; secreto `SUPABASE_SERVICE_ROLE_KEY`. Opcional: `SOLANA_RPC_URL` (Helius gratis).
3. **Privy dashboard**: añadir el dominio `https://<proyecto>.pages.dev` (y el propio si lo hay) en *Allowed origins*.

## Lanzar = borrador

"Lanzar" guarda un borrador en `launch_drafts`; **no crea tokens ni gasta dinero**. Un lanzamiento real necesitaría:
integración (pump.fun o Metaplex/SPL), wallet con SOL para fees (~0.02+ SOL), firma de la transacción por el usuario,
metadata/imagen en IPFS u Arweave, y revisión legal/de riesgos (tokens y custodia).

## Admin único y verificados

El rol de admin se decide **solo en el servidor**, con el JWT de Privy ya verificado (el navegador nunca lo decide):

* `ADMIN_PRIVY_IDS` – ids de usuario de Privy (`did:privy:...`) separados por comas. Es lo más simple: inicia sesión y consulta
  `GET /api/me/role`, o míralo en Privy dashboard → Users.
* `ADMIN_WALLETS` – wallets Solana admin separadas por comas. **Requiere el secreto `PRIVY_APP_SECRET`**: el servidor consulta a
  Privy qué wallets están vinculadas al usuario (la wallet del perfil la escribe el cliente y no es de fiar; sin el secreto, `ADMIN_WALLETS` no concede nada).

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

## Pruebas

```bash
npm run typecheck && npm run build
npm run test:migrations   # PGlite: aplica 001+002 dos veces y prueba restricciones, RLS sin políticas
npm run test:e2e          # arranca wrangler con mocks de Supabase/Privy/RPC de Solana (necesita `npm run build`)
node test/tx-build.mjs    # la transacción de comisión (transferencia + memo) se arma bien
```

## Vista previa para capturas (sin Privy real)

`node preview/screenshots.mjs` compila una variante con `VITE_MOCK=1` (Privy y la wallet simulados, **solo** en `preview/`) y
captura pantallas de 390×844 con datos de ejemplo. El login real de Privy y el pago real on-chain no se pueden probar sin dominio permitido en Privy ni fondos.
