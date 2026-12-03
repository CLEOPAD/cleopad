-- 008: edición de monedas lanzadas (imagen/descripción/redes), moderación de imágenes y piloto automático del cron. Idempotente.
-- Pegar completa en el SQL Editor de Supabase (después de 001–007).

alter table public.dbc_launches add column if not exists image_hidden    boolean     not null default false;  -- un admin/moderador ocultó la imagen
alter table public.dbc_launches add column if not exists image_hidden_by text;
alter table public.dbc_launches add column if not exists image_hidden_at timestamptz;
alter table public.dbc_launches add column if not exists edited_at       timestamptz;                           -- última edición del creador (límite de frecuencia)

-- El cron ahora también registra el barrido a tesorería ('sweep') y la creación automática de la config ('config').
alter table public.dbc_claims drop constraint if exists dbc_claims_kind_check;
alter table public.dbc_claims add constraint dbc_claims_kind_check check (kind in ('trading', 'creation', 'auto', 'migration', 'sweep', 'config'));
