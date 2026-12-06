import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiPlusCircle, FiEdit2, FiTrash2, FiEye, FiEyeOff, FiRefreshCw } from 'react-icons/fi';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const EMPTY_FORM = { id: null, title: '', category: '', description: '', instructor: '', duration: '', published: false, promotionIds: [] };

const formatDuration = (minutes) => {
  if (minutes === null || minutes === undefined) return '';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
};

const dbMessage = (error) => {
  if (!error) return '';
  if (error.code === '42501') return 'Action refusée : droits insuffisants.';
  if (error.code === '23514') return 'Une valeur saisie est invalide (longueur ou format).';
  if (error.code === '23503') return 'Impossible : des éléments dépendent encore de celui-ci.';
  return `Erreur : ${error.message}`;
};

export default function Library() {
  const { user } = useAuth();
  const isStaff = user?.role === 'admin' || user?.role === 'teacher';

  const [courses, setCourses] = useState([]);
  const [links, setLinks] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [c, l, p] = await Promise.all([
      supabase
        .from('courses')
        .select('id, title, category, description, instructor_name, duration_minutes, is_published, author_id, created_at')
        .order('created_at', { ascending: false }),
      supabase.from('course_promotions').select('course_id, promotion_id'),
      supabase.from('promotions').select('id, name, academic_year, is_active').order('academic_year', { ascending: false }).order('name'),
    ]);
    if (c.error || l.error || p.error) {
      setLoadError('Impossible de charger la bibliothèque. Vérifiez votre connexion puis réessayez.');
    } else {
      setCourses(c.data ?? []);
      setLinks(l.data ?? []);
      setPromotions(p.data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const promotionsById = useMemo(() => Object.fromEntries(promotions.map((x) => [x.id, x])), [promotions]);
  const categories = useMemo(() => [...new Set(courses.map((c) => c.category))].sort(), [courses]);
  const linksByCourse = useMemo(() => {
    const map = {};
    links.forEach((l) => {
      (map[l.course_id] ||= []).push(l.promotion_id);
    });
    return map;
  }, [links]);

  const canManage = (course) => user?.role === 'admin' || (user?.role === 'teacher' && course.author_id === user.id);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM, instructor: user?.name ?? '' });
    setFormError('');
  };
  const openEdit = (course) => {
    setForm({
      id: course.id,
      title: course.title,
      category: course.category,
      description: course.description ?? '',
      instructor: course.instructor_name ?? '',
      duration: course.duration_minutes === null ? '' : String(course.duration_minutes),
      published: course.is_published,
      promotionIds: (linksByCourse[course.id] ?? []).filter((id) => promotionsById[id]),
    });
    setFormError('');
  };

  const togglePromotion = (id) =>
    setForm((f) => ({
      ...f,
      promotionIds: f.promotionIds.includes(id) ? f.promotionIds.filter((x) => x !== id) : [...f.promotionIds, id],
    }));

  const submitForm = async (e) => {
    e.preventDefault();
    const title = form.title.trim();
    const category = form.category.trim();
    const description = form.description.trim();
    const instructor = form.instructor.trim();
    const durationText = form.duration.trim();

    if (!title) return setFormError('Saisissez le titre du cours.');
    if (title.length > 200) return setFormError('Le titre est trop long (200 caractères maximum).');
    if (!category) return setFormError('Saisissez une catégorie.');
    if (category.length > 80) return setFormError('La catégorie est trop longue (80 caractères maximum).');
    if (description.length > 2000) return setFormError('La description est trop longue (2000 caractères maximum).');
    if (instructor.length > 120) return setFormError('Le nom du formateur est trop long (120 caractères maximum).');
    let duration = null;
    if (durationText !== '') {
      duration = Number(durationText);
      if (!Number.isInteger(duration) || duration < 0 || duration > 6000) return setFormError('La durée doit être un nombre entier de minutes (0 à 6000).');
    }

    const existingIds = form.id ? linksByCourse[form.id] ?? [] : [];
    const assignable = new Set(promotions.map((p) => p.id));
    const untouched = existingIds.filter((id) => !assignable.has(id));
    if (form.published && form.promotionIds.length + untouched.length === 0) {
      return setFormError('Sélectionnez au moins une promotion pour publier le cours.');
    }

    setBusy(true);
    setFormError('');
    setActionError('');
    setNotice('');

    const payload = {
      title,
      category,
      description: description || null,
      instructor_name: instructor || null,
      duration_minutes: duration,
      is_published: form.published,
    };

    let courseId = form.id;
    if (form.id) {
      const { data, error } = await supabase.from('courses').update(payload).eq('id', form.id).select('id');
      if (error || !data?.length) {
        setFormError(error ? dbMessage(error) : 'Enregistrement refusé : aucune ligne modifiée.');
        setBusy(false);
        return;
      }
    } else {
      const { data, error } = await supabase.from('courses').insert({ ...payload, author_id: user.id }).select('id').single();
      if (error || !data) {
        setFormError(dbMessage(error) || 'Création impossible.');
        setBusy(false);
        return;
      }
      courseId = data.id;
    }

    const toAdd = form.promotionIds.filter((id) => !existingIds.includes(id));
    const toRemove = existingIds.filter((id) => assignable.has(id) && !form.promotionIds.includes(id));
    let linkError = null;
    if (toRemove.length) {
      const { error } = await supabase.from('course_promotions').delete().eq('course_id', courseId).in('promotion_id', toRemove);
      linkError = error;
    }
    if (!linkError && toAdd.length) {
      const { error } = await supabase.from('course_promotions').insert(toAdd.map((promotion_id) => ({ course_id: courseId, promotion_id })));
      linkError = error;
    }
    if (linkError) {
      if (!form.id) await supabase.from('courses').delete().eq('id', courseId);
      setFormError(`Le cours n'a pas pu être rattaché aux promotions : ${dbMessage(linkError)}`);
      setBusy(false);
      await load();
      return;
    }

    setNotice(form.id ? 'Cours modifié.' : `Cours « ${title} » créé.`);
    setForm(null);
    await load();
    setBusy(false);
  };

  const togglePublish = async (course) => {
    if (!course.is_published && !(linksByCourse[course.id] ?? []).length) {
      setActionError('Rattachez le cours à au moins une promotion (bouton Modifier) avant de le publier.');
      return;
    }
    setBusy(true);
    setActionError('');
    setNotice('');
    const { data, error } = await supabase.from('courses').update({ is_published: !course.is_published }).eq('id', course.id).select('id');
    if (error || !data?.length) {
      setActionError(error ? dbMessage(error) : 'Action refusée : aucune ligne modifiée.');
    } else {
      setNotice(course.is_published ? `« ${course.title} » repassé en brouillon.` : `« ${course.title} » publié : les étudiants des promotions rattachées le voient.`);
      await load();
    }
    setBusy(false);
  };

  const removeCourse = async (course) => {
    if (!window.confirm(`Supprimer définitivement le cours « ${course.title} » ?`)) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    const { data, error } = await supabase.from('courses').delete().eq('id', course.id).select('id');
    if (error || !data?.length) {
      setActionError(error ? dbMessage(error) : 'Suppression refusée : aucune ligne supprimée.');
    } else {
      setNotice(`Cours « ${course.title} » supprimé.`);
      await load();
    }
    setBusy(false);
  };

  const inputClass = 'w-full p-3 bg-slate-50 border-2 border-slate-200 rounded-xl focus:border-medical-500 outline-none text-sm font-semibold';
  const smallBtn = 'inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold border transition-all disabled:opacity-50';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800">Bibliothèque Pédagogique</h1>
          <p className="text-slate-500 font-medium">Banque centrale des documents et supports cliniques de l'IFSI.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={load} disabled={loading} className="duo-btn-secondary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
            <FiRefreshCw className={loading ? 'animate-spin' : ''} /> Actualiser
          </button>
          {isStaff && (
            <button type="button" onClick={openCreate} className="duo-btn-primary flex items-center justify-center gap-2 text-sm whitespace-nowrap">
              <FiPlusCircle /> Nouveau cours
            </button>
          )}
        </div>
      </div>

      {form && (
        <form onSubmit={submitForm} className="bg-white border-2 border-medical-500/30 rounded-3xl p-5 space-y-4 shadow-sm">
          <h2 className="font-extrabold text-lg text-slate-800">{form.id ? 'Modifier le cours' : 'Nouveau cours'}</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label htmlFor="c-title" className="block text-xs font-bold text-slate-500 mb-1">Titre</label>
              <input id="c-title" className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={200} />
            </div>
            <div>
              <label htmlFor="c-category" className="block text-xs font-bold text-slate-500 mb-1">Catégorie</label>
              <input id="c-category" list="c-categories" className={inputClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} maxLength={80} />
              <datalist id="c-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <div>
              <label htmlFor="c-instructor" className="block text-xs font-bold text-slate-500 mb-1">Formateur affiché</label>
              <input id="c-instructor" className={inputClass} value={form.instructor} onChange={(e) => setForm({ ...form, instructor: e.target.value })} maxLength={120} />
            </div>
            <div>
              <label htmlFor="c-duration" className="block text-xs font-bold text-slate-500 mb-1">Durée en minutes (facultatif)</label>
              <input id="c-duration" inputMode="numeric" className={inputClass} value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} placeholder="90" />
            </div>
          </div>
          <div>
            <label htmlFor="c-desc" className="block text-xs font-bold text-slate-500 mb-1">Description (facultatif)</label>
            <textarea id="c-desc" rows={3} className={inputClass} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} maxLength={2000} />
          </div>

          <fieldset>
            <legend className="text-xs font-bold text-slate-500 mb-2">Promotions qui verront ce cours</legend>
            {promotions.length === 0 ? (
              <p className="text-sm font-semibold text-slate-400">
                {user?.role === 'teacher'
                  ? "Aucune promotion ne vous est affectée. Demandez à l'administration de vous affecter à une promotion."
                  : "Aucune promotion n'existe encore. Créez-en une depuis la page Promotions."}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {promotions.map((p) => {
                  const checked = form.promotionIds.includes(p.id);
                  return (
                    <label key={p.id} className={`flex items-center gap-2 px-3 py-2 rounded-xl border-2 text-sm font-bold cursor-pointer transition-all ${checked ? 'bg-medical-50 border-medical-500/40 text-medical-600' : 'bg-white border-slate-100 text-slate-500'}`}>
                      <input type="checkbox" checked={checked} onChange={() => togglePromotion(p.id)} />
                      {p.name} <span className="text-xs opacity-70">{p.academic_year}{p.is_active ? '' : ' (désactivée)'}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </fieldset>

          <label className="flex items-center gap-2 text-sm font-bold text-slate-700 cursor-pointer">
            <input type="checkbox" checked={form.published} onChange={(e) => setForm({ ...form, published: e.target.checked })} />
            Publier le cours (visible par les étudiants des promotions cochées)
          </label>

          {formError && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{formError}</div>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="duo-btn-primary text-sm disabled:opacity-60">{form.id ? 'Enregistrer' : 'Créer le cours'}</button>
            <button type="button" onClick={() => setForm(null)} className="duo-btn-secondary text-sm">Annuler</button>
          </div>
        </form>
      )}

      {actionError && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{actionError}</div>}
      {notice && <div role="status" className="p-3 rounded-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold">{notice}</div>}
      {loadError && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{loadError}</div>}

      {loading && courses.length === 0 ? (
        <p className="text-slate-400 font-bold">Chargement...</p>
      ) : courses.length === 0 ? (
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-8 text-center text-slate-400 font-bold">
          {isStaff ? "Aucun cours pour le moment. Cliquez sur « Nouveau cours » pour commencer." : 'Aucun cours disponible pour votre promotion pour le moment.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {courses.map((course) => {
            const promoNames = (linksByCourse[course.id] ?? []).map((id) => promotionsById[id]?.name).filter(Boolean);
            const manageable = canManage(course);
            return (
              <div key={course.id} className="bg-white border-2 border-slate-100 rounded-3xl p-6 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4 gap-2">
                    <span className="text-xs font-bold px-2.5 py-1 bg-medical-50 text-medical-600 rounded-full uppercase truncate">{course.category}</span>
                    <span className="text-xs font-semibold text-slate-400 whitespace-nowrap">{formatDuration(course.duration_minutes)}</span>
                  </div>
                  <h3 className="font-extrabold text-lg text-slate-800 mb-2">{course.title}</h3>
                  {course.description && <p className="text-sm font-medium text-slate-500 mb-3">{course.description}</p>}
                  <p className="text-sm font-medium text-slate-400 mb-4">Par : {course.instructor_name || 'Non renseigné'}</p>
                </div>

                {isStaff && (
                  <div className="space-y-3 border-t border-slate-50 pt-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${course.is_published ? 'bg-green-50 text-green-700 border-green-200' : 'bg-yellow-50 text-yellow-700 border-yellow-200'}`}>
                        {course.is_published ? 'Publié' : 'Brouillon'}
                      </span>
                      {promoNames.map((n) => (
                        <span key={n} className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600">{n}</span>
                      ))}
                    </div>
                    {manageable && (
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={busy} onClick={() => openEdit(course)} className={`${smallBtn} bg-white text-slate-600 border-slate-200 hover:bg-slate-50`}>
                          <FiEdit2 /> Modifier
                        </button>
                        <button type="button" disabled={busy} onClick={() => togglePublish(course)} className={`${smallBtn} bg-white ${course.is_published ? 'text-orange-600 border-orange-200 hover:bg-orange-50' : 'text-green-600 border-green-200 hover:bg-green-50'}`}>
                          {course.is_published ? <><FiEyeOff /> Dépublier</> : <><FiEye /> Publier</>}
                        </button>
                        <button type="button" disabled={busy} onClick={() => removeCourse(course)} className={`${smallBtn} bg-white text-red-600 border-red-200 hover:bg-red-50`}>
                          <FiTrash2 /> Supprimer
                        </button>
                      </div>
                    )}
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