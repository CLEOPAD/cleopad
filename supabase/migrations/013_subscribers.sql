-- 013: lista de correo propia de CLEOPAD ("Alertas en tu correo"). Idempotente.
-- Solo el servidor (service_role) puede leerla o escribirla. RLS activado SIN políticas: anon/authenticated no ven nada.
create table if not exists public.subscribers (
  id bigserial primary key,
  email text not null unique check (email = lower(email) and length(email) between 5 and 254),
  wallet text,
  source text,
  referrer text,
  unsubscribed boolean not null default false,
  unsub_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);
alter table public.subscribers enable row level security;
revoke all on public.subscribers from anon, authenticated;
revoke all on sequence public.subscribers_id_seq from anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on public.subscribers to service_role;
    grant all on sequence public.subscribers_id_seq to service_role;
  end if;
end $$;
notify pgrst, 'reload schema';
