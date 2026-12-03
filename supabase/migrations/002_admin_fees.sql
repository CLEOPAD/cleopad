-- CLEOPAD · migración 002: admin único, verificaciones y comisiones en SOL.
-- Pegar completa en el SQL Editor de Supabase (después de 001). Es idempotente.
--
-- Mismo modelo de seguridad que 001: el navegador NUNCA habla con la base de datos; solo las
-- Pages Functions con la service_role key, tras verificar el JWT de Privy. RLS activo en todas
-- las tablas nuevas SIN políticas (acceso denegado por defecto) y sin privilegios para anon/authenticated.

-- ───────── usuarios: cuenta verificada ─────────
alter table public.usuarios add column if not exists verified    boolean     not null default false;
alter table public.usuarios add column if not exists verified_at timestamptz;

-- ───────── verified_tokens: tokens verificados por el admin (clave = mint) ─────────
create table if not exists public.verified_tokens (
  mint        text        primary key check (char_length(mint) between 32 and 64),
  verified_by text        not null,                                  -- Privy id del admin
  note        text        check (note is null or char_length(note) <= 280),
  created_at  timestamptz not null default now()
);

-- ───────── fee_payments: pagos en SOL ya usados (firma única => no se reutiliza) ─────────
create table if not exists public.fee_payments (
  id         bigint generated always as identity primary key,
  signature  text        not null unique check (char_length(signature) between 64 and 100),
  user_id    text        not null,                                   -- Privy id de quien paga
  wallet     text        not null,                                   -- wallet que firmó
  kind       text        not null check (kind in ('verification', 'launch', 'boost')),
  ref        text        not null,                                   -- 'token:<mint>' | 'account' | id de borrador | id de call
  lamports   bigint      not null check (lamports >= 0),
  treasury   text        not null,
  applied    boolean     not null default false,                     -- true cuando ya se creó la solicitud / envío / boost
  created_at timestamptz not null default now()
);
create index if not exists fee_payments_created_idx on public.fee_payments (created_at desc);
create index if not exists fee_payments_user_idx on public.fee_payments (user_id);

-- ───────── verification_requests: solicitudes de verificación (token o cuenta) ─────────
create table if not exists public.verification_requests (
  id              bigint generated always as identity primary key,
  user_id         text        not null,
  kind            text        not null check (kind in ('token', 'account')),
  mint            text,                                              -- solo kind = 'token'
  wallet          text,
  note            text        check (note is null or char_length(note) <= 500),
  status          text        not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  fee_payment_id  bigint      references public.fee_payments (id),
  resolution_note text        check (resolution_note is null or char_length(resolution_note) <= 280),
  resolved_by     text,
  resolved_at     timestamptz,
  created_at      timestamptz not null default now(),
  constraint verification_requests_mint_chk check ((kind = 'token') = (mint is not null))
);
create index if not exists verification_requests_status_idx on public.verification_requests (status, created_at desc);
create index if not exists verification_requests_user_idx on public.verification_requests (user_id, created_at desc);
-- Una sola solicitud pendiente por usuario y objetivo.
create unique index if not exists verification_requests_pending_uq
  on public.verification_requests (user_id, kind, coalesce(mint, ''))
  where status = 'pending';

-- ───────── launch_drafts: envío a revisión (con comisión) ─────────
alter table public.launch_drafts add column if not exists submitted_at timestamptz;
alter table public.launch_drafts add column if not exists fee_payment_id bigint references public.fee_payments (id);

-- ───────── calls: destacada (boost) por tiempo limitado ─────────
alter table public.calls add column if not exists boosted_until timestamptz;
alter table public.calls add column if not exists fee_payment_id bigint references public.fee_payments (id);

-- ───────── RLS: denegar todo a anon/authenticated ─────────
alter table public.verified_tokens        enable row level security;
alter table public.fee_payments           enable row level security;
alter table public.verification_requests  enable row level security;

do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname from pg_policies
    where schemaname = 'public'
      and tablename in ('verified_tokens', 'fee_payments', 'verification_requests')
  loop
    execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end $$;

revoke all on table public.verified_tokens, public.fee_payments, public.verification_requests
  from anon, authenticated;
