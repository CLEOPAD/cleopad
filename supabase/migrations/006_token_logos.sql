-- 006: caché persistente de logos de tokens (la API /api/logo/:mint la rellena sola). Idempotente.
create table if not exists public.token_logos (
  mint       text primary key check (char_length(mint) between 32 and 44),
  url        text check (url is null or (char_length(url) <= 600 and url like 'https://%')),
  source     text,
  checked_at timestamptz not null default now()
);
create index if not exists token_logos_checked_idx on public.token_logos (checked_at);

alter table public.token_logos enable row level security;
do $$
declare p record;
begin
  for p in select schemaname, tablename, policyname from pg_policies where schemaname = 'public' and tablename = 'token_logos'
  loop execute format('drop policy if exists %I on %I.%I', p.policyname, p.schemaname, p.tablename); end loop;
end $$;
revoke all on table public.token_logos from anon, authenticated;
