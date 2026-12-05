-- =====================================================================
-- class-room / InfiniCare Studio : migration 001 (fondations)
-- =====================================================================

-- 1. Types ------------------------------------------------------------
do $$ begin
  create type public.app_role as enum ('admin', 'teacher', 'student');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.account_status as enum ('pending', 'active', 'suspended', 'rejected');
exception when duplicate_object then null; end $$;

-- 2. Table profiles ---------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '' check (char_length(full_name) <= 120),
  phone text check (phone is null or char_length(phone) <= 30),
  avatar text check (avatar is null or char_length(avatar) <= 16),
  matricule text unique,
  role public.app_role not null default 'student',
  status public.account_status not null default 'pending',
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists profiles_status_idx on public.profiles (status);
create index if not exists profiles_role_idx on public.profiles (role);

alter table public.profiles enable row level security;

-- 3. Table audit_log --------------------------------------------------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  action text not null,
  target_table text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.audit_log enable row level security;

-- 4. Fonctions utilitaires -------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.status = 'active' and p.role = 'admin'
  );
$$;

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.status = 'active' and p.role in ('admin', 'teacher')
  );
$$;

revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_staff() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_staff() to authenticated;

-- 5. Creation automatique du profil a l'inscription -------------------
-- Le role et le statut ne sont JAMAIS lus depuis les donnees envoyees par l'utilisateur.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    left(coalesce(trim(new.raw_user_meta_data ->> 'full_name'), ''), 120)
  );
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_user_email_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

revoke all on function public.handle_user_email_change() from public, anon, authenticated;

drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row
  when (old.email is distinct from new.email)
  execute function public.handle_user_email_change();

-- 6. Droits d'acces (permissions explicites, colonne par colonne) -----
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, phone, avatar) on public.profiles to authenticated;

revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

-- 7. Politiques RLS ---------------------------------------------------
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists profiles_select_staff on public.profiles;
create policy profiles_select_staff on public.profiles
  for select to authenticated
  using (public.is_staff());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists audit_log_select_admin on public.audit_log;
create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using (public.is_admin());

-- 8. Validation des comptes par l'admin (seul moyen de changer role/statut)
create or replace function public.admin_set_user_access(
  target_user uuid,
  new_role public.app_role,
  new_status public.account_status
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

  if target_user = actor then
    raise exception 'Un administrateur ne peut pas modifier son propre acces' using errcode = '42501';
  end if;

  select * into old_row from public.profiles where id = target_user;
  if not found then
    raise exception 'Utilisateur introuvable' using errcode = 'P0002';
  end if;

  update public.profiles
  set role = new_role,
      status = new_status,
      approved_by = case when new_status = 'active' then actor else approved_by end,
      approved_at = case when new_status = 'active' then now() else approved_at end
  where id = target_user;

  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values (
    actor,
    'admin_set_user_access',
    'profiles',
    target_user::text,
    jsonb_build_object(
      'old_role', old_row.role, 'new_role', new_role,
      'old_status', old_row.status, 'new_status', new_status
    )
  );
end;
$$;

revoke all on function public.admin_set_user_access(uuid, public.app_role, public.account_status) from public, anon;
grant execute on function public.admin_set_user_access(uuid, public.app_role, public.account_status) to authenticated;

-- 9. Verification : les deux tables doivent afficher rowsecurity = true
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;