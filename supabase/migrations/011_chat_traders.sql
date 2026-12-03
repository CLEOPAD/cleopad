-- 011: chat en vivo por token (token_chat) y aviso a seguidores cuando un trader compra (kind 'follow_trade').
-- Mismo modelo que el resto: RLS activo SIN políticas; solo las Pages Functions (service_role) leen/escriben,
-- así el correo/ID nunca sale por la clave anónima. Idempotente.
-- Seguir traders reutiliza la tabla existente public.follows.

create table if not exists public.token_chat (
  id         bigint generated always as identity primary key,
  mint       text        not null check (char_length(mint) between 32 and 64),
  user_id    text        not null,
  message    text        not null check (char_length(message) between 1 and 280),
  created_at timestamptz not null default now()
);
create index if not exists token_chat_mint_idx on public.token_chat (mint, id desc);
create index if not exists token_chat_user_idx on public.token_chat (user_id, created_at desc);
alter table public.token_chat enable row level security;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('alert', 'follow_call', 'follower', 'referral', 'system', 'launch', 'follow_trade'));

create index if not exists trades_created_idx on public.trades (created_at desc);

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on table public.token_chat to service_role;
    grant all on all sequences in schema public to service_role;
  end if;
end $$;
notify pgrst, 'reload schema';
