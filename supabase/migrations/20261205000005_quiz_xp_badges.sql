-- =====================================================================
-- Migration 005 : quiz, XP et badges (correction cote serveur)
--  - Les bonnes reponses (quiz_answers) ne sont lisibles par PERSONNE
--    cote client : elles ne transitent que par les fonctions ci-dessous.
--  - Toutes les ecritures passent par des fonctions validees
--    (save_quiz, delete_quiz, start/answer/finish_quiz_attempt).
--  - XP : 10 par bonne reponse + 50 si 100 %, premiere tentative seulement.
-- =====================================================================

-- 1. Tables -----------------------------------------------------------
create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 200),
  description text check (description is null or char_length(description) <= 1000),
  seconds_per_question integer not null default 30 check (seconds_per_question between 5 and 600),
  is_published boolean not null default false,
  author_id uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists quizzes_author_idx on public.quizzes (author_id);

create table if not exists public.quiz_promotions (
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  promotion_id uuid not null references public.promotions (id) on delete cascade,
  primary key (quiz_id, promotion_id)
);
create index if not exists quiz_promotions_promotion_idx on public.quiz_promotions (promotion_id);

create table if not exists public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  position integer not null check (position >= 1),
  prompt text not null check (char_length(prompt) between 1 and 1000),
  explanation text check (explanation is null or char_length(explanation) <= 1000),
  unique (quiz_id, position)
);

create table if not exists public.quiz_choices (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.quiz_questions (id) on delete cascade,
  position integer not null check (position between 1 and 6),
  label text not null check (char_length(label) between 1 and 500),
  unique (question_id, position)
);

create table if not exists public.quiz_answers (
  question_id uuid primary key references public.quiz_questions (id) on delete cascade,
  correct_choice_id uuid not null references public.quiz_choices (id) on delete cascade
);

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  attempt_number integer not null check (attempt_number >= 1),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  score integer check (score >= 0),
  total integer check (total >= 0),
  percent integer check (percent between 0 and 100),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  unique (quiz_id, student_id, attempt_number)
);
create unique index if not exists quiz_attempts_one_open on public.quiz_attempts (quiz_id, student_id) where finished_at is null;
create index if not exists quiz_attempts_student_idx on public.quiz_attempts (student_id);

create table if not exists public.quiz_attempt_answers (
  attempt_id uuid not null references public.quiz_attempts (id) on delete cascade,
  question_id uuid not null references public.quiz_questions (id) on delete cascade,
  choice_id uuid references public.quiz_choices (id) on delete set null,
  is_correct boolean not null,
  answered_at timestamptz not null default now(),
  primary key (attempt_id, question_id)
);

create table if not exists public.xp_events (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles (id) on delete cascade,
  source text not null check (source in ('quiz')),
  source_id uuid,
  xp integer not null check (xp > 0),
  created_at timestamptz not null default now()
);
create unique index if not exists xp_events_source_unique on public.xp_events (student_id, source, source_id) where source_id is not null;
create index if not exists xp_events_student_idx on public.xp_events (student_id);

create table if not exists public.badges (
  code text primary key,
  name text not null,
  description text not null,
  emoji text not null,
  sort_order integer not null default 0
);

create table if not exists public.user_badges (
  student_id uuid not null references public.profiles (id) on delete cascade,
  badge_code text not null references public.badges (code) on delete cascade,
  awarded_at timestamptz not null default now(),
  primary key (student_id, badge_code)
);

insert into public.badges (code, name, description, emoji, sort_order) values
  ('first_quiz',    'Premier Pas',       'Terminer ton premier quiz',            U&'\+01F331', 1),
  ('perfect_score', 'Sans Faute',        'Obtenir 100 % a un quiz',              U&'\+01F3AF', 2),
  ('five_quizzes',  'Assidu',            'Terminer 5 quiz differents',           U&'\+01F4DA', 3),
  ('xp_500',        'Cap des 500 XP',    'Cumuler 500 XP',                       U&'\2B50',    4),
  ('level_2',       'Niveau 2',          'Atteindre 1000 XP',                    U&'\+01F3C5', 5)
