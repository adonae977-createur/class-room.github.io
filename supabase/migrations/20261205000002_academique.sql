-- =====================================================================
-- class-room / InfiniCare Studio : migration 002 (modele academique)
-- =====================================================================

-- 1. Tables -----------------------------------------------------------
create table if not exists public.promotions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  academic_year text not null check (academic_year ~ '^[0-9]{4}-[0-9]{4}$'),
  level text check (level is null or char_length(level) <= 20),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, academic_year)
);

create table if not exists public.enrollments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  promotion_id uuid not null references public.promotions (id) on delete restrict,
  is_current boolean not null default true,
  enrolled_at timestamptz not null default now(),
  unique (student_id, promotion_id)
);
create unique index if not exists enrollments_one_current_per_student on public.enrollments (student_id) where is_current;
create index if not exists enrollments_promotion_idx on public.enrollments (promotion_id);

create table if not exists public.teacher_assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles (id) on delete cascade,
  promotion_id uuid not null references public.promotions (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (teacher_id, promotion_id)
);
create index if not exists teacher_assignments_promotion_idx on public.teacher_assignments (promotion_id);

create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  category text not null check (char_length(category) between 1 and 80),
  description text check (description is null or char_length(description) <= 2000),
  instructor_name text check (instructor_name is null or char_length(instructor_name) <= 120),
  duration_minutes integer check (duration_minutes is null or duration_minutes between 0 and 6000),
  is_published boolean not null default false,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists courses_author_idx on public.courses (author_id);

create table if not exists public.course_promotions (
  course_id uuid not null references public.courses (id) on delete cascade,
  promotion_id uuid not null references public.promotions (id) on delete cascade,
  primary key (course_id, promotion_id)
);
create index if not exists course_promotions_promotion_idx on public.course_promotions (promotion_id);

