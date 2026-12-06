import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiBookOpen, FiLayers, FiCheckCircle, FiTrash2, FiSave, FiPlus } from 'react-icons/fi';
import CardStat from '../components/CardStat';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const STATUSES = [
  { key: 'present', label: 'Présent', on: 'bg-green-500 text-white border-green-500' },
  { key: 'absent', label: 'Absent', on: 'bg-red-500 text-white border-red-500' },
  { key: 'late', label: 'Retard', on: 'bg-yellow-500 text-white border-yellow-500' },
  { key: 'excused', label: 'Excusé', on: 'bg-blue-500 text-white border-blue-500' },
];

const todayLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const formatDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dbMessage = (error) => {
  if (!error) return '';
  if (error.code === '42501') return 'Action refusée : droits insuffisants.';
  if (error.code === '23514') return 'Une valeur saisie est invalide.';
  return `Erreur : ${error.message}`;
};

export default function DashboardTeacher() {
  const { user } = useAuth();

  const [stats, setStats] = useState({ courses: 0, promotions: 0, sessions: 0 });
  const [promotions, setPromotions] = useState([]);
  const [promoId, setPromoId] = useState('');
  const [students, setStudents] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [summary, setSummary] = useState({});
  const [openSession, setOpenSession] = useState(null);
  const [statuses, setStatuses] = useState({});
  const [saved, setSaved] = useState({});
  const [newDate, setNewDate] = useState(todayLocal());
  const [newTitle, setNewTitle] = useState('Appel');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadBase = useCallback(async () => {
    setLoading(true);
    setError('');
    const [p, c, a, s] = await Promise.all([
      supabase.from('promotions').select('id, name, academic_year').eq('is_active', true).order('academic_year', { ascending: false }).order('name'),
      supabase.from('courses').select('id', { count: 'exact', head: true }).eq('author_id', user.id),
      supabase.from('teacher_assignments').select('id', { count: 'exact', head: true }).eq('teacher_id', user.id),
      supabase.from('attendance_sessions').select('id', { count: 'exact', head: true }),
    ]);
    if (p.error) {
      setError('Impossible de charger vos promotions. Vérifiez votre connexion puis réessayez.');
    } else {
      setPromotions(p.data ?? []);
      setPromoId((current) => (p.data?.some((x) => x.id === current) ? current : p.data?.[0]?.id ?? ''));
    }
    setStats({ courses: c.count ?? 0, promotions: a.count ?? 0, sessions: s.count ?? 0 });
    setLoading(false);
  }, [user.id]);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  const loadPromotion = useCallback(async (id) => {
    if (!id) {
      setStudents([]);
      setSessions([]);
      setSummary({});
      return;
    }
    const [en, se] = await Promise.all([
      supabase.from('enrollments').select('student_id').eq('promotion_id', id).eq('is_current', true),
      supabase
        .from('attendance_sessions')
        .select('id, title, session_date, created_at')
        .eq('promotion_id', id)
        .order('session_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(8),
    ]);
    if (en.error || se.error) {
      setError("Impossible de charger la promotion. Réessayez.");
      return;
    }
    const ids = (en.data ?? []).map((x) => x.student_id);
    let list = [];
    if (ids.length) {
      const pr = await supabase.from('profiles').select('id, full_name, email, matricule, avatar').in('id', ids).eq('status', 'active').order('full_name');
      if (pr.error) {
        setError("Impossible de charger les étudiants. Réessayez.");
        return;
      }
      list = pr.data ?? [];
    }
    setStudents(list);
    setSessions(se.data ?? []);

    const sessionIds = (se.data ?? []).map((x) => x.id);
    if (sessionIds.length) {
      const rec = await supabase.from('attendance_records').select('session_id, status').in('session_id', sessionIds);
      const map = {};
      (rec.data ?? []).forEach((r) => {
        const m = (map[r.session_id] ||= { present: 0, total: 0 });
        m.total += 1;
        if (r.status === 'present') m.present += 1;
      });
      setSummary(map);
    } else {
      setSummary({});
    }
  }, []);

  useEffect(() => {
    setOpenSession(null);
    setStatuses({});
    setSaved({});
    setNotice('');
    loadPromotion(promoId);
  }, [promoId, loadPromotion]);

  const dirty = useMemo(
    () => !!openSession && students.some((s) => (statuses[s.id] ?? 'present') !== saved[s.id]),
    [openSession, students, statuses, saved]
  );

  const confirmLeave = () => !dirty || window.confirm("L'appel en cours n'est pas enregistré. Continuer sans enregistrer ?");

  const openExisting = async (session) => {
    if (!confirmLeave()) return;
    setError('');
    setNotice('');
    const { data, error: err } = await supabase.from('attendance_records').select('student_id, status').eq('session_id', session.id);
    if (err) return setError("Impossible d'ouvrir l'appel.");
    const savedMap = Object.fromEntries((data ?? []).map((r) => [r.student_id, r.status]));
    setSaved(savedMap);
    setStatuses(Object.fromEntries(students.map((s) => [s.id, savedMap[s.id] ?? 'present'])));
    setOpenSession(session);
  };

  const createSession = async (e) => {
    e.preventDefault();
    if (!confirmLeave()) return;
    const title = newTitle.trim() || 'Appel';
    if (title.length > 200) return setError('Le titre est trop long (200 caractères maximum).');
    if (!newDate) return setError('Choisissez une date.');
    setBusy(true);
    setError('');
    setNotice('');
    const existing = sessions.find((s) => s.session_date === newDate && s.title === title);
    if (existing) {
      await openExisting(existing);
      setNotice('Un appel existe déjà pour cette date et ce titre : il a été ouvert.');
      setBusy(false);
      return;
    }
    const { data, error: err } = await supabase.from('attendance_sessions').insert({ promotion_id: promoId, title, session_date: newDate }).select('id, title, session_date, created_at').single();
    if (err || !data) {
      setError(dbMessage(err) || 'Création impossible.');
    } else {
      setSaved({});
      setStatuses(Object.fromEntries(students.map((s) => [s.id, 'present'])));
      setOpenSession(data);
      await loadPromotion(promoId);
      await loadBase();
    }
    setBusy(false);
  };

  const saveAttendance = async () => {
    if (!openSession) return;
    setBusy(true);
    setError('');
    setNotice('');
    const toInsert = students.filter((s) => !(s.id in saved)).map((s) => ({ session_id: openSession.id, student_id: s.id, status: statuses[s.id] ?? 'present' }));
    const toUpdate = students.filter((s) => s.id in saved && saved[s.id] !== (statuses[s.id] ?? 'present'));

    let failure = '';
    if (toInsert.length) {
      const { error: err } = await supabase.from('attendance_records').insert(toInsert);
      if (err) failure = dbMessage(err);
    }
    if (!failure) {
      for (const st of STATUSES) {
        const ids = toUpdate.filter((s) => (statuses[s.id] ?? 'present') === st.key).map((s) => s.id);
        if (!ids.length) continue;
        const { data, error: err } = await supabase.from('attendance_records').update({ status: st.key }).eq('session_id', openSession.id).in('student_id', ids).select('student_id');
        if (err) failure = dbMessage(err);
        else if ((data?.length ?? 0) !== ids.length) failure = "Certaines modifications ont été refusées.";
        if (failure) break;
      }
    }

    // Relecture de la base : l'ecran reflete toujours l'etat reel
    const { data: fresh } = await supabase.from('attendance_records').select('student_id, status').eq('session_id', openSession.id);
    const freshMap = Object.fromEntries((fresh ?? []).map((r) => [r.student_id, r.status]));
    setSaved(freshMap);
    if (failure) {
      setError(`Appel non enregistré en totalité : ${failure}`);
    } else {
      const counts = Object.fromEntries(STATUSES.map((st) => [st.key, students.filter((s) => freshMap[s.id] === st.key).length]));
      setNotice(`Appel enregistré : ${counts.present} présent(s), ${counts.absent} absent(s), ${counts.late} en retard, ${counts.excused} excusé(s).`);
    }
    await loadPromotion(promoId);
    setBusy(false);
  };

  const deleteSession = async (session) => {
    if (!window.confirm(`Supprimer l'appel « ${session.title} » du ${formatDate(session.session_date)} ? Les présences saisies seront perdues.`)) return;
    setBusy(true);
    setError('');
    setNotice('');
    const { data, error: err } = await supabase.from('attendance_sessions').delete().eq('id', session.id).select('id');
    if (err || !data?.length) {
      setError(err ? dbMessage(err) : 'Suppression refusée.');
    } else {
      if (openSession?.id === session.id) {
        setOpenSession(null);
        setStatuses({});
        setSaved({});
      }
      setNotice('Appel supprimé.');
      await loadPromotion(promoId);
      await loadBase();
    }
    setBusy(false);
  };

  const changePromotion = (id) => {
    if (!confirmLeave()) return;
    setPromoId(id);
  };

  const inputClass = 'bg-slate-50 border-2 border-slate-200 rounded-xl py-2.5 px-3 text-sm font-bold text-slate-700 outline-none focus:border-medical-500';

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-black text-slate-800">Espace Formateur</h1>
        <p className="text-slate-500 font-medium">Gérez vos modules de cours et validez les fiches de présence.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <CardStat title="Mes Modules de Cours" value={String(stats.courses)} icon={FiBookOpen} colorClass="bg-blue-50 text-blue-500" />
        <CardStat title="Mes Promotions" value={String(stats.promotions)} icon={FiLayers} colorClass="bg-orange-50 text-orange-500" />
        <CardStat title="Appels Enregistrés" value={String(stats.sessions)} icon={FiCheckCircle} colorClass="bg-green-50 text-green-500" />
      </div>

      <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 space-y-5">
        <h3 className="text-xl font-extrabold text-slate-800">Gestion d'Appel Numérique</h3>

        {error && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{error}</div>}
        {notice && <div role="status" className="p-3 rounded-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold">{notice}</div>}

        {loading ? (
          <p className="text-slate-400 font-bold">Chargement...</p>
        ) : promotions.length === 0 ? (
          <p className="text-slate-400 font-bold">Aucune promotion active ne vous est affectée. Demandez à l'administration de vous affecter à une promotion.</p>
        ) : (
          <>
            <div className="flex flex-col lg:flex-row gap-4 lg:items-end">
              <div>
                <label htmlFor="t-promo" className="block text-xs font-bold text-slate-500 mb-1">Promotion</label>
                <select id="t-promo" className={inputClass} value={promoId} onChange={(e) => changePromotion(e.target.value)}>
                  {promotions.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.academic_year})</option>)}
                </select>
              </div>
              <form onSubmit={createSession} className="flex flex-col sm:flex-row gap-3 sm:items-end">
                <div>
                  <label htmlFor="t-date" className="block text-xs font-bold text-slate-500 mb-1">Date</label>
                  <input id="t-date" type="date" className={inputClass} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="t-title" className="block text-xs font-bold text-slate-500 mb-1">Intitulé</label>
                  <input id="t-title" className={inputClass} value={newTitle} onChange={(e) => setNewTitle(e.target.value)} maxLength={200} placeholder="Appel" />
                </div>
                <button type="submit" disabled={busy || !promoId} className="duo-btn-primary text-sm flex items-center justify-center gap-2 disabled:opacity-60">
                  <FiPlus /> Ouvrir l'appel
                </button>
              </form>
            </div>

            {sessions.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-400 uppercase">Derniers appels de la promotion</p>
                <div className="flex flex-wrap gap-2">
                  {sessions.map((s) => {
                    const sum = summary[s.id];
                    const active = openSession?.id === s.id;
                    return (
                      <div key={s.id} className={`flex items-center gap-2 rounded-xl border-2 pl-3 pr-2 py-1.5 text-sm font-bold ${active ? 'border-medical-500/40 bg-medical-50 text-medical-600' : 'border-slate-100 bg-white text-slate-600'}`}>
                        <button type="button" onClick={() => openExisting(s)} className="text-left">
                          {formatDate(s.session_date)} · {s.title}
                          <span className="ml-2 text-xs font-semibold opacity-70">{sum ? `${sum.present}/${sum.total} présents` : 'non saisi'}</span>
                        </button>
                        <button type="button" disabled={busy} onClick={() => deleteSession(s)} aria-label="Supprimer cet appel" className="text-red-400 hover:text-red-600 disabled:opacity-50">
                          <FiTrash2 />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {openSession && (
              <div className="space-y-4 border-t-2 border-slate-100 pt-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <h4 className="font-extrabold text-slate-800">{openSession.title} — {formatDate(openSession.session_date)}</h4>
                  <button type="button" onClick={saveAttendance} disabled={busy || students.length === 0 || !dirty} className="duo-btn-primary text-sm flex items-center justify-center gap-2 disabled:opacity-50">
                    <FiSave /> {dirty ? "Enregistrer l'appel" : 'Appel enregistré'}
                  </button>
                </div>

                {students.length === 0 ? (
                  <p className="text-slate-400 font-bold">Aucun étudiant actif dans cette promotion.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b-2 border-slate-100 text-slate-400 font-bold text-sm">
                          <th className="pb-3">Étudiant</th>
                          <th className="pb-3">Matricule</th>
                          <th className="pb-3 text-center">Émargement Rapide</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {students.map((student) => {
                          const current = statuses[student.id] ?? 'present';
                          return (
                            <tr key={student.id} className="text-slate-700 font-semibold">
                              <td className="py-4 flex items-center space-x-3">
                                <span className="text-2xl">{student.avatar || '🎓'}</span>
                                <span>{student.full_name?.trim() || student.email}</span>
                              </td>
                              <td className="py-4 font-mono text-sm">{student.matricule || '-'}</td>
                              <td className="py-4">
                                <div className="flex flex-wrap justify-center gap-2">
                                  {STATUSES.map((st) => (
                                    <button
                                      key={st.key}
                                      type="button"
                                      disabled={busy}
                                      onClick={() => setStatuses((prev) => ({ ...prev, [student.id]: st.key }))}
                                      className={`px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-all disabled:opacity-60 ${current === st.key ? st.on : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'}`}
                                    >
                                      {st.label}
                                    </button>
                                  ))}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}