on conflict (code) do update
  set name = excluded.name, description = excluded.description, emoji = excluded.emoji, sort_order = excluded.sort_order;

alter table public.quizzes enable row level security;
alter table public.quiz_promotions enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_choices enable row level security;
alter table public.quiz_answers enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_attempt_answers enable row level security;
alter table public.xp_events enable row level security;
alter table public.badges enable row level security;
alter table public.user_badges enable row level security;

drop trigger if exists quizzes_set_updated_at on public.quizzes;
create trigger quizzes_set_updated_at
  before update on public.quizzes
  for each row execute function public.set_updated_at();

drop trigger if exists quizzes_audit on public.quizzes;
create trigger quizzes_audit
  after insert or update or delete on public.quizzes
  for each row execute function public.audit_row_change();

-- 2. Fonctions de controle d'acces ------------------------------------
create or replace function public.can_manage_quiz(p_quiz uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (
        select 1 from public.quizzes q
        where q.id = p_quiz and q.author_id = (select auth.uid()) and public.is_teacher()
      );
$$;

create or replace function public.can_read_quiz(p_quiz uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.can_manage_quiz(p_quiz)
      or exists (
        select 1
        from public.quizzes q
        join public.quiz_promotions qp on qp.quiz_id = q.id
        where q.id = p_quiz
          and q.is_published
          and (public.is_student_of_promotion(qp.promotion_id)
               or public.is_teacher_of_promotion(qp.promotion_id))
      );
$$;

create or replace function public.quiz_of_question(p_question uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select q.quiz_id from public.quiz_questions q where q.id = p_question;
$$;

create or replace function public.can_read_attempt(p_attempt uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.quiz_attempts a
    where a.id = p_attempt
      and (a.student_id = (select auth.uid()) or public.can_manage_quiz(a.quiz_id))
  );
$$;

-- 3. Droits et politiques RLS (lecture seule cote client) -------------
revoke all on public.quizzes, public.quiz_promotions, public.quiz_questions, public.quiz_choices,
  public.quiz_answers, public.quiz_attempts, public.quiz_attempt_answers,
  public.xp_events, public.badges, public.user_badges from anon, authenticated;

grant select on public.quizzes, public.quiz_promotions, public.quiz_questions, public.quiz_choices,
  public.quiz_attempts, public.quiz_attempt_answers, public.xp_events, public.badges,
  public.user_badges to authenticated;
-- quiz_answers : AUCUN droit, AUCUNE politique (acces uniquement par les fonctions)

drop policy if exists quizzes_select on public.quizzes;
create policy quizzes_select on public.quizzes
  for select to authenticated
  using ((author_id = (select auth.uid()) and public.is_staff()) or public.can_read_quiz(id));

drop policy if exists quiz_promotions_select on public.quiz_promotions;
create policy quiz_promotions_select on public.quiz_promotions
  for select to authenticated
  using (public.can_read_quiz(quiz_id));

drop policy if exists quiz_questions_select on public.quiz_questions;
create policy quiz_questions_select on public.quiz_questions
  for select to authenticated
  using (public.can_read_quiz(quiz_id));

drop policy if exists quiz_choices_select on public.quiz_choices;
create policy quiz_choices_select on public.quiz_choices
  for select to authenticated
  using (public.can_read_quiz(public.quiz_of_question(question_id)));

drop policy if exists quiz_attempts_select on public.quiz_attempts;
create policy quiz_attempts_select on public.quiz_attempts
  for select to authenticated
  using (student_id = (select auth.uid()) or public.can_manage_quiz(quiz_id));

drop policy if exists quiz_attempt_answers_select on public.quiz_attempt_answers;
create policy quiz_attempt_answers_select on public.quiz_attempt_answers
  for select to authenticated
  using (public.can_read_attempt(attempt_id));

drop policy if exists xp_events_select on public.xp_events;
create policy xp_events_select on public.xp_events
  for select to authenticated
  using (student_id = (select auth.uid()) or public.is_admin());

drop policy if exists badges_select on public.badges;
create policy badges_select on public.badges
  for select to authenticated
  using (true);

drop policy if exists user_badges_select on public.user_badges;
create policy user_badges_select on public.user_badges
  for select to authenticated
  using (student_id = (select auth.uid()) or public.is_admin());

-- 4. Badges (usage interne) -------------------------------------------
create or replace function public.award_badges(p_student uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_distinct integer;
  v_perfect integer;
  v_xp integer;
  v_new text[] := '{}';
  r record;
begin
  select count(distinct a.quiz_id) into v_distinct
    from public.quiz_attempts a where a.student_id = p_student and a.finished_at is not null;
  select count(*) into v_perfect
    from public.quiz_attempts a
    where a.student_id = p_student and a.finished_at is not null and a.total > 0 and a.score = a.total;
  select coalesce(sum(x.xp), 0) into v_xp from public.xp_events x where x.student_id = p_student;

  for r in
    select t.code from (values
      ('first_quiz', v_distinct >= 1),
      ('perfect_score', v_perfect >= 1),
      ('five_quizzes', v_distinct >= 5),
      ('xp_500', v_xp >= 500),
      ('level_2', v_xp >= 1000)
    ) as t(code, ok)
    where t.ok
  loop
    insert into public.user_badges (student_id, badge_code) values (p_student, r.code)
      on conflict do nothing;
    if found then
      v_new := v_new || r.code;
    end if;
  end loop;

  return coalesce((
    select jsonb_agg(jsonb_build_object('code', b.code, 'name', b.name, 'emoji', b.emoji, 'description', b.description) order by b.sort_order)
    from public.badges b where b.code = any (v_new)
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.award_badges(uuid) from public, anon, authenticated;

-- 5. Passage d'un quiz par un etudiant --------------------------------
create or replace function public.start_quiz_attempt(p_quiz uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  v_quiz public.quizzes;
  v_attempt public.quiz_attempts;
  v_count integer;
begin
  if actor is null or not exists (
    select 1 from public.profiles p where p.id = actor and p.status = 'active' and p.role = 'student'
  ) then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;

  select * into v_quiz from public.quizzes q where q.id = p_quiz and q.is_published;
  if not found or not exists (
    select 1 from public.quiz_promotions qp
    where qp.quiz_id = p_quiz and public.is_student_of_promotion(qp.promotion_id)
  ) then
    raise exception 'Quiz introuvable' using errcode = '42501';
  end if;

  select * into v_attempt from public.quiz_attempts a
    where a.quiz_id = p_quiz and a.student_id = actor and a.finished_at is null;
  if not found then
    select count(*) into v_count from public.quiz_attempts a where a.quiz_id = p_quiz and a.student_id = actor;
    if v_count >= 10 then
      raise exception 'Nombre maximal de tentatives atteint' using errcode = '54000';
    end if;
    insert into public.quiz_attempts (quiz_id, student_id, attempt_number)
      values (p_quiz, actor, v_count + 1)
      returning * into v_attempt;
  end if;

  return jsonb_build_object(
    'attempt_id', v_attempt.id,
    'attempt_number', v_attempt.attempt_number,
    'xp_eligible', v_attempt.attempt_number = 1,
    'quiz', jsonb_build_object(
      'id', v_quiz.id, 'title', v_quiz.title, 'description', v_quiz.description,
      'seconds_per_question', v_quiz.seconds_per_question
    ),
    'questions', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', q.id, 'position', q.position, 'prompt', q.prompt,
          'choices', coalesce((
            select jsonb_agg(jsonb_build_object('id', c.id, 'position', c.position, 'label', c.label) order by c.position)
            from public.quiz_choices c where c.question_id = q.id
          ), '[]'::jsonb)
        ) order by q.position
      )
      from public.quiz_questions q where q.quiz_id = v_quiz.id
    ), '[]'::jsonb),
    'answered', coalesce((
      select jsonb_agg(jsonb_build_object(
        'question_id', aa.question_id, 'choice_id', aa.choice_id, 'is_correct', aa.is_correct,
        'correct_choice_id', ans.correct_choice_id, 'explanation', q2.explanation
      ))
      from public.quiz_attempt_answers aa
      join public.quiz_questions q2 on q2.id = aa.question_id
      join public.quiz_answers ans on ans.question_id = aa.question_id
      where aa.attempt_id = v_attempt.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.answer_quiz_question(p_attempt uuid, p_question uuid, p_choice uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  v_att public.quiz_attempts;
  v_correct uuid;
  v_expl text;
  v_ok boolean;
begin
  if actor is null then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;

  select * into v_att from public.quiz_attempts a where a.id = p_attempt and a.student_id = actor;
  if not found then
    raise exception 'Tentative introuvable' using errcode = '42501';
  end if;
  if v_att.finished_at is not null then
    raise exception 'Tentative deja terminee' using errcode = '55000';
  end if;

  select ans.correct_choice_id, q.explanation into v_correct, v_expl
    from public.quiz_questions q
    join public.quiz_answers ans on ans.question_id = q.id
    where q.id = p_question and q.quiz_id = v_att.quiz_id;
  if not found then
    raise exception 'Question inconnue' using errcode = '22023';
  end if;

  if exists (select 1 from public.quiz_attempt_answers aa where aa.attempt_id = p_attempt and aa.question_id = p_question) then
    raise exception 'Question deja repondue' using errcode = '55000';
  end if;

  if p_choice is not null and not exists (
    select 1 from public.quiz_choices c where c.id = p_choice and c.question_id = p_question
  ) then
    raise exception 'Choix invalide' using errcode = '22023';
  end if;

  v_ok := (p_choice is not null and p_choice = v_correct);
  insert into public.quiz_attempt_answers (attempt_id, question_id, choice_id, is_correct)
    values (p_attempt, p_question, p_choice, v_ok);

  return jsonb_build_object('is_correct', v_ok, 'correct_choice_id', v_correct, 'explanation', v_expl);
end;
$$;

create or replace function public.finish_quiz_attempt(p_attempt uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  v_att public.quiz_attempts;
  v_total integer;
  v_correct integer;
  v_percent integer;
  v_xp integer := 0;
  v_xp_total integer;
  v_new jsonb;
begin
  if actor is null then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;

  select * into v_att from public.quiz_attempts a where a.id = p_attempt and a.student_id = actor;
  if not found then
    raise exception 'Tentative introuvable' using errcode = '42501';
  end if;
  if v_att.finished_at is not null then
    raise exception 'Tentative deja terminee' using errcode = '55000';
  end if;

  select count(*) into v_total from public.quiz_questions q where q.quiz_id = v_att.quiz_id;
  select count(*) into v_correct from public.quiz_attempt_answers aa where aa.attempt_id = p_attempt and aa.is_correct;
  v_percent := case when v_total > 0 then round(100.0 * v_correct / v_total) else 0 end;

  if v_att.attempt_number = 1 and v_total > 0 then
    v_xp := 10 * v_correct + case when v_correct = v_total then 50 else 0 end;
  end if;

  update public.quiz_attempts
    set finished_at = now(), score = v_correct, total = v_total, percent = v_percent, xp_awarded = v_xp
    where id = p_attempt;

  if v_xp > 0 then
    insert into public.xp_events (student_id, source, source_id, xp) values (actor, 'quiz', p_attempt, v_xp);
  end if;

  v_new := public.award_badges(actor);
  select coalesce(sum(x.xp), 0) into v_xp_total from public.xp_events x where x.student_id = actor;

  return jsonb_build_object(
    'score', v_correct, 'total', v_total, 'percent', v_percent,
    'attempt_number', v_att.attempt_number, 'xp_awarded', v_xp,
    'xp_total', v_xp_total, 'level', v_xp_total / 1000 + 1,
    'new_badges', v_new
  );
end;
$$;

create or replace function public.get_my_progress()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  v_xp integer;
  v_promo uuid;
  v_promo_name text;
  v_rank integer;
  v_size integer;
begin
  if actor is null then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;

  select coalesce(sum(x.xp), 0) into v_xp from public.xp_events x where x.student_id = actor;

  select e.promotion_id, p.name into v_promo, v_promo_name
    from public.enrollments e join public.promotions p on p.id = e.promotion_id
    where e.student_id = actor and e.is_current
    limit 1;

  if v_promo is not null then
    select count(*) into v_size
      from public.enrollments e
      join public.profiles pr on pr.id = e.student_id and pr.status = 'active'
      where e.promotion_id = v_promo and e.is_current;
    select 1 + count(*) into v_rank
      from public.enrollments e
      join public.profiles pr on pr.id = e.student_id and pr.status = 'active'
      where e.promotion_id = v_promo and e.is_current
        and coalesce((select sum(x.xp) from public.xp_events x where x.student_id = e.student_id), 0) > v_xp;
  end if;

  return jsonb_build_object(
    'xp', v_xp,
    'level', v_xp / 1000 + 1,
    'xp_in_level', v_xp % 1000,
    'level_size', 1000,
    'promotion', v_promo_name,
    'rank', v_rank,
    'promotion_size', v_size,
    'quizzes_done', (select count(distinct a.quiz_id) from public.quiz_attempts a where a.student_id = actor and a.finished_at is not null),
    'badges', coalesce((
      select jsonb_agg(jsonb_build_object(
        'code', b.code, 'name', b.name, 'description', b.description, 'emoji', b.emoji,
        'earned', ub.student_id is not null, 'awarded_at', ub.awarded_at
      ) order by b.sort_order)
      from public.badges b
      left join public.user_badges ub on ub.badge_code = b.code and ub.student_id = actor
    ), '[]'::jsonb)
  );
end;
$$;

-- 6. Creation / edition / suppression (formateurs et admin) -----------
create or replace function public.save_quiz(
  p_quiz_id uuid,
  p_title text,
  p_description text,
  p_seconds integer,
  p_published boolean,
  p_promotion_ids uuid[],
  p_questions jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  v_quiz uuid := p_quiz_id;
  v_title text := trim(coalesce(p_title, ''));
  v_desc text := nullif(trim(coalesce(p_description, '')), '');
  v_wanted uuid[];
  v_assignable uuid[];
  v_existing uuid[] := '{}';
  v_q jsonb;
  v_c jsonb;
  v_qid uuid;
  v_cid uuid;
  v_correct uuid;
  v_pos integer;
  v_cpos integer;
  v_idx integer;
  v_label text;
  v_prompt text;
  v_n_questions integer;
  v_n_links integer;
begin
  if actor is null or not (public.is_admin() or public.is_teacher()) then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;
  if v_quiz is not null and not public.can_manage_quiz(v_quiz) then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;

  if char_length(v_title) not between 1 and 200 then
    raise exception 'Titre invalide (1 a 200 caracteres)' using errcode = '23514';
  end if;
  if v_desc is not null and char_length(v_desc) > 1000 then
    raise exception 'Description trop longue' using errcode = '23514';
  end if;
  if p_seconds is null or p_seconds not between 5 and 600 then
    raise exception 'Duree par question invalide (5 a 600 secondes)' using errcode = '23514';
  end if;

  select coalesce(array_agg(distinct x), '{}') into v_wanted from unnest(coalesce(p_promotion_ids, '{}')) as x;
  if public.is_admin() then
    select coalesce(array_agg(p.id), '{}') into v_assignable from public.promotions p;
  else
    select coalesce(array_agg(ta.promotion_id), '{}') into v_assignable
      from public.teacher_assignments ta where ta.teacher_id = actor;
  end if;
  if exists (select 1 from unnest(v_wanted) as x where x <> all (v_assignable)) then
    raise exception 'Promotion non autorisee' using errcode = '42501';
  end if;

  if p_questions is not null then
    if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) not between 1 and 50 then
      raise exception 'Un quiz doit contenir de 1 a 50 questions' using errcode = '23514';
    end if;
    if v_quiz is not null and exists (select 1 from public.quiz_attempts a where a.quiz_id = v_quiz) then
      raise exception 'Questions non modifiables : le quiz a deja ete passe' using errcode = '55006';
    end if;
  end if;

  if v_quiz is null then
    insert into public.quizzes (title, description, seconds_per_question, is_published, author_id)
      values (v_title, v_desc, p_seconds, false, actor)
      returning id into v_quiz;
  else
    update public.quizzes
      set title = v_title, description = v_desc, seconds_per_question = p_seconds
      where id = v_quiz;
    select coalesce(array_agg(qp.promotion_id), '{}') into v_existing
      from public.quiz_promotions qp where qp.quiz_id = v_quiz;
  end if;

  -- promotions : on ne touche qu'a celles que l'appelant peut gerer
  delete from public.quiz_promotions qp
    where qp.quiz_id = v_quiz
      and qp.promotion_id = any (v_assignable)
      and qp.promotion_id <> all (v_wanted);
  insert into public.quiz_promotions (quiz_id, promotion_id)
    select v_quiz, x from unnest(v_wanted) as x
    on conflict do nothing;

  if p_questions is not null then
    delete from public.quiz_questions where quiz_id = v_quiz;
    v_pos := 0;
    for v_q in select value from jsonb_array_elements(p_questions) loop
      v_pos := v_pos + 1;
      v_prompt := trim(coalesce(v_q ->> 'prompt', ''));
      if char_length(v_prompt) not between 1 and 1000 then
        raise exception 'Question % : intitule invalide (1 a 1000 caracteres)', v_pos using errcode = '23514';
      end if;
      if jsonb_typeof(v_q -> 'choices') <> 'array' or jsonb_array_length(v_q -> 'choices') not between 2 and 6 then
        raise exception 'Question % : il faut de 2 a 6 reponses', v_pos using errcode = '23514';
      end if;
      if coalesce(v_q ->> 'correct', '') !~ '^[0-9]+$' then
        raise exception 'Question % : bonne reponse invalide', v_pos using errcode = '23514';
      end if;
      v_idx := (v_q ->> 'correct')::integer;
      if v_idx >= jsonb_array_length(v_q -> 'choices') then
        raise exception 'Question % : bonne reponse hors liste', v_pos using errcode = '23514';
      end if;

      insert into public.quiz_questions (quiz_id, position, prompt, explanation)
        values (v_quiz, v_pos, v_prompt, nullif(trim(coalesce(v_q ->> 'explanation', '')), ''))
        returning id into v_qid;

      v_cpos := 0;
      v_correct := null;
      for v_c in select value from jsonb_array_elements(v_q -> 'choices') loop
        v_cpos := v_cpos + 1;
        v_label := trim(coalesce(v_c ->> 'label', ''));
        if char_length(v_label) not between 1 and 500 then
          raise exception 'Question % : libelle de reponse invalide (1 a 500 caracteres)', v_pos using errcode = '23514';
        end if;
        insert into public.quiz_choices (question_id, position, label)
          values (v_qid, v_cpos, v_label)
          returning id into v_cid;
        if v_cpos - 1 = v_idx then
          v_correct := v_cid;
        end if;
      end loop;
      insert into public.quiz_answers (question_id, correct_choice_id) values (v_qid, v_correct);
    end loop;
  end if;

  select count(*) into v_n_questions from public.quiz_questions q where q.quiz_id = v_quiz;
  select count(*) into v_n_links from public.quiz_promotions qp where qp.quiz_id = v_quiz;
  if coalesce(p_published, false) then
    if v_n_questions = 0 or v_n_links = 0 then
      raise exception 'Pour publier : au moins une question et une promotion' using errcode = '23514';
    end if;
  end if;
  update public.quizzes set is_published = coalesce(p_published, false) where id = v_quiz;

  return v_quiz;
end;
$$;

create or replace function public.get_quiz_for_edit(p_quiz uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_quiz public.quizzes;
begin
  if (select auth.uid()) is null or not public.can_manage_quiz(p_quiz) then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;
  select * into v_quiz from public.quizzes where id = p_quiz;
  if not found then
    raise exception 'Quiz introuvable' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'id', v_quiz.id,
    'title', v_quiz.title,
    'description', v_quiz.description,
    'seconds_per_question', v_quiz.seconds_per_question,
    'is_published', v_quiz.is_published,
    'has_attempts', exists (select 1 from public.quiz_attempts a where a.quiz_id = v_quiz.id),
    'promotion_ids', coalesce((select jsonb_agg(qp.promotion_id) from public.quiz_promotions qp where qp.quiz_id = v_quiz.id), '[]'::jsonb),
    'questions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'prompt', q.prompt,
        'explanation', q.explanation,
        'correct', (select c2.position - 1 from public.quiz_choices c2 where c2.id = ans.correct_choice_id),
        'choices', (select jsonb_agg(jsonb_build_object('label', c.label) order by c.position) from public.quiz_choices c where c.question_id = q.id)
      ) order by q.position)
      from public.quiz_questions q
      join public.quiz_answers ans on ans.question_id = q.id
      where q.quiz_id = v_quiz.id
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.delete_quiz(p_quiz uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not public.can_manage_quiz(p_quiz) then
    raise exception 'Acces refuse' using errcode = '42501';
  end if;
  delete from public.quizzes where id = p_quiz;
end;
$$;

-- 7. Droits d'execution -----------------------------------------------
revoke all on function public.can_manage_quiz(uuid) from public, anon;
revoke all on function public.can_read_quiz(uuid) from public, anon;
revoke all on function public.quiz_of_question(uuid) from public, anon;
revoke all on function public.can_read_attempt(uuid) from public, anon;
revoke all on function public.start_quiz_attempt(uuid) from public, anon;
revoke all on function public.answer_quiz_question(uuid, uuid, uuid) from public, anon;
revoke all on function public.finish_quiz_attempt(uuid) from public, anon;
revoke all on function public.get_my_progress() from public, anon;
revoke all on function public.save_quiz(uuid, text, text, integer, boolean, uuid[], jsonb) from public, anon;
revoke all on function public.get_quiz_for_edit(uuid) from public, anon;
revoke all on function public.delete_quiz(uuid) from public, anon;

grant execute on function public.can_manage_quiz(uuid) to authenticated;
grant execute on function public.can_read_quiz(uuid) to authenticated;
grant execute on function public.quiz_of_question(uuid) to authenticated;
grant execute on function public.can_read_attempt(uuid) to authenticated;
grant execute on function public.start_quiz_attempt(uuid) to authenticated;
grant execute on function public.answer_quiz_question(uuid, uuid, uuid) to authenticated;
grant execute on function public.finish_quiz_attempt(uuid) to authenticated;
grant execute on function public.get_my_progress() to authenticated;
grant execute on function public.save_quiz(uuid, text, text, integer, boolean, uuid[], jsonb) to authenticated;
grant execute on function public.get_quiz_for_edit(uuid) to authenticated;
grant execute on function public.delete_quiz(uuid) to authenticated;

-- 8. Verification : 10 nouvelles tables, toutes en RLS
select c.relname as table_name, c.relrowsecurity as rls,
       (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r'
  and c.relname in ('quizzes','quiz_promotions','quiz_questions','quiz_choices','quiz_answers',
                    'quiz_attempts','quiz_attempt_answers','xp_events','badges','user_badges')
order by c.relname;