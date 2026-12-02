# CLEOPAD

Terminal móvil de tokens de Solana: Explorar, En Vivo (DexScreener), Calls (con likes y tokens guardados),
Lanzar (**solo borradores**) y Perfil (Privy + saldo SOL real).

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

1. **Supabase**: SQL Editor → pegar y ejecutar `supabase/migrations/001_cleopad.sql` (idempotente).
2. **Cloudflare Pages**: conectar el repo (build `npm run build`, salida `dist`) o `npm run pages:deploy`.
   Variables: `SUPABASE_URL`; secreto `SUPABASE_SERVICE_ROLE_KEY`. Opcional: `SOLANA_RPC_URL` (Helius gratis).
3. **Privy dashboard**: añadir el dominio `https://<proyecto>.pages.dev` (y el propio si lo hay) en *Allowed origins*.

## Lanzar = borrador

"Lanzar" guarda un borrador en `launch_drafts`; **no crea tokens ni gasta dinero**. Un lanzamiento real necesitaría:
integración (pump.fun o Metaplex/SPL), wallet con SOL para fees (~0.02+ SOL), firma de la transacción por el usuario,
metadata/imagen en IPFS u Arweave, y revisión legal/de riesgos (tokens y custodia).