create table if not exists public.course_files (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses (id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  storage_path text not null unique check (char_length(storage_path) <= 500),
  mime_type text,
  size_bytes bigint check (size_bytes is null or (size_bytes > 0 and size_bytes <= 52428800)),
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists course_files_course_idx on public.course_files (course_id);

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  promotion_id uuid not null references public.promotions (id) on delete restrict,
  title text not null check (char_length(title) between 1 and 200),
  event_type text not null check (event_type in ('exam', 'stage', 'td', 'cours', 'autre')),
  event_date date not null,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists events_promotion_date_idx on public.events (promotion_id, event_date);

create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  promotion_id uuid not null references public.promotions (id) on delete restrict,
  course_id uuid references public.courses (id) on delete set null,
  title text not null default 'Appel' check (char_length(title) between 1 and 200),
  session_date date not null default current_date,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists attendance_sessions_promotion_idx on public.attendance_sessions (promotion_id, session_date);

create table if not exists public.attendance_records (
  session_id uuid not null references public.attendance_sessions (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('present', 'absent', 'late', 'excused')),
  recorded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  recorded_at timestamptz not null default now(),
  primary key (session_id, student_id)
);
create index if not exists attendance_records_student_idx on public.attendance_records (student_id);

alter table public.promotions enable row level security;
alter table public.enrollments enable row level security;
alter table public.teacher_assignments enable row level security;
alter table public.courses enable row level security;
alter table public.course_promotions enable row level security;
alter table public.course_files enable row level security;
alter table public.events enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;

-- 2. Fonctions de controle d'acces (security definer, appelees par les politiques RLS)
create or replace function public.safe_uuid(v text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return v::uuid;
exception when others then
  return null;
end;
$$;

create or replace function public.is_teacher()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.status = 'active' and p.role = 'teacher'
  );
$$;

create or replace function public.is_teacher_of_promotion(p_promotion uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.teacher_assignments ta
    join public.profiles p on p.id = ta.teacher_id
    where ta.teacher_id = (select auth.uid())
      and ta.promotion_id = p_promotion
      and p.status = 'active' and p.role = 'teacher'
  );
$$;

create or replace function public.is_student_of_promotion(p_promotion uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.enrollments e
    join public.profiles p on p.id = e.student_id
    where e.student_id = (select auth.uid())
      and e.promotion_id = p_promotion
      and e.is_current
      and p.status = 'active' and p.role = 'student'
  );
$$;

create or replace function public.can_read_promotion(p_promotion uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or public.is_teacher_of_promotion(p_promotion)
      or public.is_student_of_promotion(p_promotion);
$$;

create or replace function public.teacher_can_see_student(p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.enrollments e
    where e.student_id = p_student
      and e.is_current
      and public.is_teacher_of_promotion(e.promotion_id)
  );
$$;

create or replace function public.can_manage_course(p_course uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (
        select 1 from public.courses c
        where c.id = p_course
          and c.author_id = (select auth.uid())
          and public.is_teacher()
      );
$$;

create or replace function public.can_read_course(p_course uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_manage_course(p_course)
      or exists (
        select 1
        from public.courses c
        join public.course_promotions cp on cp.course_id = c.id
        where c.id = p_course
          and c.is_published
          and (public.is_teacher_of_promotion(cp.promotion_id)
               or public.is_student_of_promotion(cp.promotion_id))
      );
$$;

create or replace function public.is_teacher_of_session(p_session uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.attendance_sessions s
    where s.id = p_session and public.is_teacher_of_promotion(s.promotion_id)
  );
$$;

create or replace function public.can_record_attendance(p_session uuid, p_student uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.attendance_sessions s
    where s.id = p_session
      and (public.is_admin() or public.is_teacher_of_promotion(s.promotion_id))
      and exists (
        select 1 from public.enrollments e
        where e.student_id = p_student and e.promotion_id = s.promotion_id and e.is_current
      )
  );
$$;

revoke all on function public.safe_uuid(text) from public, anon;
revoke all on function public.is_teacher() from public, anon;
revoke all on function public.is_teacher_of_promotion(uuid) from public, anon;
revoke all on function public.is_student_of_promotion(uuid) from public, anon;
revoke all on function public.can_read_promotion(uuid) from public, anon;
revoke all on function public.teacher_can_see_student(uuid) from public, anon;
revoke all on function public.can_manage_course(uuid) from public, anon;
revoke all on function public.can_read_course(uuid) from public, anon;
revoke all on function public.is_teacher_of_session(uuid) from public, anon;
revoke all on function public.can_record_attendance(uuid, uuid) from public, anon;
grant execute on function public.safe_uuid(text) to authenticated;
grant execute on function public.is_teacher() to authenticated;
grant execute on function public.is_teacher_of_promotion(uuid) to authenticated;
grant execute on function public.is_student_of_promotion(uuid) to authenticated;
grant execute on function public.can_read_promotion(uuid) to authenticated;
grant execute on function public.teacher_can_see_student(uuid) to authenticated;
grant execute on function public.can_manage_course(uuid) to authenticated;
grant execute on function public.can_read_course(uuid) to authenticated;
grant execute on function public.is_teacher_of_session(uuid) to authenticated;
grant execute on function public.can_record_attendance(uuid, uuid) to authenticated;

-- 3. Triggers : dates, coherence des roles, journal d'audit ------------
drop trigger if exists promotions_set_updated_at on public.promotions;
create trigger promotions_set_updated_at
  before update on public.promotions
  for each row execute function public.set_updated_at();

drop trigger if exists courses_set_updated_at on public.courses;
create trigger courses_set_updated_at
  before update on public.courses
  for each row execute function public.set_updated_at();

create or replace function public.check_member_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.app_role;
begin
  if tg_table_name = 'enrollments' then
    select role into r from public.profiles where id = new.student_id;
    if r is distinct from 'student'::public.app_role then
      raise exception 'Seul un compte etudiant peut etre inscrit a une promotion' using errcode = '23514';
    end if;
  elsif tg_table_name = 'teacher_assignments' then
    select role into r from public.profiles where id = new.teacher_id;
    if r is distinct from 'teacher'::public.app_role then
      raise exception 'Seul un compte formateur peut etre affecte a une promotion' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.check_member_role() from public, anon, authenticated;

drop trigger if exists enrollments_check_role on public.enrollments;
create trigger enrollments_check_role
  before insert or update on public.enrollments
  for each row execute function public.check_member_role();

drop trigger if exists teacher_assignments_check_role on public.teacher_assignments;
create trigger teacher_assignments_check_role
  before insert or update on public.teacher_assignments
  for each row execute function public.check_member_role();

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  rec jsonb;
begin
  if tg_op = 'DELETE' then
    rec := to_jsonb(old);
  else
    rec := to_jsonb(new);
  end if;
  insert into public.audit_log (actor_id, action, target_table, target_id, details)
  values ((select auth.uid()), lower(tg_op), tg_table_name, rec ->> 'id', jsonb_build_object('row', rec));
  return null;
end;
$$;

revoke all on function public.audit_row_change() from public, anon, authenticated;

drop trigger if exists promotions_audit on public.promotions;
create trigger promotions_audit
  after insert or update or delete on public.promotions
  for each row execute function public.audit_row_change();

drop trigger if exists enrollments_audit on public.enrollments;
create trigger enrollments_audit
  after insert or update or delete on public.enrollments
  for each row execute function public.audit_row_change();

drop trigger if exists teacher_assignments_audit on public.teacher_assignments;
create trigger teacher_assignments_audit
  after insert or update or delete on public.teacher_assignments
  for each row execute function public.audit_row_change();

-- 4. Droits d'acces explicites (anon : rien ; authenticated : limite par les RLS)
revoke all on public.promotions from anon, authenticated;
revoke all on public.enrollments from anon, authenticated;
revoke all on public.teacher_assignments from anon, authenticated;
revoke all on public.courses from anon, authenticated;
revoke all on public.course_promotions from anon, authenticated;
revoke all on public.course_files from anon, authenticated;
revoke all on public.events from anon, authenticated;
revoke all on public.attendance_sessions from anon, authenticated;
revoke all on public.attendance_records from anon, authenticated;

grant select, insert, update, delete on public.promotions to authenticated;
grant select, insert, update, delete on public.enrollments to authenticated;
grant select, insert, update, delete on public.teacher_assignments to authenticated;

grant select, delete on public.courses to authenticated;
grant insert (title, category, description, instructor_name, duration_minutes, is_published, author_id) on public.courses to authenticated;
grant update (title, category, description, instructor_name, duration_minutes, is_published) on public.courses to authenticated;

grant select, insert, delete on public.course_promotions to authenticated;

grant select, delete on public.course_files to authenticated;
grant insert (course_id, file_name, storage_path, mime_type, size_bytes) on public.course_files to authenticated;

grant select, delete on public.events to authenticated;
grant insert (promotion_id, title, event_type, event_date) on public.events to authenticated;
grant update (title, event_type, event_date) on public.events to authenticated;

grant select, delete on public.attendance_sessions to authenticated;
grant insert (promotion_id, course_id, title, session_date) on public.attendance_sessions to authenticated;
grant update (title, session_date) on public.attendance_sessions to authenticated;

grant select, delete on public.attendance_records to authenticated;
grant insert (session_id, student_id, status) on public.attendance_records to authenticated;
grant update (status) on public.attendance_records to authenticated;

-- 5. Politiques RLS ---------------------------------------------------
-- promotions
drop policy if exists promotions_select on public.promotions;
create policy promotions_select on public.promotions
  for select to authenticated
  using (public.can_read_promotion(id));

drop policy if exists promotions_admin_write on public.promotions;
create policy promotions_admin_write on public.promotions
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- enrollments
drop policy if exists enrollments_select on public.enrollments;
create policy enrollments_select on public.enrollments
  for select to authenticated
  using (
    public.is_admin()
    or student_id = (select auth.uid())
    or public.is_teacher_of_promotion(promotion_id)
  );

drop policy if exists enrollments_admin_write on public.enrollments;
create policy enrollments_admin_write on public.enrollments
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- teacher_assignments
drop policy if exists teacher_assignments_select on public.teacher_assignments;
create policy teacher_assignments_select on public.teacher_assignments
  for select to authenticated
  using (public.is_admin() or teacher_id = (select auth.uid()));

drop policy if exists teacher_assignments_admin_write on public.teacher_assignments;
create policy teacher_assignments_admin_write on public.teacher_assignments
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- courses
drop policy if exists courses_select on public.courses;
create policy courses_select on public.courses
  for select to authenticated
  using (public.can_read_course(id));

drop policy if exists courses_insert on public.courses;
create policy courses_insert on public.courses
  for insert to authenticated
  with check (
    public.is_admin()
    or (public.is_teacher() and author_id = (select auth.uid()))
  );

drop policy if exists courses_update on public.courses;
create policy courses_update on public.courses
  for update to authenticated
  using (public.can_manage_course(id))
  with check (public.can_manage_course(id));

drop policy if exists courses_delete on public.courses;
create policy courses_delete on public.courses
  for delete to authenticated
  using (public.can_manage_course(id));

-- course_promotions
drop policy if exists course_promotions_select on public.course_promotions;
create policy course_promotions_select on public.course_promotions
  for select to authenticated
  using (public.can_read_course(course_id));

drop policy if exists course_promotions_insert on public.course_promotions;
create policy course_promotions_insert on public.course_promotions
  for insert to authenticated
  with check (
    public.can_manage_course(course_id)
    and (public.is_admin() or public.is_teacher_of_promotion(promotion_id))
  );

drop policy if exists course_promotions_delete on public.course_promotions;
create policy course_promotions_delete on public.course_promotions
  for delete to authenticated
  using (public.can_manage_course(course_id));

-- course_files
drop policy if exists course_files_select on public.course_files;
create policy course_files_select on public.course_files
  for select to authenticated
  using (public.can_read_course(course_id));

drop policy if exists course_files_insert on public.course_files;
create policy course_files_insert on public.course_files
  for insert to authenticated
  with check (public.can_manage_course(course_id));

drop policy if exists course_files_delete on public.course_files;
create policy course_files_delete on public.course_files
  for delete to authenticated
  using (public.can_manage_course(course_id));

-- events
drop policy if exists events_select on public.events;
create policy events_select on public.events
  for select to authenticated
  using (public.can_read_promotion(promotion_id));

drop policy if exists events_staff_write on public.events;
create policy events_staff_write on public.events
  for all to authenticated
  using (public.is_admin() or public.is_teacher_of_promotion(promotion_id))
  with check (public.is_admin() or public.is_teacher_of_promotion(promotion_id));

-- attendance_sessions
drop policy if exists attendance_sessions_staff_all on public.attendance_sessions;
create policy attendance_sessions_staff_all on public.attendance_sessions
  for all to authenticated
  using (public.is_admin() or public.is_teacher_of_promotion(promotion_id))
  with check (public.is_admin() or public.is_teacher_of_promotion(promotion_id));

-- attendance_records
drop policy if exists attendance_records_select_own on public.attendance_records;
create policy attendance_records_select_own on public.attendance_records
  for select to authenticated
  using (student_id = (select auth.uid()));

drop policy if exists attendance_records_staff_all on public.attendance_records;
create policy attendance_records_staff_all on public.attendance_records
  for all to authenticated
  using (public.is_admin() or public.is_teacher_of_session(session_id))
  with check (public.can_record_attendance(session_id, student_id));

-- 6. Profils : un formateur ne voit plus que les etudiants de ses promotions
drop policy if exists profiles_select_staff on public.profiles;

drop policy if exists profiles_select_admin on public.profiles;
create policy profiles_select_admin on public.profiles
  for select to authenticated
  using (public.is_admin());

drop policy if exists profiles_select_teacher on public.profiles;
create policy profiles_select_teacher on public.profiles
  for select to authenticated
  using (public.is_teacher() and public.teacher_can_see_student(id));

-- 7. Stockage prive des fichiers de cours -----------------------------
-- Convention de chemin : {id_du_cours}/{nom_unique_du_fichier}
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'course-files', 'course-files', false, 52428800,
  array[
    'application/pdf',
    'image/png',
    'image/jpeg',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists course_files_storage_select on storage.objects;
create policy course_files_storage_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'course-files'
    and exists (
      select 1 from public.course_files f
      where f.storage_path = name and public.can_read_course(f.course_id)
    )
  );

drop policy if exists course_files_storage_insert on storage.objects;
create policy course_files_storage_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'course-files'
    and public.can_manage_course(public.safe_uuid((storage.foldername(name))[1]))
  );

drop policy if exists course_files_storage_delete on storage.objects;
create policy course_files_storage_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'course-files'
    and public.can_manage_course(public.safe_uuid((storage.foldername(name))[1]))
  );

-- 8. Verification : 11 tables, toutes avec rls = true et au moins 1 politique
select c.relname as table_name,
       c.relrowsecurity as rls,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
order by c.relname;