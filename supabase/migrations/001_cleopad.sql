-- CLEOPAD · migración inicial para Supabase (pegar completa en SQL Editor y ejecutar).
-- Es idempotente: se puede volver a ejecutar sin romper nada.
--
-- Modelo de seguridad: el navegador NUNCA habla con la base de datos. Solo las Cloudflare
-- Pages Functions (/api/*) lo hacen con la service_role key, después de verificar el JWT de
-- Privy. Por eso activamos RLS en todo SIN políticas para anon/authenticated (acceso denegado
-- por defecto) y además les quitamos los privilegios de tabla.

-- ───────── calls ─────────
create table if not exists public.calls (
  id            bigint generated always as identity primary key,
  author_id     text        not null,                       -- Privy user id (did:privy:...)
  author_handle text        not null check (char_length(author_handle) <= 48),
  wallet        text,
  text          text        not null check (char_length(text) between 1 and 500),
  tag           text        check (tag is null or char_length(tag) <= 16),
  token_address text,
  created_at    timestamptz not null default now()
);
create index if not exists calls_created_at_idx on public.calls (created_at desc);
create index if not exists calls_author_idx on public.calls (author_id);

-- ───────── likes ─────────
create table if not exists public.likes (
  call_id    bigint      not null references public.calls (id) on delete cascade,
  user_id    text        not null,
  created_at timestamptz not null default now(),
  primary key (call_id, user_id)
);
create index if not exists likes_user_idx on public.likes (user_id);

-- ───────── saved_tokens ─────────
create table if not exists public.saved_tokens (
  user_id       text        not null,
  token_address text        not null,
  created_at    timestamptz not null default now(),
  primary key (user_id, token_address)
);

-- ───────── launch_drafts (borradores; NO crean tokens) ─────────
create table if not exists public.launch_drafts (
  id          bigint generated always as identity primary key,
  user_id     text        not null,
  name        text        not null check (char_length(name) between 1 and 48),
  symbol      text        not null check (char_length(symbol) between 1 and 8),
  description text        not null default '' check (char_length(description) <= 500),
  logo        text,
  created_at  timestamptz not null default now()
);
create index if not exists launch_drafts_user_idx on public.launch_drafts (user_id, created_at desc);

-- ───────── usuarios (perfil) ─────────
-- Si ya tenías la tabla `usuarios` (wallet_address como clave), se conserva y solo se amplía.
create table if not exists public.usuarios (
  privy_user_id  text primary key,
  wallet_address text unique,
  avatar_url     text,
  username       text check (username is null or char_length(username) <= 32),
  bio            text check (bio is null or char_length(bio) <= 240),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table public.usuarios add column if not exists privy_user_id text;
alter table public.usuarios add column if not exists created_at timestamptz not null default now();
alter table public.usuarios add column if not exists updated_at timestamptz not null default now();
create unique index if not exists usuarios_privy_user_id_key on public.usuarios (privy_user_id);

-- ───────── RLS: denegar todo a anon/authenticated ─────────
alter table public.calls         enable row level security;
alter table public.likes         enable row level security;
alter table public.saved_tokens  enable row level security;
alter table public.launch_drafts enable row level security;
alter table public.usuarios      enable row level security;

-- Elimina políticas antiguas (p. ej. las que permitían escribir con la anon key desde el navegador).
do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('calls', 'likes', 'saved_tokens', 'launch_drafts', 'usuarios')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

revoke all on table public.calls, public.likes, public.saved_tokens, public.launch_drafts, public.usuarios
  from anon, authenticated;

-- ───────── Storage: bucket público `avatars` (lectura pública, escritura solo servidor) ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = true,
      file_size_limit = 5242880,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

-- Quita políticas previas del bucket avatars (las de escritura con anon key ya no se usan)…
do $$
declare p record;
begin
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects'
      and (coalesce(qual, '') ilike '%avatars%' or coalesce(with_check, '') ilike '%avatars%')
  loop
    execute format('drop policy if exists %I on storage.objects', p.policyname);
  end loop;
end $$;

-- …y deja únicamente lectura pública. Sin políticas de insert/update/delete: solo la
-- service_role (que ignora RLS) puede subir, desde /api/profile/avatar.
create policy "avatars_public_read" on storage.objects
  for select to public
  using (bucket_id = 'avatars');
