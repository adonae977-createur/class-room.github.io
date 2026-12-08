import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { motion } from 'framer-motion';
import ProgressBar from '../components/ProgressBar';
import BadgeList from '../components/BadgeList';
import { FiCpu, FiAward, FiCalendar, FiCheckCircle, FiRefreshCw } from 'react-icons/fi';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';

const EVENT_TYPES = {
  exam: { label: 'Examen', color: 'bg-red-100 text-red-700 border-red-300' },
  stage: { label: 'Stage', color: 'bg-purple-100 text-purple-700 border-purple-300' },
  td: { label: 'TD', color: 'bg-blue-100 text-blue-700 border-blue-300' },
  cours: { label: 'Cours', color: 'bg-green-100 text-green-700 border-green-300' },
  autre: { label: 'Autre', color: 'bg-slate-100 text-slate-700 border-slate-300' },
};

const todayLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const formatDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

export default function DashboardStudent() {
  const { user } = useAuth();
  const [progress, setProgress] = useState(null);
  const [challenges, setChallenges] = useState([]);
  const [events, setEvents] = useState([]);
  const [attendance, setAttendance] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [pg, qz, at, ev, rec] = await Promise.all([
      supabase.rpc('get_my_progress'),
      supabase.from('quizzes').select('id, title, seconds_per_question').order('created_at', { ascending: false }),
      supabase.from('quiz_attempts').select('quiz_id'),
      supabase.from('events').select('id, title, event_type, event_date').gte('event_date', todayLocal()).order('event_date').limit(4),
      supabase.from('attendance_records').select('status'),
    ]);
    if (pg.error || qz.error || at.error || ev.error || rec.error) {
      setError('Impossible de charger votre tableau de bord. Vérifiez votre connexion puis réessayez.');
      setLoading(false);
      return;
    }
    const attempted = new Set((at.data ?? []).map((a) => a.quiz_id));
    setProgress(pg.data);
    setChallenges((qz.data ?? []).filter((q) => !attempted.has(q.id)).slice(0, 3));
    setEvents(ev.data ?? []);
    const present = (rec.data ?? []).filter((r) => r.status === 'present' || r.status === 'late').length;
    const absent = (rec.data ?? []).filter((r) => r.status === 'absent').length;
    setAttendance(present + absent > 0 ? { present, total: present + absent, pct: Math.round((present / (present + absent)) * 100) } : { present: 0, total: 0, pct: null });
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const xp = progress?.xp ?? 0;
  const level = progress?.level ?? 1;
  const xpInLevel = progress?.xp_in_level ?? 0;
  const levelSize = progress?.level_size ?? 1000;
  const earned = (progress?.badges ?? []).filter((b) => b.earned).length;

  return (
    <div className="space-y-8">
      {error && (
        <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={load} className="underline font-extrabold">Réessayer</button>
        </div>
      )}

      {/* Profil Gamifié Style Duolingo */}
      <div className="bg-gradient-to-br from-medical-600 to-medical-900 rounded-3xl p-6 md:p-8 text-white shadow-xl relative overflow-hidden">
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
          <div className="flex items-center space-x-4">
            <div className="w-20 h-20 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center text-4xl shadow-inner">
              {user?.avatar || '🩵'}
            </div>
            <div className="min-w-0">
              <h2 className="text-2xl font-black truncate">{user?.name}</h2>
              <p className="text-medical-200 font-bold text-sm">
                Niveau {loading ? '...' : level} — {progress?.promotion ?? 'Sans promotion'}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-sm font-bold">
              <span>Progression Niveau</span>
              <span>{loading ? '...' : xpInLevel} / {levelSize} XP</span>
            </div>
            <ProgressBar value={xpInLevel} max={levelSize} color="bg-yellow-400" />
          </div>

          <div className="flex justify-around md:justify-end md:space-x-8 text-center">
            <div>
              <p className="text-xs font-bold uppercase text-medical-200">Total XP</p>
              <p className="text-3xl font-black text-yellow-300">{loading ? '...' : xp}</p>
            </div>
            <div>
              <p className="text-xs font-bold uppercase text-medical-200">Rang Promotion</p>
              <p className="text-3xl font-black text-teal-300">{loading ? '...' : progress?.rank ? `#${progress.rank}` : '—'}</p>
              {progress?.promotion_size > 0 && <p className="text-[11px] font-semibold text-medical-200">sur {progress.promotion_size}</p>}
            </div>
          </div>
        </div>
        <div className="absolute -right-16 -bottom-16 w-44 h-44 bg-white/5 rounded-full blur-2xl pointer-events-none" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Core Actions */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border-2 border-slate-100 rounded-3xl p-6">
            <div className="flex items-start justify-between gap-3 mb-2">
              <h3 className="text-xl font-extrabold text-slate-800 flex items-center gap-2">
                <FiCpu className="text-medical-500" /> Défis Disponibles
              </h3>
              <button type="button" onClick={load} disabled={loading} aria-label="Actualiser" className="text-slate-400 hover:text-slate-600 disabled:opacity-50">
                <FiRefreshCw className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
            <p className="text-slate-500 font-medium text-sm mb-6">Relevez les quiz de votre promotion : 10 XP par bonne réponse, +50 XP pour un sans-faute à la première tentative.</p>

            {!loading && challenges.length === 0 ? (
              <p className="text-sm font-bold text-slate-400">
                {(progress?.quizzes_done ?? 0) > 0 ? 'Bravo, vous avez relevé tous les défis disponibles ! 🎉' : 'Aucun quiz disponible pour votre promotion pour le moment.'}
              </p>
            ) : (
              <div className="space-y-3">
                {challenges.map((c) => (
                  <div key={c.id} className="p-4 border-2 border-slate-100 rounded-2xl flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <div>
                      <h4 className="font-extrabold text-slate-800">{c.title}</h4>
                      <p className="text-xs font-bold text-orange-500 mt-1">XP à gagner · {c.seconds_per_question} s par question</p>
                    </div>
                    <Link to="/quiz" className="duo-btn-primary w-full sm:w-auto text-sm py-2 px-4 shadow-[0_3px_0_#0284c7]">
                      Lancer le Défi
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border-2 border-slate-100 rounded-3xl p-6">
              <h3 className="text-xl font-extrabold text-slate-800 mb-4 flex items-center gap-2">
                <FiCalendar className="text-medical-500" /> Prochaines Échéances
              </h3>
              {!loading && events.length === 0 ? (
                <p className="text-sm font-bold text-slate-400">Aucun événement à venir.</p>
              ) : (
                <div className="space-y-2">
                  {events.map((event) => {
                    const type = EVENT_TYPES[event.event_type] ?? EVENT_TYPES.autre;
                    return (
                      <div key={event.id} className={`p-3 rounded-xl border-2 flex justify-between items-center gap-3 ${type.color}`}>
                        <div className="min-w-0">
                          <p className="font-bold text-sm truncate">{event.title}</p>
                          <p className="text-[11px] opacity-70">{type.label}</p>
                        </div>
                        <span className="font-bold text-xs shrink-0">{formatDate(event.event_date)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="bg-white border-2 border-slate-100 rounded-3xl p-6">
              <h3 className="text-xl font-extrabold text-slate-800 mb-4 flex items-center gap-2">
                <FiCheckCircle className="text-green-500" /> Mon Assiduité
              </h3>
              {attendance && attendance.total > 0 ? (
                <>
                  <p className="text-4xl font-black text-green-500">{attendance.pct} %</p>
                  <p className="text-xs font-semibold text-slate-400 mt-1">{attendance.present} présence{attendance.present > 1 ? 's' : ''} sur {attendance.total} appel{attendance.total > 1 ? 's' : ''} (retards comptés présents, excusés exclus)</p>
                </>
              ) : (
                <p className="text-sm font-bold text-slate-400">{loading ? 'Chargement...' : "Aucun appel enregistré pour l'instant."}</p>
              )}
            </div>
          </div>
        </div>

        {/* Badges Column */}
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 self-start">
          <h3 className="text-xl font-extrabold text-slate-800 mb-1 flex items-center gap-2">
            <FiAward className="text-yellow-500" /> Mes Badges
          </h3>
          <p className="text-xs font-semibold text-slate-400 mb-4">{loading ? '...' : `${earned} débloqué${earned > 1 ? 's' : ''} sur ${(progress?.badges ?? []).length}`}</p>
          <BadgeList badges={progress?.badges ?? []} />
        </div>
      </div>
    </div>
  );
}