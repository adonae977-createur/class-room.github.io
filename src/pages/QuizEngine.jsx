import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { FiCheckCircle, FiClock, FiAlertTriangle, FiPlay, FiRefreshCw, FiArrowLeft } from 'react-icons/fi';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const rpcMessage = (error) => {
  if (!error) return '';
  if (error.code === '42501') return "Accès refusé : ce quiz n'est pas disponible pour votre compte.";
  if (error.code === '54000') return 'Nombre maximal de tentatives atteint pour ce quiz.';
  if (error.code === '55000') return 'Cette question a déjà été enregistrée.';
  return `Erreur : ${error.message}`;
};

/* ------------------------------------------------------------------ */
/* Vue étudiant : liste des quiz, passage, résultat                    */
/* ------------------------------------------------------------------ */
function StudentQuiz() {
  const [view, setView] = useState('list');
  const [quizzes, setQuizzes] = useState([]);
  const [questionCounts, setQuestionCounts] = useState({});
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [session, setSession] = useState(null);
  const [answers, setAnswers] = useState({});
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [timer, setTimer] = useState(0);
  const [result, setResult] = useState(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    const q = await supabase.from('quizzes').select('id, title, description, seconds_per_question').order('created_at', { ascending: false });
    if (q.error) {
      setError('Impossible de charger les quiz. Vérifiez votre connexion puis réessayez.');
      setLoading(false);
      return;
    }
    const ids = (q.data ?? []).map((x) => x.id);
    let counts = {};
    let mine = [];
    if (ids.length) {
      const [qs, at] = await Promise.all([
        supabase.from('quiz_questions').select('quiz_id').in('quiz_id', ids),
        supabase.from('quiz_attempts').select('quiz_id, attempt_number, finished_at, percent, xp_awarded').in('quiz_id', ids),
      ]);
      if (qs.error || at.error) {
        setError('Impossible de charger vos résultats. Réessayez.');
        setLoading(false);
        return;
      }
      (qs.data ?? []).forEach((r) => {
        counts[r.quiz_id] = (counts[r.quiz_id] ?? 0) + 1;
      });
      mine = at.data ?? [];
    }
    setQuizzes(q.data ?? []);
    setQuestionCounts(counts);
    setAttempts(mine);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const summaryFor = (quizId) => {
    const list = attempts.filter((a) => a.quiz_id === quizId);
    const finished = list.filter((a) => a.finished_at);
    return {
      any: list.length > 0,
      inProgress: list.some((a) => !a.finished_at),
      finishedCount: finished.length,
      best: finished.length ? Math.max(...finished.map((a) => a.percent ?? 0)) : null,
      xp: list.reduce((sum, a) => sum + (a.xp_awarded ?? 0), 0),
    };
  };

  const questions = session?.questions ?? [];
  const activeQuestion = questions[index];
  const total = questions.length;

  const showQuestion = (data, answeredMap) => {
    const firstOpen = data.questions.findIndex((q) => !answeredMap[q.id]);
    setIndex(firstOpen === -1 ? data.questions.length : Math.max(firstOpen, 0));
    setSelected(null);
    setFeedback(null);
    setTimer(data.quiz.seconds_per_question);
  };

  const finishAttempt = async (attemptId) => {
    setBusy(true);
    setError('');
    const { data, error: err } = await supabase.rpc('finish_quiz_attempt', { p_attempt: attemptId });
    if (err) {
      setError(rpcMessage(err));
    } else {
      setResult(data);
      setView('result');
    }
    setBusy(false);
  };

  const startQuiz = async (quizId) => {
    setBusy(true);
    setError('');
    const { data, error: err } = await supabase.rpc('start_quiz_attempt', { p_quiz: quizId });
    if (err || !data) {
      setError(rpcMessage(err) || 'Impossible de démarrer le quiz.');
      setBusy(false);
      return;
    }
    const answeredMap = Object.fromEntries((data.answered ?? []).map((a) => [a.question_id, a]));
    setSession(data);
    setAnswers(answeredMap);
    setResult(null);
    setView('play');
    showQuestion(data, answeredMap);
    setBusy(false);
    if (data.questions.length > 0 && data.questions.every((q) => answeredMap[q.id])) {
      await finishAttempt(data.attempt_id);
    }
  };

  const submitAnswer = async (choiceId) => {
    if (busy || feedback || !activeQuestion) return;
    setBusy(true);
    setError('');
    setSelected(choiceId);
    const { data, error: err } = await supabase.rpc('answer_quiz_question', {
      p_attempt: session.attempt_id,
      p_question: activeQuestion.id,
      p_choice: choiceId,
    });
    if (err || !data) {
      setSelected(null);
      setError(rpcMessage(err) || 'Réponse non enregistrée. Réessayez.');
      setBusy(false);
      return;
    }
    setFeedback(data);
    setAnswers((prev) => ({ ...prev, [activeQuestion.id]: { question_id: activeQuestion.id, choice_id: choiceId, ...data } }));
    setBusy(false);
  };

  // Chronometre (interface seulement) : le temps ecoule vaut reponse nulle
  useEffect(() => {
    if (view !== 'play' || !activeQuestion || feedback || busy) return undefined;
    if (timer <= 0) {
      submitAnswer(null);
      return undefined;
    }
    const id = setTimeout(() => setTimer((t) => t - 1), 1000);
    return () => clearTimeout(id);
  }, [view, activeQuestion, feedback, busy, timer]);

  const handleNext = async () => {
    if (index + 1 < total) {
      setIndex(index + 1);
      setSelected(null);
      setFeedback(null);
      setTimer(session.quiz.seconds_per_question);
    } else {
      await finishAttempt(session.attempt_id);
    }
  };

  const leave = async () => {
    if (view === 'play' && !window.confirm('Quitter le quiz ? Vos réponses déjà validées sont conservées et vous pourrez le reprendre, mais cette tentative restera votre première tentative (celle qui rapporte des XP).')) return;
    setView('list');
    setSession(null);
    await loadList();
  };

  const backToList = async () => {
    setView('list');
    setSession(null);
    setResult(null);
    await loadList();
  };

  /* ---------- Résultat ---------- */
  if (view === 'result' && result) {
    return (
      <div className="max-w-xl mx-auto text-center py-12 space-y-6">
        <motion.div initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="text-6xl">{result.percent === 100 ? '🏆' : '🎉'}</motion.div>
        <h1 className="text-3xl font-black text-slate-800">Quiz Terminé !</h1>
        <p className="text-slate-500 font-semibold">{session?.quiz?.title}</p>
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 shadow-xl">
          <p className="text-sm font-bold text-slate-400 uppercase">Votre score final</p>
          <p className="text-5xl font-black text-medical-500 mt-2">{result.score} / {result.total}</p>
          <p className="text-sm font-bold text-slate-500 mt-1">{result.percent} %</p>
          {result.xp_awarded > 0 ? (
            <p className="text-xs text-green-500 font-bold mt-3">+{result.xp_awarded} XP ajoutés à votre profil (total : {result.xp_total} XP, niveau {result.level})</p>
          ) : (
            <p className="text-xs text-slate-400 font-bold mt-3">
              {result.attempt_number > 1 ? 'Aucun XP : seule la première tentative rapporte des XP.' : 'Aucun XP gagné cette fois.'}
            </p>
          )}
        </div>
        {result.new_badges?.length > 0 && (
          <div className="bg-yellow-50 border-2 border-yellow-200 rounded-3xl p-4 space-y-2">
            <p className="text-sm font-extrabold text-yellow-700">Nouveau badge débloqué !</p>
            {result.new_badges.map((b) => (
              <p key={b.code} className="font-bold text-slate-700">{b.emoji} {b.name} <span className="text-xs font-semibold text-slate-400">— {b.description}</span></p>
            ))}
          </div>
        )}
        {error && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{error}</div>}
        <div className="flex flex-col sm:flex-row gap-3">
          <button type="button" onClick={backToList} className="duo-btn-secondary w-full">Retour aux quiz</button>
          <button type="button" disabled={busy} onClick={() => startQuiz(session.quiz.id)} className="duo-btn-primary w-full disabled:opacity-60">Rejouer ce quiz</button>
        </div>
      </div>
    );
  }

  /* ---------- Passage ---------- */
  if (view === 'play' && session) {
    if (!activeQuestion) {
      return (
        <div className="max-w-xl mx-auto text-center py-12 space-y-4">
          <p className="text-slate-500 font-bold">Finalisation de votre tentative...</p>
          {error && (
            <>
              <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{error}</div>
              <button type="button" disabled={busy} onClick={() => finishAttempt(session.attempt_id)} className="duo-btn-primary">Réessayer</button>
            </>
          )}
        </div>
      );
    }
    const correctId = feedback?.correct_choice_id;
    const isCorrect = feedback?.is_correct;
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex justify-between items-center text-sm font-bold text-slate-400 gap-3">
          <button type="button" onClick={leave} className="flex items-center gap-1 hover:text-slate-600"><FiArrowLeft /> Quitter</button>
          <span>Question {index + 1} sur {total}</span>
          <span className="flex items-center gap-2 text-slate-700 bg-white border border-slate-200 px-3 py-1.5 rounded-full">
            <FiClock className={timer < 5 ? 'text-red-500 animate-pulse' : 'text-medical-500'} /> {timer}s
          </span>
        </div>

        <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden">
          <div className="bg-medical-500 h-full transition-all duration-300" style={{ width: `${((index + 1) / total) * 100}%` }} />
        </div>

        <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 md:p-8 shadow-sm">
          <h2 className="text-xl font-extrabold text-slate-800 leading-snug">{activeQuestion.prompt}</h2>
        </div>

        {error && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{error}</div>}

        <div className="space-y-3">
          {activeQuestion.choices.map((choice) => {
            let btnStyle = 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700';
            if (feedback) {
              if (choice.id === correctId) {
                btnStyle = 'border-green-500 bg-green-50 text-green-700 shadow-[0_4px_0_#22c55e]';
              } else if (choice.id === selected) {
                btnStyle = 'border-red-500 bg-red-50 text-red-700 shadow-[0_4px_0_#ef4444]';
              } else {
                btnStyle = 'border-slate-100 bg-white opacity-50 text-slate-400';
              }
            }
            return (
              <button
                key={choice.id}
                type="button"
                disabled={!!feedback || busy}
                onClick={() => submitAnswer(choice.id)}
                className={`w-full p-5 text-left border-2 font-bold rounded-2xl transition-all flex justify-between items-center ${btnStyle}`}
              >
                <span>{choice.label}</span>
              </button>
            );
          })}
        </div>

        <AnimatePresence>
          {feedback && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className={`p-4 rounded-2xl border flex flex-col sm:flex-row justify-between items-center gap-4 ${isCorrect ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}
            >
              <div className="flex items-start gap-3">
                {isCorrect ? <FiCheckCircle className="text-2xl text-green-600 shrink-0" /> : <FiAlertTriangle className="text-2xl text-red-600 shrink-0" />}
                <div>
                  <span className={`font-bold ${isCorrect ? 'text-green-800' : 'text-red-800'}`}>
                    {isCorrect ? 'Excellent travail !' : selected === null ? 'Temps écoulé.' : 'Correction requise.'}
                  </span>
                  {feedback.explanation && <p className="text-sm font-medium text-slate-600 mt-1">{feedback.explanation}</p>}
                </div>
              </div>
              <button type="button" disabled={busy} onClick={handleNext} className="duo-btn-primary py-2 px-6 w-full sm:w-auto text-sm shadow-[0_3px_0_#0284c7] disabled:opacity-60">
                {index + 1 < total ? 'Continuer' : 'Voir mon résultat'}
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  /* ---------- Liste ---------- */
  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800">Quiz</h1>
          <p className="text-slate-500 font-medium">Testez vos connaissances et gagnez des XP : 10 XP par bonne réponse, +50 XP pour un sans-faute (première tentative).</p>
        </div>
        <button type="button" onClick={loadList} disabled={loading} className="duo-btn-secondary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
          <FiRefreshCw className={loading ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {error && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{error}</div>}

      {loading && quizzes.length === 0 ? (
        <p className="text-slate-400 font-bold">Chargement...</p>
      ) : quizzes.length === 0 ? (
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-8 text-center text-slate-400 font-bold">
          Aucun quiz disponible pour votre promotion pour le moment.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {quizzes.map((quiz) => {
            const sum = summaryFor(quiz.id);
            const n = questionCounts[quiz.id] ?? 0;
            return (
              <div key={quiz.id} className="bg-white border-2 border-slate-100 rounded-3xl p-6 shadow-sm flex flex-col justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    {!sum.any && <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-green-50 text-green-700 border border-green-200">XP à gagner</span>}
                    {sum.inProgress && <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-yellow-50 text-yellow-700 border border-yellow-200">En cours</span>}
                    {sum.finishedCount > 0 && <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-medical-50 text-medical-600">Meilleur score : {sum.best} %</span>}
                  </div>
                  <h3 className="font-extrabold text-lg text-slate-800">{quiz.title}</h3>
                  {quiz.description && <p className="text-sm font-medium text-slate-500 mt-1">{quiz.description}</p>}
                  <p className="text-xs font-semibold text-slate-400 mt-2">{n} question{n > 1 ? 's' : ''} · {quiz.seconds_per_question} s par question{sum.xp > 0 ? ` · ${sum.xp} XP gagnés` : ''}</p>
                </div>
                <button type="button" disabled={busy || n === 0} onClick={() => startQuiz(quiz.id)} className="duo-btn-primary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
                  <FiPlay /> {sum.inProgress ? 'Reprendre' : sum.any ? 'Rejouer (sans XP)' : 'Commencer'}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Vue formateur / admin : suivi des quiz et des résultats             */
/* ------------------------------------------------------------------ */
function StaffQuiz() {
  const [quizzes, setQuizzes] = useState([]);
  const [counts, setCounts] = useState({});
  const [promos, setPromos] = useState({});
  const [stats, setStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const q = await supabase.from('quizzes').select('id, title, is_published, seconds_per_question, created_at').order('created_at', { ascending: false });
    if (q.error) {
      setError('Impossible de charger les quiz. Réessayez.');
      setLoading(false);
      return;
    }
    const ids = (q.data ?? []).map((x) => x.id);
    const c = {};
    const p = {};
    const s = {};
    if (ids.length) {
      const [qs, qp, pr, at] = await Promise.all([
        supabase.from('quiz_questions').select('quiz_id').in('quiz_id', ids),
        supabase.from('quiz_promotions').select('quiz_id, promotion_id').in('quiz_id', ids),
        supabase.from('promotions').select('id, name'),
        supabase.from('quiz_attempts').select('quiz_id, finished_at, percent').in('quiz_id', ids),
      ]);
      if (qs.error || qp.error || pr.error || at.error) {
        setError('Impossible de charger les résultats. Réessayez.');
        setLoading(false);
        return;
      }
      (qs.data ?? []).forEach((r) => { c[r.quiz_id] = (c[r.quiz_id] ?? 0) + 1; });
      const names = Object.fromEntries((pr.data ?? []).map((x) => [x.id, x.name]));
      (qp.data ?? []).forEach((r) => { if (names[r.promotion_id]) (p[r.quiz_id] ||= []).push(names[r.promotion_id]); });
      (at.data ?? []).filter((a) => a.finished_at).forEach((a) => {
        const e = (s[a.quiz_id] ||= { n: 0, sum: 0 });
        e.n += 1;
        e.sum += a.percent ?? 0;
      });
    }
    setQuizzes(q.data ?? []);
    setCounts(c);
    setPromos(p);
    setStats(s);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800">Quiz</h1>
          <p className="text-slate-500 font-medium">Suivi des quiz et des résultats de vos étudiants.</p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="duo-btn-secondary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
          <FiRefreshCw className={loading ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {error && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{error}</div>}

      {loading && quizzes.length === 0 ? (
        <p className="text-slate-400 font-bold">Chargement...</p>
      ) : quizzes.length === 0 ? (
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-8 text-center text-slate-400 font-bold">Aucun quiz pour le moment.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {quizzes.map((quiz) => {
            const st = stats[quiz.id];
            const n = counts[quiz.id] ?? 0;
            return (
              <div key={quiz.id} className="bg-white border-2 border-slate-100 rounded-3xl p-6 shadow-sm space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${quiz.is_published ? 'bg-green-50 text-green-700 border-green-200' : 'bg-yellow-50 text-yellow-700 border-yellow-200'}`}>
                    {quiz.is_published ? 'Publié' : 'Brouillon'}
                  </span>
                  {(promos[quiz.id] ?? []).map((name) => (
                    <span key={name} className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">{name}</span>
                  ))}
                </div>
                <h3 className="font-extrabold text-lg text-slate-800">{quiz.title}</h3>
                <p className="text-xs font-semibold text-slate-400">{n} question{n > 1 ? 's' : ''} · {quiz.seconds_per_question} s par question</p>
                <div className="border-t border-slate-50 pt-3 text-sm font-bold text-slate-600">
                  {st ? <>{st.n} tentative{st.n > 1 ? 's' : ''} terminée{st.n > 1 ? 's' : ''} · moyenne {Math.round(st.sum / st.n)} %</> : 'Aucune tentative terminée'}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function QuizEngine() {
  const { user } = useAuth();
  const staff = user?.role === 'admin' || user?.role === 'teacher';
  return staff ? <StaffQuiz /> : <StudentQuiz />;
}