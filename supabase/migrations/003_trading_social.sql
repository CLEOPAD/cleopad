-- CLEOPAD · migración 003: trading (swaps vía Jupiter), cartera/PnL, seguir traders, ranking de callers,
-- alertas de precio + notificaciones y referidos. Pegar completa en el SQL Editor (después de 001 y 002). Idempotente.
-- Mismo modelo: RLS activo SIN políticas; solo las Pages Functions (service_role) leen/escriben.

-- ───────── calls: precio al momento de la call (para medir el rendimiento del caller) ─────────
alter table public.calls add column if not exists price_at_call numeric;
alter table public.calls add column if not exists token_symbol text check (token_symbol is null or char_length(token_symbol) <= 24);
create index if not exists calls_token_idx on public.calls (token_address) where token_address is not null;

-- ───────── trades: swaps confirmados on-chain hechos desde CLEOPAD ─────────
create table if not exists public.trades (
  id            bigint generated always as identity primary key,
  signature     text        not null unique check (char_length(signature) between 64 and 100),
  user_id       text        not null,
  wallet        text        not null,
  mint          text        not null,
  side          text        not null check (side in ('buy', 'sell')),
  token_amount  numeric     not null check (token_amount >= 0),   -- en unidades (ya con decimales aplicados)
  sol_amount    numeric     not null check (sol_amount >= 0),     -- SOL gastado (compra) o recibido (venta)
  fee_lamports  bigint      not null default 0 check (fee_lamports >= 0), -- comisión de plataforma cobrada
  price_sol     numeric,                                          -- SOL por token
  created_at    timestamptz not null default now()
);
create index if not exists trades_user_idx on public.trades (user_id, created_at desc);
create index if not exists trades_user_mint_idx on public.trades (user_id, mint);

-- ───────── follows: seguir a otros traders/callers ─────────
create table if not exists public.follows (
  follower_id text        not null,
  followee_id text        not null,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  constraint follows_not_self check (follower_id <> followee_id)
);
create index if not exists follows_followee_idx on public.follows (followee_id);

-- ───────── price_alerts: alertas de precio (se evalúan al consultar notificaciones) ─────────
create table if not exists public.price_alerts (
  id           bigint generated always as identity primary key,
  user_id      text        not null,
  mint         text        not null,
  symbol       text        check (symbol is null or char_length(symbol) <= 24),
  direction    text        not null check (direction in ('above', 'below')),
  target_usd   numeric     not null check (target_usd > 0),
  active       boolean     not null default true,
  triggered_at timestamptz,
  created_at   timestamptz not null default now()
);
create index if not exists price_alerts_user_idx on public.price_alerts (user_id, active);

-- ───────── notifications: bandeja in-app ─────────
create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    text        not null,
  kind       text        not null check (kind in ('alert', 'follow_call', 'follower', 'referral', 'system')),
  title      text        not null check (char_length(title) <= 120),
  body       text        check (body is null or char_length(body) <= 400),
  mint       text,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- ───────── referidos ─────────
create table if not exists public.referral_codes (
  user_id    text        primary key,
  code       text        not null unique check (code ~ '^[A-Z0-9]{4,16}$'),
  created_at timestamptz not null default now()
);
create table if not exists public.referrals (
  referee_id  text        primary key,                 -- cada usuario solo puede tener un referidor
  referrer_id text        not null,
  code        text        not null,
  created_at  timestamptz not null default now(),
  constraint referrals_not_self check (referee_id <> referrer_id)
);
create index if not exists referrals_referrer_idx on public.referrals (referrer_id);

-- ───────── RLS ─────────
alter table public.trades         enable row level security;
alter table public.follows        enable row level security;
alter table public.price_alerts   enable row level security;
alter table public.notifications  enable row level security;
alter table public.referral_codes enable row level security;
alter table public.referrals      enable row level security;

do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('trades', 'follows', 'price_alerts', 'notifications', 'referral_codes', 'referrals')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

revoke all on table public.trades, public.follows, public.price_alerts, public.notifications, public.referral_codes, public.referrals
  from anon, authenticated;
