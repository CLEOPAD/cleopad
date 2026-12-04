-- 012: comentarios y vistas de calls (barra social tipo X).
-- Los likes siguen en public.likes (migración 001). RLS activo SIN políticas;
-- solo las Pages Functions (service_role) leen/escriben. Idempotente.

create table if not exists public.call_comments (
  id         bigint generated always as identity primary key,
  call_id    bigint      not null references public.calls(id) on delete cascade,
  user_id    text        not null,
  message    text        not null check (char_length(message) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists call_comments_call_idx on public.call_comments (call_id, id desc);
create index if not exists call_comments_user_idx on public.call_comments (user_id, created_at desc);
alter table public.call_comments enable row level security;

create table if not exists public.call_views (
  call_id    bigint      not null references public.calls(id) on delete cascade,
  viewer_key text        not null check (char_length(viewer_key) between 8 and 80),
  created_at timestamptz not null default now(),
  primary key (call_id, viewer_key)
);
alter table public.call_views enable row level security;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on table public.call_comments to service_role;
    grant all on table public.call_views to service_role;
    grant all on all sequences in schema public to service_role;
  end if;
end $$;
notify pgrst, 'reload schema';
