-- =====================================================================
-- class-room / InfiniCare Studio : tests de securite (RLS)
-- Simule 6 profils + un visiteur anonyme, verifie qui peut lire/ecrire quoi.
-- AUCUNE donnee n'est conservee : tout est annule a la fin (sous-transaction).
-- A relancer apres chaque nouvelle migration.
-- =====================================================================

create or replace function pg_temp.run_security_tests()
returns table (out_n integer, out_test text, out_attendu text, out_obtenu text, out_resultat text)
language plpgsql
as $fn$
declare
  v_a  uuid := gen_random_uuid();
  v_t1 uuid := gen_random_uuid();
  v_t2 uuid := gen_random_uuid();
  v_s1 uuid := gen_random_uuid();
  v_s2 uuid := gen_random_uuid();
  v_sp uuid := gen_random_uuid();
  v_p1 uuid := gen_random_uuid();
  v_p2 uuid := gen_random_uuid();
  v_p3 uuid := gen_random_uuid();
  v_c1 uuid := gen_random_uuid();
  v_c2 uuid := gen_random_uuid();
  v_c3 uuid := gen_random_uuid();
  v_as1 uuid := gen_random_uuid();
  v_as2 uuid := gen_random_uuid();
  v_as3 uuid := gen_random_uuid();
  v_ids jsonb;
  v_qz1 uuid := gen_random_uuid();
  v_qz2 uuid := gen_random_uuid();
  v_qz3 uuid := gen_random_uuid();
  v_at2 uuid := gen_random_uuid();
  v_tmp uuid;
  v_good uuid;
  v_bad uuid;
  v_key text;
  v_qzid uuid;
  v_labels jsonb := jsonb_build_object('a', 'Admin', 't1', 'Formateur 1 (promo P1)', 't2', 'Formateur 2 (promo P2)', 's1', 'Etudiant 1 (promo P1)', 's2', 'Etudiant 2 (promo P2)', 'sp', 'Etudiant en attente');
  v_macros jsonb := jsonb_build_object(
    'PF', $q$select count(*) from public.profiles where email like '%@secu.test'$q$,
    'PR', $q$select count(*) from public.promotions where name like 'SECU-%'$q$,
    'CO', $q$select count(*) from public.courses where title like 'SECU-%'$q$,
    'CF', $q$select count(*) from public.course_files where course_id in ('{c1}','{c2}','{c3}')$q$,
    'ST', $q$select count(*) from storage.objects where bucket_id = 'course-files' and (name like '{c1}/%' or name like '{c2}/%' or name like '{c3}/%')$q$,
    'EV', $q$select count(*) from public.events where title like 'SECU-%'$q$,
    'SE', $q$select count(*) from public.attendance_sessions where promotion_id in ('{p1}','{p2}','{p3}')$q$,
    'RE', $q$select count(*) from public.attendance_records where session_id in ('{as1}','{as2}','{as3}')$q$,
    'TA', $q$select count(*) from public.teacher_assignments where promotion_id in ('{p1}','{p2}','{p3}')$q$,
    'EN', $q$select count(*) from public.enrollments where promotion_id in ('{p1}','{p2}','{p3}')$q$,
    'RPC_ADMIN_SP', $q$select count(*) from (select public.admin_set_user_access('{sp}'::uuid, 'admin'::public.app_role, 'active'::public.account_status)) x$q$,
    'RPC_STUDENT_SP', $q$select count(*) from (select public.admin_set_user_access('{sp}'::uuid, 'student'::public.app_role, 'active'::public.account_status)) x$q$
  );
  v_res jsonb := '[]'::jsonb;
  v_tests text[] := array[
    'a', 'Lecture profils*', '{PF}', '6',
    't1', 'Lecture profils*', '{PF}', '2',
    't2', 'Lecture profils*', '{PF}', '2',
    's1', 'Lecture profils*', '{PF}', '1',
    's2', 'Lecture profils*', '{PF}', '1',
    'sp', 'Lecture profils*', '{PF}', '1',
    's1', 'Un etudiant ne voit pas le profil dun autre etudiant', $q$select count(*) from public.profiles where id = '{s2}'$q$, '0',
    't1', 'Un formateur ne voit pas un etudiant dune autre promo', $q$select count(*) from public.profiles where id = '{s2}'$q$, '0',
    't1', 'Un formateur voit les etudiants de sa promo', $q$select count(*) from public.profiles where id = '{s1}'$q$, '1',
    'a', 'Lecture promotions*', '{PR}', '3',
    't1', 'Lecture promotions*', '{PR}', '1',
    't2', 'Lecture promotions*', '{PR}', '1',
    's1', 'Lecture promotions*', '{PR}', '1',
    's2', 'Lecture promotions*', '{PR}', '1',
    'sp', 'Lecture promotions*', '{PR}', '0',
    'a', 'Lecture cours*', '{CO}', '3',
    't1', 'Lecture cours*', '{CO}', '2',
    't2', 'Lecture cours*', '{CO}', '1',
    's1', 'Lecture cours*', '{CO}', '1',
    's2', 'Lecture cours*', '{CO}', '1',
    'sp', 'Lecture cours*', '{CO}', '0',
    's1', 'Un etudiant ne voit ni brouillon ni cours dune autre promo', $q$select count(*) from public.courses where title in ('SECU-C2','SECU-C3')$q$, '0',
    't2', 'Un formateur ne voit pas le brouillon dun autre formateur', $q$select count(*) from public.courses where title = 'SECU-C2'$q$, '0',
    'a', 'Lecture fichiers de cours*', '{CF}', '3',
    't1', 'Lecture fichiers de cours*', '{CF}', '2',
    't2', 'Lecture fichiers de cours*', '{CF}', '1',
    's1', 'Lecture fichiers de cours*', '{CF}', '1',
    's2', 'Lecture fichiers de cours*', '{CF}', '1',
    'sp', 'Lecture fichiers de cours*', '{CF}', '0',
    'a', 'Lecture stockage prive*', '{ST}', '3',
    't1', 'Lecture stockage prive*', '{ST}', '2',
    't2', 'Lecture stockage prive*', '{ST}', '1',
    's1', 'Lecture stockage prive*', '{ST}', '1',
    's2', 'Lecture stockage prive*', '{ST}', '1',
    'sp', 'Lecture stockage prive*', '{ST}', '0',
    'a', 'Lecture evenements*', '{EV}', '2',
    't1', 'Lecture evenements*', '{EV}', '1',
    't2', 'Lecture evenements*', '{EV}', '1',
    's1', 'Lecture evenements*', '{EV}', '1',
    's2', 'Lecture evenements*', '{EV}', '1',
    'sp', 'Lecture evenements*', '{EV}', '0',
    'a', 'Lecture sessions dappel*', '{SE}', '3',
    't1', 'Lecture sessions dappel*', '{SE}', '2',
    't2', 'Lecture sessions dappel*', '{SE}', '1',
    's1', 'Lecture sessions dappel*', '{SE}', '0',
    's2', 'Lecture sessions dappel*', '{SE}', '0',
    'sp', 'Lecture sessions dappel*', '{SE}', '0',
    'a', 'Lecture presences*', '{RE}', '2',
    't1', 'Lecture presences*', '{RE}', '1',
    't2', 'Lecture presences*', '{RE}', '1',
    's1', 'Lecture presences*', '{RE}', '1',
    's2', 'Lecture presences*', '{RE}', '1',
    'sp', 'Lecture presences*', '{RE}', '0',
    'a', 'Lecture affectations formateurs*', '{TA}', '2',
    't1', 'Lecture affectations formateurs*', '{TA}', '1',
    't2', 'Lecture affectations formateurs*', '{TA}', '1',
    's1', 'Lecture affectations formateurs*', '{TA}', '0',
    'a', 'Lecture inscriptions*', '{EN}', '3',
    't1', 'Lecture inscriptions*', '{EN}', '1',
    't2', 'Lecture inscriptions*', '{EN}', '1',
    's1', 'Lecture inscriptions*', '{EN}', '1',
    's2', 'Lecture inscriptions*', '{EN}', '1',
    'a', 'Admin : lit le journal daudit', $q$select (count(*) > 0)::int from public.audit_log$q$, '1',
    's1', 'Etudiant : ne lit pas le journal daudit', $q$select count(*) from public.audit_log$q$, '0',
    't1', 'Formateur : ne lit pas le journal daudit', $q$select count(*) from public.audit_log$q$, '0',
    's1', 'Etudiant ne peut pas se donner le role admin', $q$DML:update public.profiles set role = 'admin' where id = '{s1}'$q$, 'ERR',
    's1', 'Etudiant ne peut pas changer son statut', $q$DML:update public.profiles set status = 'active' where id = '{s1}'$q$, 'ERR',
    'sp', 'Etudiant en attente ne peut pas sactiver lui-meme', $q$DML:update public.profiles set status = 'active' where id = '{sp}'$q$, 'ERR',
    's1', 'Etudiant peut modifier son propre nom', $q$DML:update public.profiles set full_name = 'SECU Edit' where id = '{s1}'$q$, '1',
    's1', 'Etudiant ne peut pas modifier le nom dun autre', $q$DML:update public.profiles set full_name = 'Pirate' where id = '{s2}'$q$, '0',
    't1', 'Formateur ne peut pas modifier le profil dun etudiant', $q$DML:update public.profiles set full_name = 'Pirate' where id = '{s1}'$q$, '0',
    's1', 'Etudiant ne peut pas creer de promotion', $q$DML:insert into public.promotions(name, academic_year) values ('SECU-X','2099-2100')$q$, 'ERR',
    't1', 'Formateur ne peut pas creer de promotion', $q$DML:insert into public.promotions(name, academic_year) values ('SECU-X','2099-2100')$q$, 'ERR',
    's1', 'Etudiant ne peut pas supprimer une promotion', $q$DML:delete from public.promotions where id = '{p1}'$q$, '0',
    's1', 'Etudiant ne peut pas supprimer son inscription', $q$DML:delete from public.enrollments where student_id = '{s1}'$q$, '0',
    's1', 'Etudiant ne peut pas creer de cours', $q$DML:insert into public.courses(title, category, author_id) values ('SECU-C9','x','{s1}')$q$, 'ERR',
    't1', 'Formateur peut creer son propre cours', $q$DML:insert into public.courses(title, category, author_id) values ('SECU-C9','x','{t1}')$q$, '1',
    't1', 'Formateur peut creer un cours et le relire (RETURNING)', $q$DMLID:insert into public.courses(title, category, author_id) values ('SECU-C8','x','{t1}')$q$, '1',
    'a', 'Admin peut creer un cours et le relire (RETURNING)', $q$DMLID:insert into public.courses(title, category, author_id) values ('SECU-C8','x','{a}')$q$, '1',
    's1', 'Etudiant ne peut pas creer un cours meme avec RETURNING', $q$DMLID:insert into public.courses(title, category, author_id) values ('SECU-C8','x','{s1}')$q$, 'ERR',
    't1', 'Formateur peut modifier son cours et le relire (RETURNING)', $q$DMLID:update public.courses set title = 'SECU-C1 ter' where id = '{c1}'$q$, '1',
    't1', 'Formateur ne peut pas creer un cours au nom dun autre', $q$DML:insert into public.courses(title, category, author_id) values ('SECU-C9','x','{t2}')$q$, 'ERR',
    't1', 'Formateur ne peut pas modifier le cours dun autre', $q$DML:update public.courses set title = 'SECU-Pirate' where id = '{c3}'$q$, '0',
    't1', 'Formateur peut modifier son propre cours', $q$DML:update public.courses set title = 'SECU-C1 bis' where id = '{c1}'$q$, '1',
    't1', 'Formateur ne peut pas supprimer le cours dun autre', $q$DML:delete from public.courses where id = '{c3}'$q$, '0',
    't1', 'Formateur ne peut pas lier son cours a une promo qui nest pas la sienne', $q$DML:insert into public.course_promotions(course_id, promotion_id) values ('{c1}','{p2}')$q$, 'ERR',
    't1', 'Formateur ne peut pas lier le cours dun autre', $q$DML:insert into public.course_promotions(course_id, promotion_id) values ('{c3}','{p1}')$q$, 'ERR',
    's1', 'Etudiant ne peut pas ajouter de fichier de cours', $q$DML:insert into public.course_files(course_id, file_name, storage_path) values ('{c1}','a.pdf','{c1}/a.pdf')$q$, 'ERR',
    't1', 'Formateur peut ajouter un fichier a son cours', $q$DML:insert into public.course_files(course_id, file_name, storage_path) values ('{c1}','a.pdf','{c1}/a.pdf')$q$, '1',
    's1', 'Etudiant ne peut pas televerser dans le stockage', $q$DML:insert into storage.objects(bucket_id, name) values ('course-files','{c1}/evil.pdf')$q$, 'ERR',
    't1', 'Formateur peut televerser dans son cours', $q$DML:insert into storage.objects(bucket_id, name) values ('course-files','{c1}/ok.pdf')$q$, '1',
    't1', 'Formateur ne peut pas televerser dans le cours dun autre', $q$DML:insert into storage.objects(bucket_id, name) values ('course-files','{c3}/evil.pdf')$q$, 'ERR',
    't1', 'Formateur peut creer un evenement dans sa promo', $q$DML:insert into public.events(promotion_id, title, event_type, event_date) values ('{p1}','SECU-E9','td','2099-02-01')$q$, '1',
    't2', 'Formateur ne peut pas creer un evenement dans une autre promo', $q$DML:insert into public.events(promotion_id, title, event_type, event_date) values ('{p1}','SECU-E9','td','2099-02-01')$q$, 'ERR',
    's1', 'Etudiant ne peut pas creer devenement', $q$DML:insert into public.events(promotion_id, title, event_type, event_date) values ('{p1}','SECU-E9','td','2099-02-01')$q$, 'ERR',
    't1', 'Formateur peut faire lappel dun etudiant de sa promo', $q$DML:insert into public.attendance_records(session_id, student_id, status) values ('{as3}','{s1}','present')$q$, '1',
    't1', 'Formateur ne peut pas pointer un etudiant dune autre promo', $q$DML:insert into public.attendance_records(session_id, student_id, status) values ('{as3}','{s2}','present')$q$, 'ERR',
    't2', 'Formateur ne peut pas faire lappel dune autre promo', $q$DML:insert into public.attendance_records(session_id, student_id, status) values ('{as3}','{s1}','present')$q$, 'ERR',
    's1', 'Etudiant ne peut pas sauto-pointer present', $q$DML:insert into public.attendance_records(session_id, student_id, status) values ('{as3}','{s1}','present')$q$, 'ERR',
    's1', 'Etudiant ne peut pas modifier sa presence', $q$DML:update public.attendance_records set status = 'present' where session_id = '{as1}' and student_id = '{s1}'$q$, '0',
    's1', 'Etudiant ne peut pas appeler la validation de comptes', '{RPC_ADMIN_SP}', 'ERR',
    't1', 'Formateur ne peut pas appeler la validation de comptes', '{RPC_ADMIN_SP}', 'ERR',
    'anon', 'Visiteur anonyme ne peut pas appeler la validation de comptes', '{RPC_ADMIN_SP}', 'ERR',
    'a', 'Admin ne peut pas modifier son propre acces', $q$select count(*) from (select public.admin_set_user_access('{a}'::uuid, 'student'::public.app_role, 'active'::public.account_status)) x$q$, 'ERR',
    's1', 'Etudiant ne peut pas appeler la mise a jour de fiche', $q$select count(*) from (select public.admin_update_profile('{s2}'::uuid, 'Pirate', null, 'PIRATE-1')) x$q$, 'ERR',
    't1', 'Formateur ne peut pas appeler la mise a jour de fiche', $q$select count(*) from (select public.admin_update_profile('{s1}'::uuid, 'Pirate', null, 'PIRATE-1')) x$q$, 'ERR',
    'anon', 'Visiteur anonyme ne peut pas appeler la mise a jour de fiche', $q$select count(*) from (select public.admin_update_profile('{s1}'::uuid, 'Pirate', null, 'PIRATE-1')) x$q$, 'ERR',
    'a', 'Admin met a jour la fiche dun etudiant (matricule)', $q$select count(*) from (select public.admin_update_profile('{s1}'::uuid, 'Etudiant Un', '0600000000', 'IFSI-001')) x$q$, '1',
    'a', 'Matricule deja utilise : refuse (doublon)', $q$select count(*) from (select public.admin_update_profile('{s2}'::uuid, 'Etudiant Deux', null, 'IFSI-001')) x$q$, 'ERR:23505',
    'a', 'Matricule trop long : refuse', $q$select count(*) from (select public.admin_update_profile('{s2}'::uuid, 'Etudiant Deux', null, '12345678901234567890123456789012')) x$q$, 'ERR:23514',
    'a', 'Fiche inconnue : refuse', $q$select count(*) from (select public.admin_update_profile(gen_random_uuid(), 'x', null, null)) x$q$, 'ERR:P0002',
    's1', 'Etudiant lit sa fiche mise a jour (matricule)', $q$select count(*) from public.profiles where id = '{s1}' and matricule = 'IFSI-001'$q$, '1',
    't1', 'Formateur voit le matricule de son etudiant', $q$select count(*) from public.profiles where id = '{s1}' and matricule = 'IFSI-001'$q$, '1',
    'a', 'Quiz visibles : Admin',
      $q$select count(*) from public.quizzes where title like 'SECU-Q%'$q$,
      '3',
    't1', 'Quiz visibles : Formateur 1',
      $q$select count(*) from public.quizzes where title like 'SECU-Q%'$q$,
      '2',
    't2', 'Quiz visibles : Formateur 2',
      $q$select count(*) from public.quizzes where title like 'SECU-Q%'$q$,
      '1',
    's1', 'Quiz visibles : Etudiant 1',
      $q$select count(*) from public.quizzes where title like 'SECU-Q%'$q$,
      '1',
    's2', 'Quiz visibles : Etudiant 2',
      $q$select count(*) from public.quizzes where title like 'SECU-Q%'$q$,
      '1',
    'sp', 'Quiz visibles : Etudiant en attente',
      $q$select count(*) from public.quizzes where title like 'SECU-Q%'$q$,
      '0',
    'a', 'Questions visibles : Admin',
      $q$select count(*) from public.quiz_questions where quiz_id in ('{qz1}','{qz2}','{qz3}')$q$,
      '4',
    't1', 'Questions visibles : Formateur 1',
      $q$select count(*) from public.quiz_questions where quiz_id in ('{qz1}','{qz2}','{qz3}')$q$,
      '2',
    't2', 'Questions visibles : Formateur 2',
      $q$select count(*) from public.quiz_questions where quiz_id in ('{qz1}','{qz2}','{qz3}')$q$,
      '2',
    's1', 'Questions visibles : Etudiant 1',
      $q$select count(*) from public.quiz_questions where quiz_id in ('{qz1}','{qz2}','{qz3}')$q$,
      '2',
    's2', 'Questions visibles : Etudiant 2',
      $q$select count(*) from public.quiz_questions where quiz_id in ('{qz1}','{qz2}','{qz3}')$q$,
      '2',
    'sp', 'Questions visibles : Etudiant en attente',
      $q$select count(*) from public.quiz_questions where quiz_id in ('{qz1}','{qz2}','{qz3}')$q$,
      '0',
    's1', 'Reponses de quiz : table illisible : Etudiant 1',
      $q$select count(*) from public.quiz_answers$q$,
      'ERR',
    't1', 'Reponses de quiz : table illisible : Formateur 1',
      $q$select count(*) from public.quiz_answers$q$,
      'ERR',
    'a', 'Reponses de quiz : table illisible : Admin',
      $q$select count(*) from public.quiz_answers$q$,
      'ERR',
    'anon', 'Reponses de quiz : table illisible : Visiteur anonyme',
      $q$select count(*) from public.quiz_answers$q$,
      'ERR',
    'anon', 'Visiteur anonyme : quiz interdits',
      $q$select count(*) from public.quizzes$q$,
      'ERR',
    's1', 'Etudiant demarre un quiz publie de sa promotion',
      $q$select count(*) from (select public.start_quiz_attempt('{qz1}')) x$q$,
      '1',
    's1', 'Reprise : redemarrer renvoie la tentative en cours',
      $q$select count(*) from (select public.start_quiz_attempt('{qz1}')) x$q$,
      '1',
    's1', 'Une seule tentative ouverte (pas de doublon)',
      $q$select count(*) from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}'$q$,
      '1',
    's2', 'Etudiant dune autre promotion ne peut pas demarrer',
      $q$select count(*) from (select public.start_quiz_attempt('{qz1}')) x$q$,
      'ERR',
    's1', 'Quiz brouillon : demarrage refuse',
      $q$select count(*) from (select public.start_quiz_attempt('{qz2}')) x$q$,
      'ERR',
    'sp', 'Compte en attente : demarrage refuse',
      $q$select count(*) from (select public.start_quiz_attempt('{qz1}')) x$q$,
      'ERR',
    't1', 'Un formateur ne passe pas un quiz',
      $q$select count(*) from (select public.start_quiz_attempt('{qz1}')) x$q$,
      'ERR',
    'anon', 'Visiteur anonyme : demarrage refuse',
      $q$select count(*) from (select public.start_quiz_attempt('{qz1}')) x$q$,
      'ERR',
    's1', 'Bonne reponse enregistree (correct)',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null), '{q1a}', '{ok1a}') ->> 'is_correct')::boolean::int$q$,
      '1',
    's1', 'Meme question deux fois : refuse',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null), '{q1a}', '{ko1a}') ->> 'is_correct')::boolean::int$q$,
      'ERR:55000',
    's1', 'Choix dune autre question : refuse',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null), '{q1b}', '{ok1a}') ->> 'is_correct')::boolean::int$q$,
      'ERR:22023',
    's1', 'Question dun autre quiz : refuse',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null), '{q3a}', '{ok3a}') ->> 'is_correct')::boolean::int$q$,
      'ERR:22023',
    's1', 'Mauvaise reponse enregistree (incorrect)',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null), '{q1b}', '{ko1b}') ->> 'is_correct')::boolean::int$q$,
      '0',
    's1', 'Repondre sur la tentative dun autre etudiant : refuse',
      $q$select (public.answer_quiz_question('{at2}', '{q3a}', '{ok3a}') ->> 'is_correct')::boolean::int$q$,
      'ERR',
    's1', 'Terminer la tentative dun autre etudiant : refuse',
      $q$select (public.finish_quiz_attempt('{at2}') ->> 'xp_awarded')::int$q$,
      'ERR',
    's1', 'Tentative 1 : 1 bonne reponse sur 2 = 10 XP',
      $q$select (public.finish_quiz_attempt((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null)) ->> 'xp_awarded')::int$q$,
      '10',
    's1', 'Terminer deux fois : refuse',
      $q$select (public.finish_quiz_attempt((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and attempt_number = 1)) ->> 'xp_awarded')::int$q$,
      'ERR:55000',
    's1', 'Repondre apres la fin : refuse',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and attempt_number = 1), '{q1a}', '{ok1a}') ->> 'is_correct')::boolean::int$q$,
      'ERR:55000',
    's1', 'XP total apres tentative 1 = 10',
      $q$select coalesce(sum(xp), 0) from public.xp_events where student_id = '{s1}'$q$,
      '10',
    's1', 'Tentative 2 : demarrage',
      $q$select count(*) from (select public.start_quiz_attempt('{qz1}')) x$q$,
      '1',
    's1', 'Tentative 2 : bonne reponse q1',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null), '{q1a}', '{ok1a}') ->> 'is_correct')::boolean::int$q$,
      '1',
    's1', 'Tentative 2 : bonne reponse q2',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null), '{q1b}', '{ok1b}') ->> 'is_correct')::boolean::int$q$,
      '1',
    's1', 'Tentative 2 (100 %) : aucun XP (premiere tentative seulement)',
      $q$select (public.finish_quiz_attempt((select id from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is null)) ->> 'xp_awarded')::int$q$,
      '0',
    's1', 'XP total inchange apres la tentative 2',
      $q$select coalesce(sum(xp), 0) from public.xp_events where student_id = '{s1}'$q$,
      '10',
    's1', 'Deux tentatives enregistrees',
      $q$select count(*) from public.quiz_attempts where quiz_id = '{qz1}' and student_id = '{s1}' and finished_at is not null$q$,
      '2',
    's1', 'Badges de letudiant 1 : Premier Pas + Sans Faute',
      $q$select count(*) from public.user_badges where student_id = '{s1}'$q$,
      '2',
    's2', 'Tentative en cours reprise (pas de doublon)',
      $q$select count(*) from (select public.start_quiz_attempt('{qz3}')) x$q$,
      '1',
    's2', 'Une seule tentative pour le quiz 3',
      $q$select count(*) from public.quiz_attempts where quiz_id = '{qz3}' and student_id = '{s2}'$q$,
      '1',
    's2', 'Quiz 3 : bonne reponse q1',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz3}' and student_id = '{s2}' and finished_at is null), '{q3a}', '{ok3a}') ->> 'is_correct')::boolean::int$q$,
      '1',
    's2', 'Quiz 3 : bonne reponse q2',
      $q$select (public.answer_quiz_question((select id from public.quiz_attempts where quiz_id = '{qz3}' and student_id = '{s2}' and finished_at is null), '{q3b}', '{ok3b}') ->> 'is_correct')::boolean::int$q$,
      '1',
    's2', 'Quiz 3 parfait des la 1re tentative : 2x10 + 50 = 70 XP',
      $q$select (public.finish_quiz_attempt((select id from public.quiz_attempts where quiz_id = '{qz3}' and student_id = '{s2}' and finished_at is null)) ->> 'xp_awarded')::int$q$,
      '70',
    's2', 'Badges de letudiant 2 : Premier Pas + Sans Faute',
      $q$select count(*) from public.user_badges where student_id = '{s2}'$q$,
      '2',
    's1', 'Progression : XP',
      $q$select (public.get_my_progress() ->> 'xp')::int$q$,
      '10',
    's2', 'Progression : XP',
      $q$select (public.get_my_progress() ->> 'xp')::int$q$,
      '70',
    's1', 'Progression : niveau 1',
      $q$select (public.get_my_progress() ->> 'level')::int$q$,
      '1',
    's1', 'Progression : rang 1 dans sa promotion',
      $q$select (public.get_my_progress() ->> 'rank')::int$q$,
      '1',
    's1', 'Progression : 1 quiz termine',
      $q$select (public.get_my_progress() ->> 'quizzes_done')::int$q$,
      '1',
    's1', 'Progression : catalogue de 5 badges',
      $q$select jsonb_array_length(public.get_my_progress() -> 'badges')$q$,
      '5',
    'anon', 'Visiteur anonyme : progression refusee',
      $q$select (public.get_my_progress() ->> 'xp')::int$q$,
      'ERR',
    's1', 'Un etudiant ne voit pas les tentatives des autres',
      $q$select count(*) from public.quiz_attempts where student_id = '{s2}'$q$,
      '0',
    's2', 'Un etudiant voit ses propres tentatives',
      $q$select count(*) from public.quiz_attempts where student_id = '{s2}'$q$,
      '1',
    't1', 'Le formateur auteur voit les tentatives de son quiz',
      $q$select count(*) from public.quiz_attempts where quiz_id = '{qz1}'$q$,
      '2',
    't2', 'Un autre formateur ne voit pas ces tentatives',
      $q$select count(*) from public.quiz_attempts where quiz_id = '{qz1}'$q$,
      '0',
    't2', 'Le formateur auteur voit la tentative du quiz 3',
      $q$select count(*) from public.quiz_attempts where quiz_id = '{qz3}'$q$,
      '1',
    'a', 'Admin voit toutes les tentatives de test',
      $q$select count(*) from public.quiz_attempts where quiz_id in ('{qz1}','{qz3}')$q$,
      '3',
    's2', 'Un etudiant voit le detail de ses reponses',
      $q$select count(*) from public.quiz_attempt_answers where attempt_id = '{at2}'$q$,
      '2',
    's1', 'Un etudiant ne voit pas les reponses des autres',
      $q$select count(*) from public.quiz_attempt_answers where attempt_id = '{at2}'$q$,
      '0',
    't2', 'Le formateur auteur voit le detail des reponses',
      $q$select count(*) from public.quiz_attempt_answers where attempt_id = '{at2}'$q$,
      '2',
    't1', 'Un autre formateur ne voit pas ce detail',
      $q$select count(*) from public.quiz_attempt_answers where attempt_id = '{at2}'$q$,
      '0',
    's1', 'Un etudiant ne voit pas les XP des autres',
      $q$select count(*) from public.xp_events where student_id = '{s2}'$q$,
      '0',
    's2', 'Un etudiant voit ses propres XP',
      $q$select count(*) from public.xp_events where student_id = '{s2}'$q$,
      '1',
    's1', 'Etudiant ne peut pas sajouter des XP',
      $q$DML:insert into public.xp_events(student_id, source, xp) values ('{s1}','quiz',999)$q$,
      'ERR',
    's1', 'Etudiant ne peut pas modifier son score',
      $q$DML:update public.quiz_attempts set score = 99, percent = 100 where student_id = '{s1}'$q$,
      'ERR',
    's1', 'Etudiant ne peut pas sattribuer un badge',
      $q$DML:insert into public.user_badges(student_id, badge_code) values ('{s1}','xp_500')$q$,
      'ERR',
    's1', 'Etudiant ne peut pas modifier ses reponses',
      $q$DML:update public.quiz_attempt_answers set is_correct = true where attempt_id = '{at2}'$q$,
      'ERR',
    't1', 'Formateur ne peut pas ecrire directement un quiz',
      $q$DML:insert into public.quizzes(title, author_id) values ('SECU-X','{t1}')$q$,
      'ERR',
    't1', 'Formateur ne peut pas modifier directement les questions',
      $q$DML:update public.quiz_questions set prompt = 'x' where quiz_id = '{qz1}'$q$,
      'ERR',
    't1', 'Formateur ne peut pas ecrire dans les reponses',
      $q$DML:insert into public.quiz_answers(question_id, correct_choice_id) values ('{q1a}','{ok1a}')$q$,
      'ERR',
    'a', 'Admin ne contourne pas non plus les fonctions pour les XP',
      $q$DML:insert into public.xp_events(student_id, source, xp) values ('{s1}','quiz',999)$q$,
      'ERR',
    't1', 'Formateur cree un quiz pour sa promotion',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N1', null, 30, true, array['{p1}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      '1',
    't1', 'Formateur ne peut pas viser une promotion qui nest pas la sienne',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N1', null, 30, true, array['{p2}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      'ERR',
    's1', 'Etudiant ne peut pas creer de quiz',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N1', null, 30, true, array['{p1}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      'ERR',
    'anon', 'Visiteur anonyme ne peut pas creer de quiz',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N1', null, 30, true, array['{p1}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      'ERR',
    't1', 'Publier sans question : refuse',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N2', null, 30, true, array['{p1}']::uuid[], null)) x$q$,
      'ERR:23514',
    't1', 'Bonne reponse hors liste : refuse',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N2', null, 30, false, array['{p1}']::uuid[], '[{"prompt":"Question ?","choices":[{"label":"A"},{"label":"B"}],"correct":5}]'::jsonb)) x$q$,
      'ERR:23514',
    't1', 'Une seule reponse possible : refuse',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N2', null, 30, false, array['{p1}']::uuid[], '[{"prompt":"Question ?","choices":[{"label":"A"}],"correct":0}]'::jsonb)) x$q$,
      'ERR:23514',
    't1', 'Duree par question invalide : refuse',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N2', null, 2, false, array['{p1}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      'ERR:23514',
    't1', 'Modifier le quiz dun autre formateur : refuse',
      $q$select count(*) from (select public.save_quiz('{qz3}'::uuid, 'Pirate', null, 30, false, array['{p2}']::uuid[], null)) x$q$,
      'ERR',
    't1', 'Questions dun quiz deja passe : non modifiables',
      $q$select count(*) from (select public.save_quiz('{qz1}'::uuid, 'SECU-Q1', null, 30, true, array['{p1}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      'ERR:55006',
    't1', 'Quiz deja passe : le titre reste modifiable',
      $q$select count(*) from (select public.save_quiz('{qz1}'::uuid, 'SECU-Q1 modifie', null, 30, true, array['{p1}']::uuid[], null)) x$q$,
      '1',
    't1', 'Ajouter une promotion qui nest pas la sienne : refuse',
      $q$select count(*) from (select public.save_quiz('{qz1}'::uuid, 'SECU-Q1', null, 30, true, array['{p1}','{p2}']::uuid[], null)) x$q$,
      'ERR',
    'a', 'Admin cree un quiz pour nimporte quelle promotion',
      $q$select count(*) from (select public.save_quiz(null, 'SECU-N3', null, 30, true, array['{p2}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      '1',
    'a', 'Admin non plus : questions dun quiz deja passe non modifiables',
      $q$select count(*) from (select public.save_quiz('{qz3}'::uuid, 'SECU-Q3', null, 30, true, array['{p2}']::uuid[], '[{"prompt":"Question ?","explanation":null,"choices":[{"label":"A"},{"label":"B"}],"correct":1}]'::jsonb)) x$q$,
      'ERR:55006',
    't1', 'Lecture pour edition par lauteur',
      $q$select count(*) from (select public.get_quiz_for_edit('{qz1}')) x$q$,
      '1',
    't1', 'Edition : la bonne reponse est renvoyee a lauteur',
      $q$select (public.get_quiz_for_edit('{qz1}') -> 'questions' -> 0 ->> 'correct')::int$q$,
      '0',
    'a', 'Lecture pour edition par ladmin',
      $q$select count(*) from (select public.get_quiz_for_edit('{qz1}')) x$q$,
      '1',
    's1', 'Un etudiant ne lit pas un quiz pour edition',
      $q$select count(*) from (select public.get_quiz_for_edit('{qz1}')) x$q$,
      'ERR',
    't2', 'Un autre formateur ne lit pas un quiz pour edition',
      $q$select count(*) from (select public.get_quiz_for_edit('{qz1}')) x$q$,
      'ERR',
    's1', 'Un etudiant ne supprime pas un quiz',
      $q$select count(*) from (select public.delete_quiz('{qz1}')) x$q$,
      'ERR',
    't2', 'Un autre formateur ne supprime pas ce quiz',
      $q$select count(*) from (select public.delete_quiz('{qz1}')) x$q$,
      'ERR',
    't1', 'Le formateur auteur supprime un brouillon',
      $q$select count(*) from (select public.delete_quiz('{qz2}')) x$q$,
      '1',
    'a', 'Le brouillon a bien disparu',
      $q$select count(*) from public.quizzes where id = '{qz2}'$q$,
      '0',
    't1', 'Le formateur auteur supprime un quiz deja passe',
      $q$select count(*) from (select public.delete_quiz('{qz1}')) x$q$,
      '1',
    's1', 'Les XP gagnes restent apres suppression du quiz',
      $q$select coalesce(sum(xp), 0) from public.xp_events where student_id = '{s1}'$q$,
      '10',
    's1', 'Les tentatives du quiz supprime disparaissent',
      $q$select count(*) from public.quiz_attempts where quiz_id = '{qz1}'$q$,
      '0',
    'anon', 'Visiteur anonyme : profils interdits', $q$select count(*) from public.profiles$q$, 'ERR',
    'anon', 'Visiteur anonyme : cours interdits', $q$select count(*) from public.courses$q$, 'ERR',
    'anon', 'Visiteur anonyme : promotions interdites', $q$select count(*) from public.promotions$q$, 'ERR',
    'anon', 'Visiteur anonyme : journal daudit interdit', $q$select count(*) from public.audit_log$q$, 'ERR',
    'a', 'Admin valide le compte en attente', '{RPC_STUDENT_SP}', '1',
    'sp', 'Apres validation, letudiant voit sa promotion', '{PR}', '1',
    'sp', 'Apres validation, letudiant na toujours pas acces aux cours dautres promos', '{CO}', '0'
  ];
  i integer;
  k text;
  v text;
  v_who text;
  v_name text;
  v_sql text;
  v_exp text;
  v_uid text;
  v_got text;
  v_state text;
  v_code text;
  v_msg text;
  v_ok boolean;
  cnt bigint;
begin
  begin
    v_ids := jsonb_build_object(
      'a', v_a, 't1', v_t1, 't2', v_t2, 's1', v_s1, 's2', v_s2, 'sp', v_sp,
      'p1', v_p1, 'p2', v_p2, 'p3', v_p3,
      'c1', v_c1, 'c2', v_c2, 'c3', v_c3,
      'as1', v_as1, 'as2', v_as2, 'as3', v_as3
    );

    -- Jeu de donnees de test (annule a la fin)
    insert into auth.users (id, email) values
      (v_a,  'admin@secu.test'),
      (v_t1, 'formateur1@secu.test'),
      (v_t2, 'formateur2@secu.test'),
      (v_s1, 'etudiant1@secu.test'),
      (v_s2, 'etudiant2@secu.test'),
      (v_sp, 'attente@secu.test');

    update public.profiles set role = 'admin',   status = 'active' where id = v_a;
    update public.profiles set role = 'teacher', status = 'active' where id in (v_t1, v_t2);
    update public.profiles set role = 'student', status = 'active' where id in (v_s1, v_s2);

    insert into public.promotions (id, name, academic_year) values
      (v_p1, 'SECU-P1', '2099-2100'),
      (v_p2, 'SECU-P2', '2099-2100'),
      (v_p3, 'SECU-P3', '2099-2100');
    insert into public.enrollments (student_id, promotion_id) values
      (v_s1, v_p1), (v_s2, v_p2), (v_sp, v_p3);
    insert into public.teacher_assignments (teacher_id, promotion_id) values
      (v_t1, v_p1), (v_t2, v_p2);

    insert into public.courses (id, title, category, is_published, author_id) values
      (v_c1, 'SECU-C1', 'test', true,  v_t1),
      (v_c2, 'SECU-C2', 'test', false, v_t1),
      (v_c3, 'SECU-C3', 'test', true,  v_t2);
    insert into public.course_promotions (course_id, promotion_id) values
      (v_c1, v_p1), (v_c2, v_p1), (v_c3, v_p2);
    insert into public.course_files (course_id, file_name, storage_path) values
      (v_c1, 'f1.pdf', v_c1::text || '/f1.pdf'),
      (v_c2, 'f2.pdf', v_c2::text || '/f2.pdf'),
      (v_c3, 'f3.pdf', v_c3::text || '/f3.pdf');
    insert into storage.objects (bucket_id, name) values
      ('course-files', v_c1::text || '/f1.pdf'),
      ('course-files', v_c2::text || '/f2.pdf'),
      ('course-files', v_c3::text || '/f3.pdf');

    insert into public.events (promotion_id, title, event_type, event_date) values
      (v_p1, 'SECU-E1', 'exam', date '2099-01-01'),
      (v_p2, 'SECU-E2', 'exam', date '2099-01-01');
    insert into public.attendance_sessions (id, promotion_id, title) values
      (v_as1, v_p1, 'Appel'), (v_as2, v_p2, 'Appel'), (v_as3, v_p1, 'Appel');
    insert into public.attendance_records (session_id, student_id, status) values
      (v_as1, v_s1, 'present'), (v_as2, v_s2, 'present');

    -- Quiz de test (annule a la fin)
    insert into public.quizzes (id, title, is_published, author_id) values
      (v_qz1, 'SECU-Q1', true, v_t1),
      (v_qz2, 'SECU-Q2', false, v_t1),
      (v_qz3, 'SECU-Q3', true, v_t2);
    insert into public.quiz_promotions (quiz_id, promotion_id) values
      (v_qz1, v_p1), (v_qz2, v_p1), (v_qz3, v_p2);
    v_ids := v_ids || jsonb_build_object('qz1', v_qz1, 'qz2', v_qz2, 'qz3', v_qz3, 'at2', v_at2);
    foreach v_key in array array['1a', '1b', '3a', '3b'] loop
      v_qzid := case when left(v_key, 1) = '1' then v_qz1 else v_qz3 end;
      insert into public.quiz_questions (quiz_id, position, prompt, explanation)
        values (v_qzid, case when right(v_key, 1) = 'a' then 1 else 2 end, 'Question ' || v_key, 'Explication ' || v_key)
        returning id into v_tmp;
      insert into public.quiz_choices (question_id, position, label) values (v_tmp, 1, 'Bonne reponse') returning id into v_good;
      insert into public.quiz_choices (question_id, position, label) values (v_tmp, 2, 'Mauvaise reponse') returning id into v_bad;
      insert into public.quiz_answers (question_id, correct_choice_id) values (v_tmp, v_good);
      v_ids := v_ids || jsonb_build_object('q' || v_key, v_tmp, 'ok' || v_key, v_good, 'ko' || v_key, v_bad);
    end loop;
    insert into public.quiz_attempts (id, quiz_id, student_id, attempt_number) values (v_at2, v_qz3, v_s2, 1);

    -- Execution des tests, un profil a la fois
    i := 1;
    while i <= array_length(v_tests, 1) loop
      v_who := v_tests[i];
      v_name := v_tests[i + 1];
      v_sql := v_tests[i + 2];
      v_exp := v_tests[i + 3];

      for k, v in select * from jsonb_each_text(v_macros) loop
        v_sql := replace(v_sql, '{' || k || '}', v);
      end loop;
      for k, v in select * from jsonb_each_text(v_ids) loop
        v_sql := replace(v_sql, '{' || k || '}', v);
      end loop;
      if left(v_sql, 4) = 'DML:' then
        v_sql := 'with x as (' || substr(v_sql, 5) || ' returning 1) select count(*) from x';
      end if;
      if left(v_sql, 6) = 'DMLID:' then
        v_sql := 'with x as (' || substr(v_sql, 7) || ' returning id) select count(*) from x';
      end if;
      if right(v_name, 1) = '*' then
        v_name := left(v_name, -1) || ' : ' || (v_labels ->> v_who);
      end if;

      v_got := null; v_state := null; v_msg := null;

      if v_who = 'anon' then
        perform set_config('request.jwt.claim.sub', '', true);
        perform set_config('request.jwt.claims', '{"role":"anon"}', true);
        execute 'set local role anon';
      else
        v_uid := v_ids ->> v_who;
        perform set_config('request.jwt.claim.sub', v_uid, true);
        perform set_config('request.jwt.claims',
          json_build_object('sub', v_uid, 'role', 'authenticated')::text, true);
        execute 'set local role authenticated';
      end if;

      begin
        execute v_sql into cnt;
        v_got := cnt::text;
      exception when others then
        get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
        v_got := 'erreur';
      end;

      execute 'reset role';

      if left(v_exp, 3) = 'ERR' then
        v_code := coalesce(nullif(split_part(v_exp, ':', 2), ''), '42501');
        v_ok := (v_got = 'erreur' and v_state = v_code);
        if v_got = 'erreur' then
          v_got := case when v_state = v_code then 'refuse (' || v_code || ')'
                        else 'erreur inattendue ' || v_state || ' : ' || v_msg end;
        end if;
        v_exp := 'refuse (' || v_code || ')';
      else
        v_ok := (v_got = v_exp);
        if v_got = 'erreur' then
          v_got := 'erreur ' || v_state || ' : ' || v_msg;
        end if;
      end if;

      v_res := v_res || jsonb_build_array(jsonb_build_object(
        'ord', (i + 3) / 4, 'name', v_name, 'exp', v_exp, 'got', v_got, 'ok', v_ok));
      i := i + 4;
    end loop;

    raise exception 'ROLLBACK_TESTS';
  exception when others then
    if sqlerrm <> 'ROLLBACK_TESTS' then
      v_res := v_res || jsonb_build_array(jsonb_build_object(
        'ord', 9999, 'name', 'ERREUR PENDANT LES TESTS (' || sqlstate || ')',
        'exp', '-', 'got', sqlerrm, 'ok', false));
    end if;
  end;

  return query
    select 0,
           'RESUME'::text,
           'tous les tests OK'::text,
           (count(*) filter (where r.ok))::text || ' / ' || count(*)::text || ' OK',
           case when bool_and(r.ok) then 'OK' else 'ECHEC' end
    from jsonb_to_recordset(v_res) as r(ord int, name text, exp text, got text, ok boolean)
    union all
    select r.ord, r.name, r.exp, r.got, case when r.ok then 'OK' else 'ECHEC' end
    from jsonb_to_recordset(v_res) as r(ord int, name text, exp text, got text, ok boolean);
end;
$fn$;

select out_n as "#", out_test as test, out_attendu as attendu, out_obtenu as obtenu, out_resultat as resultat
from pg_temp.run_security_tests()
order by case when out_n = 0 then 0 when out_resultat = 'ECHEC' then 1 else 2 end, out_n;