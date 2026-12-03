-- 007: lanzamientos reales con Meteora Dynamic Bonding Curve (DBC). Idempotente.
-- Pegar completa en el SQL Editor de Supabase (después de 001–006).

-- ───────── dbc_settings: ajustes del servidor (p. ej. la dirección de la config DBC de CLEOPAD) ─────────
create table if not exists public.dbc_settings (
  key        text primary key check (char_length(key) between 1 and 40),
  value      text        not null check (char_length(value) <= 400),
  updated_by text,
  updated_at timestamptz not null default now()
);

-- ───────── dbc_launches: cada moneda lanzada desde CLEOPAD ─────────
create table if not exists public.dbc_launches (
  id                bigint generated always as identity primary key,
  user_id           text        not null,                               -- Privy id del creador
  wallet            text        not null,                               -- wallet que firmó el lanzamiento (creador on-chain)
  mint              text        not null unique check (char_length(mint) between 32 and 44),
  pool              text        not null unique check (char_length(pool) between 32 and 44),
  config            text        not null check (char_length(config) between 32 and 44),
  name              text        not null check (char_length(name) between 1 and 32),
  symbol            text        not null check (char_length(symbol) between 1 and 10),
  description       text        check (description is null or char_length(description) <= 600),
  image_url         text        check (image_url is null or (char_length(image_url) <= 400 and image_url like 'https://%')),
  metadata_uri      text        not null check (char_length(metadata_uri) <= 200 and metadata_uri like 'https://%'),
  twitter           text        check (twitter is null or char_length(twitter) <= 120),
  telegram          text        check (telegram is null or char_length(telegram) <= 120),
  website           text        check (website is null or char_length(website) <= 200),
  dev_buy_lamports  bigint      not null default 0 check (dev_buy_lamports >= 0),
  status            text        not null default 'pending' check (status in ('pending', 'live', 'failed')),
  signature         text        check (signature is null or char_length(signature) between 64 and 100),
  fee_payment_id    bigint      references public.fee_payments (id),
  creation_fee_claimed boolean  not null default false,                  -- la tarifa de creación on-chain ya se cobró (feeClaimer)
  created_at        timestamptz not null default now(),
  confirmed_at      timestamptz,
  -- Estado de la curva (lo refresca el cron cada 5 min; la app también lee on-chain en vivo):
  quote_reserve_lamports  bigint  not null default 0,
  threshold_lamports      bigint  not null default 0,
  curve_complete    boolean     not null default false,
  migrated          boolean     not null default false,
  completed_at      timestamptz,                                         -- cuándo se detectó la curva completa
  migrated_at       timestamptz,
  migration_attempted_at timestamptz,
  price_sol         numeric,
  market_cap_sol    numeric,
  partner_unclaimed_lamports bigint not null default 0,
  creator_unclaimed_lamports bigint not null default 0,
  synced_at         timestamptz
);
create index if not exists dbc_launches_status_idx  on public.dbc_launches (status, created_at desc);
create index if not exists dbc_launches_user_idx    on public.dbc_launches (user_id, created_at desc);
create index if not exists dbc_launches_progress_idx on public.dbc_launches (migrated, curve_complete, quote_reserve_lamports desc) where status = 'live';

-- ───────── dbc_claims: cobros de comisiones del partner registrados (auditoría) ─────────
create table if not exists public.dbc_claims (
  id         bigint generated always as identity primary key,
  signature  text        not null unique check (char_length(signature) between 64 and 100),
  kind       text        not null check (kind in ('trading', 'creation', 'auto', 'migration')),
  pools      text[]      not null default '{}',
  lamports   bigint      not null default 0 check (lamports >= 0),
  by_user    text,
  created_at timestamptz not null default now()
);

-- ───────── Storage: bucket público con la imagen y el JSON de metadatos de cada token ─────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('launch-assets', 'launch-assets', true, 1048576, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/json'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ───────── notifications: nuevo tipo 'launch' (tu moneda se graduó, curva llena…) ─────────
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('alert', 'follow_call', 'follower', 'referral', 'system', 'launch'));

-- ───────── RLS: denegar todo a anon/authenticated (solo el servidor con service_role) ─────────
alter table public.dbc_settings enable row level security;
alter table public.dbc_launches enable row level security;
alter table public.dbc_claims   enable row level security;

do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('dbc_settings', 'dbc_launches', 'dbc_claims')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

revoke all on table public.dbc_settings, public.dbc_launches, public.dbc_claims from anon, authenticated;
