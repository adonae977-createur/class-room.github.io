-- =====================================================================
-- Migration 003 : un formateur (ou admin) doit pouvoir relire le cours
-- qu'il vient de creer (INSERT ... RETURNING, utilise par l'application).
-- Avant : can_read_course() ne voyait pas la ligne inseree par la meme requete.
-- =====================================================================

drop policy if exists courses_select on public.courses;
create policy courses_select on public.courses
  for select to authenticated
  using (
    (author_id = (select auth.uid()) and public.is_staff())
    or public.can_read_course(id)
  );

select policyname, cmd from pg_policies
where schemaname = 'public' and tablename = 'courses'
order by policyname;