-- =====================================================================
-- Quiz de demonstration (a remplacer par vos propres quiz)
-- Cree un quiz publie pour toutes les promotions actives, au nom du
-- premier administrateur, en passant par la fonction save_quiz().
-- Sans danger a relancer : ne cree rien si le quiz existe deja.
-- =====================================================================
do $demo$
declare
  v_admin uuid;
  v_promos uuid[];
begin
  if exists (select 1 from public.quizzes where title = 'Quiz de demonstration : Soins de base') then
    raise notice 'Le quiz de demonstration existe deja : rien a faire.';
    return;
  end if;

  select p.id into v_admin from public.profiles p
    where p.role = 'admin' and p.status = 'active' order by p.created_at limit 1;
  if v_admin is null then
    raise exception 'Aucun administrateur actif trouve.';
  end if;

  select array_agg(pr.id) into v_promos from public.promotions pr where pr.is_active;
  if v_promos is null then
    raise exception 'Aucune promotion active : creez-en une depuis la page Promotions.';
  end if;

  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  perform public.save_quiz(
    null,
    'Quiz de demonstration : Soins de base',
    'Cinq questions pour tester le quiz. Contenu de demonstration, a remplacer par vos propres quiz.',
    20,
    true,
    v_promos,
    $json$[
      {"prompt": "Quelle est la fréquence cardiaque normale au repos chez l'adulte ?",
       "explanation": "Chez l'adulte au repos, la fréquence cardiaque normale est comprise entre 60 et 100 battements par minute.",
       "choices": [{"label": "60 à 100 battements par minute"}, {"label": "30 à 50 battements par minute"}, {"label": "110 à 140 battements par minute"}, {"label": "150 à 180 battements par minute"}],
       "correct": 0},
      {"prompt": "Quelle mesure est la plus efficace pour limiter la transmission croisée des germes ?",
       "explanation": "L'hygiène des mains reste la mesure la plus efficace. Les gants ne la remplacent pas.",
       "choices": [{"label": "Le nettoyage du sol une fois par jour"}, {"label": "L'hygiène des mains (friction hydro-alcoolique ou lavage)"}, {"label": "Le port d'une blouse en continu"}, {"label": "Le port de gants sans les changer entre deux patients"}],
       "correct": 1},
      {"prompt": "À partir de quelle température corporelle parle-t-on de fièvre chez l'adulte ?",
       "explanation": "On parle de fièvre à partir de 38 °C.",
       "choices": [{"label": "36,5 °C"}, {"label": "37 °C"}, {"label": "38 °C ou plus"}, {"label": "35 °C"}],
       "correct": 2},
      {"prompt": "Que signifie l'acronyme PLS en secourisme ?",
       "explanation": "La position latérale de sécurité maintient les voies aériennes libres chez une personne inconsciente qui respire.",
       "choices": [{"label": "Prise en charge locale simple"}, {"label": "Pression lente et soutenue"}, {"label": "Prévention des lésions secondaires"}, {"label": "Position latérale de sécurité"}],
       "correct": 3},
      {"prompt": "Lors d'une réanimation cardio-pulmonaire de l'adulte, quel est le rapport recommandé compressions / insufflations ?",
       "explanation": "Le rapport recommandé chez l'adulte est de 30 compressions thoraciques pour 2 insufflations.",
       "choices": [{"label": "15 compressions pour 2 insufflations"}, {"label": "30 compressions pour 2 insufflations"}, {"label": "5 compressions pour 1 insufflation"}, {"label": "10 compressions pour 4 insufflations"}],
       "correct": 1}
    ]$json$::jsonb
  );

  reset role;
  raise notice 'Quiz de demonstration cree et publie pour % promotion(s).', array_length(v_promos, 1);
end
$demo$;

select q.title, q.is_published, q.seconds_per_question,
       (select count(*) from public.quiz_questions x where x.quiz_id = q.id) as questions,
       (select count(*) from public.quiz_promotions x where x.quiz_id = q.id) as promotions
from public.quizzes q
where q.title = 'Quiz de demonstration : Soins de base';