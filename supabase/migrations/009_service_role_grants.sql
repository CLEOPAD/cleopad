-- 009: permisos explícitos para service_role. Los proyectos nuevos de Supabase ya no dan acceso automático a las tablas
-- creadas con el SQL Editor: sin esto toda la API del servidor responde "permission denied for table ...". Idempotente.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant all on all tables in schema public to service_role;
    grant all on all sequences in schema public to service_role;
    grant execute on all functions in schema public to service_role;
    alter default privileges in schema public grant all on tables to service_role;
    alter default privileges in schema public grant all on sequences to service_role;
    alter default privileges in schema public grant execute on functions to service_role;
  end if;
end $$;
-- Aviso a PostgREST para que recargue el esquema.
notify pgrst, 'reload schema';
