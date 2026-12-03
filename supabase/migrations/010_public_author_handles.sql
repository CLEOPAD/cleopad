-- 010: los nombres públicos de autor no pueden ser un correo.
-- Sustituye author_handle que parece un email por el username actual del perfil
-- (o por un alias anónimo). También limpia títulos de notificaciones.
-- Idempotente. El GET de /calls y /leaderboard además une el perfil en vivo,
-- así que un cambio de foto o de nombre se ve en las calls antiguas sin otro backfill.

update public.calls c
set author_handle = '@' || ltrim(u.username, '@')
from public.usuarios u
where c.author_id = u.privy_user_id
  and u.username is not null
  and length(trim(u.username)) > 0
  and position('@' in u.username) = 0
  and position('@' in c.author_handle) > 0
  and c.author_handle ~ '[^[:space:]@]+@[^[:space:]@]+';

update public.calls
set author_handle = 'usuario-' || right(replace(author_id, 'did:privy:', ''), 6)
where position('@' in author_handle) > 0
  and author_handle ~ '[^[:space:]@]+@[^[:space:]@]+';

update public.notifications
set title = regexp_replace(title, '[^[:space:]@]+@[^[:space:]@]+', 'un trader', 'g'),
    body  = case when body is null then null else regexp_replace(body, '[^[:space:]@]+@[^[:space:]@]+', 'un trader', 'g') end
where title ~ '[^[:space:]@]+@[^[:space:]@]+'
   or coalesce(body, '') ~ '[^[:space:]@]+@[^[:space:]@]+';
