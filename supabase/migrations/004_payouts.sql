-- 004: pagos automáticos de referidos (wallet caliente) + estado del cron.
-- Libro de pagos idempotente: la fila 'pending' se crea ANTES de enviar y guarda la firma antes de transmitir,
-- así un reintento o un cron simultáneo nunca paga dos veces lo mismo.
create table if not exists public.referral_payouts (
  id                  bigint generated always as identity primary key,
  referrer_id         text        not null,
  wallet              text        not null,
  amount_lamports     bigint      not null check (amount_lamports > 0),
  status              text        not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  signature           text        unique check (signature is null or char_length(signature) between 64 and 100),
  last_valid_block_height bigint,
  error               text,
  created_at          timestamptz not null default now(),
  confirmed_at        timestamptz
);
create index if not exists referral_payouts_referrer_idx on public.referral_payouts (referrer_id, status);
create index if not exists referral_payouts_created_idx on public.referral_payouts (created_at desc);
-- Un solo pago en curso por referidor (evita carreras entre ejecuciones simultáneas del cron).
create unique index if not exists referral_payouts_one_pending on public.referral_payouts (referrer_id) where status = 'pending';

-- Estado/latido del cron (una fila por tarea) para mostrarlo en el panel admin.
create table if not exists public.cron_runs (
  task        text        primary key,
  last_run_at timestamptz not null default now(),
  ok          boolean     not null default true,
  summary     jsonb       not null default '{}'::jsonb
);

-- Agregados en la base (Supabase limita a 1000 filas por petición; así los totales son siempre exactos).
create or replace view public.referral_earnings as
  select r.referrer_id,
         count(distinct r.referee_id)::bigint as referees,
         coalesce(sum(t.fee_lamports), 0)::bigint as fee_lamports
  from public.referrals r
  left join public.trades t on t.user_id = r.referee_id
  group by r.referrer_id;

create or replace view public.referral_paid as
  select referrer_id, coalesce(sum(amount_lamports), 0)::bigint as paid_lamports
  from public.referral_payouts
  where status in ('pending', 'sent')
  group by referrer_id;

create or replace view public.platform_fee_totals as
  select count(*)::bigint as swaps, coalesce(sum(fee_lamports), 0)::bigint as fee_lamports
  from public.trades
  where fee_lamports > 0;

alter table public.referral_payouts enable row level security;
alter table public.cron_runs        enable row level security;

do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public' and tablename in ('referral_payouts', 'cron_runs')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

revoke all on table public.referral_payouts, public.cron_runs from anon, authenticated;
revoke all on table public.referral_earnings, public.referral_paid, public.platform_fee_totals from anon, authenticated;
