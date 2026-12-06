-- =====================================================================
-- Migration 004 : fiches etudiants completees par l'admin
--  - matricule borne a 30 caracteres
--  - admin_update_profile() : seul moyen de modifier nom / telephone /
--    matricule d'un autre compte (reserve aux admins, journalise)
-- =====================================================================

alter table public.profiles drop constraint if exists profiles_matricule_len;
alter table public.profiles
  add constraint profiles_matricule_len
  check (matricule is null or char_length(matricule) between 1 and 30);

create or replace function public.admin_update_profile(
  target_user uuid,
  new_full_name text,
  new_phone text,
  new_matricule text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  old_row public.profiles;
begin
  if actor is null or not public.is_admin() then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;

  select * into old_row from public.profiles where id = target_user;
  if not found then
    raise exception 'Utilisateur introuvable' using errcode = 'P0002';
  end if;

  update public.profiles
  set full_name = trim(coalesce(new_full_name, '')),
      phone = nullif(trim(coalesce(new_phone, '')), ''),
      matricule = nullif(trim(coalesce(new_matricule, '')), '')
  where id = target_user;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (
    actor,
    'admin_update_profile',
    'profiles',
    target_user::text,
    jsonb_build_object(
      'old_full_name', old_row.full_name, 'new_full_name', trim(coalesce(new_full_name, '')),
      'old_phone', old_row.phone, 'new_phone', nullif(trim(coalesce(new_phone, '')), ''),
      'old_matricule', old_row.matricule, 'new_matricule', nullif(trim(coalesce(new_matricule, '')), '')
    )
  );
end;
$$;

revoke all on function public.admin_update_profile(uuid, text, text, text) from public, anon;
grant execute on function public.admin_update_profile(uuid, text, text, text) to authenticated;

select proname, prosecdef as security_definer
from pg_proc
where pronamespace = 'public'::regnamespace and proname = 'admin_update_profile';