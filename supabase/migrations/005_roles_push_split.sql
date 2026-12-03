-- 005: roles de equipo (moderadores), suscripciones Web Push, reparto de comisiones y avatares. Idempotente.

-- ───────── staff_roles: el admin dueño (ADMIN_EMAILS / tesorería / ADMIN_PRIVY_IDS) concede 'moderator' ─────────
create table if not exists public.staff_roles (
  user_id    text primary key,
  role       text        not null default 'moderator' check (role in ('moderator')),
  granted_by text        not null,
  note       text        check (note is null or char_length(note) <= 120),
  created_at timestamptz not null default now()
);

-- ───────── push_subscriptions: Web Push (VAPID) del navegador/PWA ─────────
create table if not exists public.push_subscriptions (
  endpoint   text primary key check (char_length(endpoint) between 20 and 1000 and endpoint like 'https://%'),
  user_id    text        not null,
  p256dh     text        not null check (char_length(p256dh) between 80 and 100),
  auth       text        not null check (char_length(auth) between 16 and 40),
  ua         text,
  failures   integer     not null default 0,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- Notificaciones: marca de envío push (el cron envía las pendientes).
alter table public.notifications add column if not exists pushed_at timestamptz;
create index if not exists notifications_unpushed_idx on public.notifications (created_at) where pushed_at is null;

-- ───────── Comisiones repartidas: cuánto de cada pago fue a la wallet de pagos ─────────
alter table public.fee_payments add column if not exists hot_lamports bigint not null default 0 check (hot_lamports >= 0);

-- Lo que ganan los referidores ahora incluye las comisiones de verificación/lanzamiento/boost de sus referidos.
create or replace view public.referral_earnings as
  select r.referrer_id,
         count(distinct r.referee_id)::bigint as referees,
         coalesce(sum(
           coalesce((select sum(t.fee_lamports) from public.trades t where t.user_id = r.referee_id), 0)
           + coalesce((select sum(f.lamports) from public.fee_payments f where f.user_id = r.referee_id and f.applied), 0)
         ), 0)::bigint as fee_lamports
  from public.referrals r
  group by r.referrer_id;

-- ───────── RLS: denegar todo a anon/authenticated ─────────
alter table public.staff_roles        enable row level security;
alter table public.push_subscriptions enable row level security;

do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('staff_roles', 'push_subscriptions')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

revoke all on table public.staff_roles, public.push_subscriptions from anon, authenticated;
revoke all on table public.referral_earnings from anon, authenticated;
