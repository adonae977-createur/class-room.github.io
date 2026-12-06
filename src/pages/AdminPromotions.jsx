import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiPlus, FiRefreshCw, FiEdit2, FiTrash2, FiUserPlus, FiChevronDown, FiChevronUp, FiPower } from 'react-icons/fi';
import { supabase } from '../lib/supabase';

const EMPTY_FORM = { id: null, name: '', year: '', level: '' };

const personName = (p) => p?.full_name?.trim() || p?.email || 'Compte inconnu';

const dbMessage = (error) => {
  if (!error) return '';
  if (error.code === '23505') return 'Cet élément existe déjà (ou cet étudiant est déjà inscrit dans une promotion).';
  if (error.code === '23514') return "Ce compte n'a pas le bon rôle pour cette action.";
  if (error.code === '42501') return 'Action refusée : droits insuffisants.';
  if (error.code === '23503') return "Impossible : des éléments dépendent encore de celui-ci.";
  return `Erreur : ${error.message}`;
};

export default function AdminPromotions() {
  const [promotions, setPromotions] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [picks, setPicks] = useState({});
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [p, e, a, u] = await Promise.all([
      supabase.from('promotions').select('id, name, academic_year, level, is_active').order('academic_year', { ascending: false }).order('name'),
      supabase.from('enrollments').select('id, student_id, promotion_id').eq('is_current', true),
      supabase.from('teacher_assignments').select('id, teacher_id, promotion_id'),
      supabase.from('profiles').select('id, full_name, email, role, status').in('role', ['student', 'teacher']).order('full_name'),
    ]);
    if (p.error || e.error || a.error || u.error) {
      setLoadError('Impossible de charger les données. Vérifiez votre connexion puis réessayez.');
    } else {
      setPromotions(p.data ?? []);
      setEnrollments(e.data ?? []);
      setAssignments(a.data ?? []);
      setPeople(u.data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const peopleById = useMemo(() => Object.fromEntries(people.map((x) => [x.id, x])), [people]);
  const enrolledStudentIds = useMemo(() => new Set(enrollments.map((x) => x.student_id)), [enrollments]);

  const availableStudents = useMemo(
    () => people.filter((x) => x.role === 'student' && x.status === 'active' && !enrolledStudentIds.has(x.id)),
    [people, enrolledStudentIds]
  );
  const availableTeachersFor = (promotionId) => {
    const taken = new Set(assignments.filter((x) => x.promotion_id === promotionId).map((x) => x.teacher_id));
    return people.filter((x) => x.role === 'teacher' && x.status === 'active' && !taken.has(x.id));
  };

  const run = async (action, successMessage) => {
    setBusy(true);
    setActionError('');
    setNotice('');
    const error = await action();
    if (error) {
      setActionError(dbMessage(error));
    } else {
      if (successMessage) setNotice(successMessage);
      await load();
    }
    setBusy(false);
  };

  const openCreate = () => {
    setForm({ ...EMPTY_FORM });
    setFormError('');
  };
  const openEdit = (p) => {
    setForm({ id: p.id, name: p.name, year: p.academic_year, level: p.level ?? '' });
    setFormError('');
  };

  const submitForm = async (e) => {
    e.preventDefault();
    const name = form.name.trim();
    const year = form.year.trim();
    const level = form.level.trim();
    const m = /^(\d{4})-(\d{4})$/.exec(year);
    if (!name) return setFormError('Saisissez le nom de la promotion.');
    if (!m || Number(m[2]) !== Number(m[1]) + 1) return setFormError("L'année scolaire doit ressembler à 2026-2027.");

    setBusy(true);
    setFormError('');
    setActionError('');
    setNotice('');
    const payload = { name, academic_year: year, level: level || null };
    const query = form.id
      ? supabase.from('promotions').update(payload).eq('id', form.id).select('id')
      : supabase.from('promotions').insert(payload).select('id');
    const { data, error } = await query;
    if (error) {
      setFormError(dbMessage(error));
    } else if (!data || data.length === 0) {
      setFormError("Enregistrement refusé : aucune ligne modifiée.");
    } else {
      setNotice(form.id ? 'Promotion modifiée.' : `Promotion « ${name} » créée.`);
      setForm(null);
      await load();
    }
    setBusy(false);
  };

  const toggleActive = (p) =>
    run(async () => {
      const { data, error } = await supabase.from('promotions').update({ is_active: !p.is_active }).eq('id', p.id).select('id');
      if (error) return error;
      if (!data?.length) return { message: 'aucune ligne modifiée' };
      return null;
    }, p.is_active ? `${p.name} : promotion désactivée.` : `${p.name} : promotion réactivée.`);

  const addTeacher = (promotionId) => {
    const teacherId = picks[`t:${promotionId}`];
    if (!teacherId) return;
    run(async () => {
      const { error } = await supabase.from('teacher_assignments').insert({ teacher_id: teacherId, promotion_id: promotionId });
      return error;
    }, `${personName(peopleById[teacherId])} affecté(e) à la promotion.`).then(() =>
      setPicks((prev) => ({ ...prev, [`t:${promotionId}`]: '' }))
    );
  };

  const removeTeacher = (assignment) => {
    const name = personName(peopleById[assignment.teacher_id]);
    if (!window.confirm(`Retirer ${name} de cette promotion ?`)) return;
    run(async () => {
      const { data, error } = await supabase.from('teacher_assignments').delete().eq('id', assignment.id).select('id');
      if (error) return error;
      if (!data?.length) return { message: 'aucune ligne supprimée' };
      return null;
    }, `${name} retiré(e) de la promotion.`);
  };

  const enrollStudent = (promotionId) => {
    const studentId = picks[`s:${promotionId}`];
    if (!studentId) return;
    run(async () => {
      const { error } = await supabase.from('enrollments').insert({ student_id: studentId, promotion_id: promotionId });
      return error;
    }, `${personName(peopleById[studentId])} inscrit(e) dans la promotion.`).then(() =>
      setPicks((prev) => ({ ...prev, [`s:${promotionId}`]: '' }))
    );
  };

  const removeEnrollment = (enrollment) => {
    const name = personName(peopleById[enrollment.student_id]);
    if (!window.confirm(`Retirer ${name} de cette promotion ? L'étudiant ne verra plus les cours de la promotion.`)) return;
    run(async () => {
      const { data, error } = await supabase.from('enrollments').delete().eq('id', enrollment.id).select('id');
      if (error) return error;
      if (!data?.length) return { message: 'aucune ligne supprimée' };
      return null;
    }, `${name} retiré(e) de la promotion.`);
  };

  const inputClass = 'w-full p-3 bg-slate-50 border-2 border-slate-200 rounded-xl focus:border-medical-500 outline-none text-sm font-semibold';
  const selectClass = 'flex-1 min-w-0 bg-slate-50 border-2 border-slate-200 rounded-xl py-2 px-3 text-sm font-bold text-slate-700 outline-none';
  const smallBtn = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold border transition-all disabled:opacity-50';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800">Promotions</h1>
          <p className="text-slate-500 font-medium">Créez les promotions, inscrivez les étudiants et affectez les formateurs.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} disabled={loading} className="duo-btn-secondary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
            <FiRefreshCw className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
          <button type="button" onClick={openCreate} className="duo-btn-primary flex items-center justify-center gap-2 text-sm">
            <FiPlus /> Nouvelle promotion
          </button>
        </div>
      </div>

      {form && (
        <form onSubmit={submitForm} className="bg-white border-2 border-medical-500/30 rounded-3xl p-5 space-y-4 shadow-sm">
          <h2 className="font-extrabold text-lg text-slate-800">{form.id ? 'Modifier la promotion' : 'Nouvelle promotion'}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="promo-name" className="block text-xs font-bold text-slate-500 mb-1">Nom</label>
              <input id="promo-name" className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Promotion A" maxLength={80} />
            </div>
            <div>
              <label htmlFor="promo-year" className="block text-xs font-bold text-slate-500 mb-1">Année scolaire</label>
              <input id="promo-year" className={inputClass} value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} placeholder="2026-2027" maxLength={9} />
            </div>
            <div>
              <label htmlFor="promo-level" className="block text-xs font-bold text-slate-500 mb-1">Niveau (facultatif)</label>
              <input id="promo-level" className={inputClass} value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })} placeholder="L2" maxLength={20} />
            </div>
          </div>
          {formError && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{formError}</div>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="duo-btn-primary text-sm disabled:opacity-60">{form.id ? 'Enregistrer' : 'Créer'}</button>
            <button type="button" onClick={() => setForm(null)} className="duo-btn-secondary text-sm">Annuler</button>
          </div>
        </form>
      )}

      {actionError && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{actionError}</div>}
      {notice && <div role="status" className="p-3 rounded-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold">{notice}</div>}
      {loadError && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{loadError}</div>}

      {loading && promotions.length === 0 ? (
        <p className="text-slate-400 font-bold">Chargement...</p>
      ) : promotions.length === 0 ? (
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-8 text-center text-slate-400 font-bold">
          Aucune promotion pour le moment. Cliquez sur « Nouvelle promotion » pour commencer.
        </div>
      ) : (
        <div className="space-y-4">
          {promotions.map((p) => {
            const students = enrollments.filter((x) => x.promotion_id === p.id);
            const teachers = assignments.filter((x) => x.promotion_id === p.id);
            const isOpen = openId === p.id;
            const teacherOptions = availableTeachersFor(p.id);
            return (
              <div key={p.id} className={`bg-white border-2 rounded-3xl shadow-sm ${p.is_active ? 'border-slate-100' : 'border-slate-100 opacity-75'}`}>
                <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-extrabold text-lg text-slate-800 truncate">{p.name}</h3>
                      <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">{p.academic_year}</span>
                      {p.level && <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-medical-50 text-medical-600">{p.level}</span>}
                      <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${p.is_active ? 'bg-green-50 text-green-700 border-green-200' : 'bg-orange-50 text-orange-700 border-orange-200'}`}>
                        {p.is_active ? 'Active' : 'Désactivée'}
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-slate-400 mt-1">
                      {students.length} étudiant{students.length > 1 ? 's' : ''} · {teachers.length} formateur{teachers.length > 1 ? 's' : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setOpenId(isOpen ? null : p.id)} className={`${smallBtn} bg-medical-500 text-white border-medical-500 hover:bg-medical-600`}>
                      {isOpen ? <FiChevronUp /> : <FiChevronDown />} Gérer
                    </button>
                    <button type="button" onClick={() => openEdit(p)} className={`${smallBtn} bg-white text-slate-600 border-slate-200 hover:bg-slate-50`}>
                      <FiEdit2 /> Modifier
                    </button>
                    <button type="button" disabled={busy} onClick={() => toggleActive(p)} className={`${smallBtn} bg-white ${p.is_active ? 'text-orange-600 border-orange-200 hover:bg-orange-50' : 'text-green-600 border-green-200 hover:bg-green-50'}`}>
                      <FiPower /> {p.is_active ? 'Désactiver' : 'Réactiver'}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t-2 border-slate-100 p-5 grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <h4 className="font-extrabold text-slate-700">Formateurs affectés</h4>
                      {teachers.length === 0 ? (
                        <p className="text-sm font-semibold text-slate-400">Aucun formateur affecté.</p>
                      ) : (
                        <ul className="space-y-2">
                          {teachers.map((t) => {
                            const person = peopleById[t.teacher_id];
                            return (
                              <li key={t.id} className="flex items-center justify-between gap-2 bg-slate-50 rounded-xl px-3 py-2">
                                <span className="text-sm font-bold text-slate-700 truncate">
                                  {personName(person)}
                                  {person && person.status !== 'active' && <span className="ml-2 text-[11px] text-orange-600">(compte inactif)</span>}
                                </span>
                                <button type="button" disabled={busy} onClick={() => removeTeacher(t)} aria-label={`Retirer ${personName(person)}`} className="text-red-500 hover:text-red-600 disabled:opacity-50">
                                  <FiTrash2 />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <div className="flex gap-2">
                        <select className={selectClass} value={picks[`t:${p.id}`] ?? ''} onChange={(e) => setPicks({ ...picks, [`t:${p.id}`]: e.target.value })} aria-label="Formateur à affecter">
                          <option value="">{teacherOptions.length ? 'Choisir un formateur...' : 'Aucun formateur disponible'}</option>
                          {teacherOptions.map((x) => <option key={x.id} value={x.id}>{personName(x)}</option>)}
                        </select>
                        <button type="button" disabled={busy || !picks[`t:${p.id}`]} onClick={() => addTeacher(p.id)} className={`${smallBtn} bg-green-500 text-white border-green-500 hover:bg-green-600`}>
                          <FiUserPlus /> Affecter
                        </button>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <h4 className="font-extrabold text-slate-700">Étudiants inscrits</h4>
                      {students.length === 0 ? (
                        <p className="text-sm font-semibold text-slate-400">Aucun étudiant inscrit.</p>
                      ) : (
                        <ul className="space-y-2 max-h-72 overflow-y-auto pr-1">
                          {students.map((s) => {
                            const person = peopleById[s.student_id];
                            return (
                              <li key={s.id} className="flex items-center justify-between gap-2 bg-slate-50 rounded-xl px-3 py-2">
                                <span className="text-sm font-bold text-slate-700 truncate">
                                  {personName(person)}
                                  {person && person.status !== 'active' && <span className="ml-2 text-[11px] text-orange-600">(compte inactif)</span>}
                                </span>
                                <button type="button" disabled={busy} onClick={() => removeEnrollment(s)} aria-label={`Retirer ${personName(person)}`} className="text-red-500 hover:text-red-600 disabled:opacity-50">
                                  <FiTrash2 />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      <div className="flex gap-2">
                        <select className={selectClass} value={picks[`s:${p.id}`] ?? ''} onChange={(e) => setPicks({ ...picks, [`s:${p.id}`]: e.target.value })} aria-label="Étudiant à inscrire">
                          <option value="">{availableStudents.length ? 'Choisir un étudiant...' : 'Aucun étudiant disponible'}</option>
                          {availableStudents.map((x) => <option key={x.id} value={x.id}>{personName(x)}</option>)}
                        </select>
                        <button type="button" disabled={busy || !picks[`s:${p.id}`]} onClick={() => enrollStudent(p.id)} className={`${smallBtn} bg-green-500 text-white border-green-500 hover:bg-green-600`}>
                          <FiUserPlus /> Inscrire
                        </button>
                      </div>
                      <p className="text-xs font-medium text-slate-400">
                        Seuls les étudiants dont le compte est validé et qui ne sont dans aucune promotion apparaissent dans la liste. Pour transférer un étudiant, retirez-le d'abord de sa promotion actuelle.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}