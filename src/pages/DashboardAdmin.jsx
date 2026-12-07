import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiUsers, FiBookOpen, FiActivity, FiCheckSquare, FiPlus, FiTrash2, FiRefreshCw } from 'react-icons/fi';
import CardStat from '../components/CardStat';
import { supabase } from '../lib/supabase';

const EVENT_TYPES = {
  exam: { label: 'Examen', color: 'bg-red-100 text-red-700 border-red-300' },
  stage: { label: 'Stage', color: 'bg-purple-100 text-purple-700 border-purple-300' },
  td: { label: 'TD', color: 'bg-blue-100 text-blue-700 border-blue-300' },
  cours: { label: 'Cours', color: 'bg-green-100 text-green-700 border-green-300' },
  autre: { label: 'Autre', color: 'bg-slate-100 text-slate-700 border-slate-300' },
};

const todayLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const formatDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const percent = (part, total) => (total > 0 ? Math.round((part / total) * 100) : null);

export default function DashboardAdmin() {
  const [stats, setStats] = useState(null);
  const [events, setEvents] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [actionError, setActionError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const today = todayLocal();
    const head = (table) => supabase.from(table).select('id', { count: 'exact', head: true });
    const [students, enrolled, courses, published, exams, pending, present, late, absent, ev, promos] = await Promise.all([
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'student').eq('status', 'active'),
      head('enrollments').eq('is_current', true),
      head('courses'),
      head('courses').eq('is_published', true),
      head('events').eq('event_type', 'exam').gte('event_date', today),
      supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('attendance_records').select('session_id', { count: 'exact', head: true }).eq('status', 'present'),
      supabase.from('attendance_records').select('session_id', { count: 'exact', head: true }).eq('status', 'late'),
      supabase.from('attendance_records').select('session_id', { count: 'exact', head: true }).eq('status', 'absent'),
      supabase.from('events').select('id, title, event_type, event_date, promotion_id').gte('event_date', today).order('event_date').limit(8),
      supabase.from('promotions').select('id, name, academic_year, is_active').order('academic_year', { ascending: false }).order('name'),
    ]);
    const failed = [students, enrolled, courses, published, exams, pending, present, late, absent, ev, promos].some((r) => r.error);
    if (failed) {
      setLoadError('Impossible de charger les statistiques. Vérifiez votre connexion puis réessayez.');
    } else {
      setStats({
        students: students.count ?? 0,
        enrolled: enrolled.count ?? 0,
        courses: courses.count ?? 0,
        published: published.count ?? 0,
        exams: exams.count ?? 0,
        pending: pending.count ?? 0,
        attendance: percent((present.count ?? 0) + (late.count ?? 0), (present.count ?? 0) + (late.count ?? 0) + (absent.count ?? 0)),
      });
      setEvents(ev.data ?? []);
      setPromotions(promos.data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const promoName = (id) => promotions.find((p) => p.id === id)?.name ?? '';

  const openForm = () => {
    setForm({ promotionId: promotions.find((p) => p.is_active)?.id ?? '', title: '', type: 'exam', date: todayLocal() });
    setFormError('');
  };

  const submitForm = async (e) => {
    e.preventDefault();
    const title = form.title.trim();
    if (!form.promotionId) return setFormError('Choisissez une promotion.');
    if (!title) return setFormError("Saisissez l'intitulé de l'événement.");
    if (title.length > 200) return setFormError("L'intitulé est trop long (200 caractères maximum).");
    if (!form.date) return setFormError('Choisissez une date.');
    setBusy(true);
    setFormError('');
    setActionError('');
    setNotice('');
    const { error } = await supabase.from('events').insert({ promotion_id: form.promotionId, title, event_type: form.type, event_date: form.date });
    if (error) {
      setFormError(error.code === '42501' ? 'Action refusée : droits insuffisants.' : `Erreur : ${error.message}`);
    } else {
      setNotice(`Événement « ${title} » ajouté au planning.`);
      setForm(null);
      await load();
    }
    setBusy(false);
  };

  const removeEvent = async (event) => {
    if (!window.confirm(`Supprimer l'événement « ${event.title} » ?`)) return;
    setBusy(true);
    setActionError('');
    setNotice('');
    const { data, error } = await supabase.from('events').delete().eq('id', event.id).select('id');
    if (error || !data?.length) {
      setActionError(error ? `Erreur : ${error.message}` : 'Suppression refusée.');
    } else {
      setNotice('Événement supprimé.');
      await load();
    }
    setBusy(false);
  };

  const inputClass = 'w-full bg-slate-50 border-2 border-slate-200 rounded-xl py-2.5 px-3 text-sm font-bold text-slate-700 outline-none focus:border-medical-500';
  const enrolledPct = stats ? percent(stats.enrolled, stats.students) : null;
  const publishedPct = stats ? percent(stats.published, stats.courses) : null;
  const bar = (value, color) => (
    <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
      <div className={`${color} h-full`} style={{ width: `${value ?? 0}%` }} />
    </div>
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800">Tableau de bord Admin</h1>
          <p className="text-slate-500 font-medium">Vue d'ensemble de l'institut de formation infirmière.</p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="duo-btn-secondary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
          <FiRefreshCw className={loading ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {loadError && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{loadError}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
        <CardStat title="Étudiants Actifs" value={stats ? String(stats.students) : '...'} icon={FiUsers} colorClass="bg-blue-50 text-blue-500" delay={0.1} />
        <CardStat title="Cours en Ligne" value={stats ? String(stats.published) : '...'} icon={FiBookOpen} colorClass="bg-green-50 text-green-500" delay={0.2} />
        <CardStat title="Examens Planifiés" value={stats ? String(stats.exams) : '...'} icon={FiCheckSquare} colorClass="bg-red-50 text-red-500" delay={0.3} />
        <CardStat title="Taux de Présence" value={stats ? (stats.attendance === null ? '—' : `${stats.attendance}%`) : '...'} icon={FiActivity} colorClass="bg-purple-50 text-purple-500" delay={0.4} />
      </div>

      {actionError && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{actionError}</div>}
      {notice && <div role="status" className="p-3 rounded-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold">{notice}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-6 lg:col-span-2">
          <div className="flex items-center justify-between mb-4 gap-3">
            <h3 className="text-xl font-extrabold text-slate-800">Planning Académique à Venir</h3>
            <button type="button" onClick={openForm} disabled={promotions.length === 0} className="duo-btn-primary text-sm py-2 px-4 flex items-center gap-2 disabled:opacity-50">
              <FiPlus /> Ajouter
            </button>
          </div>

          {form && (
            <form onSubmit={submitForm} className="mb-5 p-4 border-2 border-medical-500/30 rounded-2xl space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="ev-promo" className="block text-xs font-bold text-slate-500 mb-1">Promotion</label>
                  <select id="ev-promo" className={inputClass} value={form.promotionId} onChange={(e) => setForm({ ...form, promotionId: e.target.value })}>
                    <option value="">Choisir...</option>
                    {promotions.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.academic_year})</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="ev-type" className="block text-xs font-bold text-slate-500 mb-1">Type</label>
                  <select id="ev-type" className={inputClass} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
                    {Object.entries(EVENT_TYPES).map(([key, t]) => <option key={key} value={key}>{t.label}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="ev-title" className="block text-xs font-bold text-slate-500 mb-1">Intitulé</label>
                  <input id="ev-title" className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={200} placeholder="Examen Pharmacologie" />
                </div>
                <div>
                  <label htmlFor="ev-date" className="block text-xs font-bold text-slate-500 mb-1">Date</label>
                  <input id="ev-date" type="date" className={inputClass} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
                </div>
              </div>
              {formError && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{formError}</div>}
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className="duo-btn-primary text-sm disabled:opacity-60">Ajouter au planning</button>
                <button type="button" onClick={() => setForm(null)} className="duo-btn-secondary text-sm">Annuler</button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {!loading && events.length === 0 && <p className="text-slate-400 font-bold">Aucun événement à venir. Utilisez « Ajouter » pour planifier un examen, un stage ou un TD.</p>}
            {events.map((event) => {
              const type = EVENT_TYPES[event.event_type] ?? EVENT_TYPES.autre;
              return (
                <div key={event.id} className={`p-4 rounded-2xl border-2 flex justify-between items-center gap-3 ${type.color}`}>
                  <div className="min-w-0">
                    <h4 className="font-bold truncate">{event.title}</h4>
                    <p className="text-xs opacity-70">{type.label} · {promoName(event.promotion_id)}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-bold text-sm">{formatDate(event.event_date)}</span>
                    <button type="button" disabled={busy} onClick={() => removeEvent(event)} aria-label={`Supprimer ${event.title}`} className="opacity-60 hover:opacity-100 disabled:opacity-30">
                      <FiTrash2 />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border-2 border-slate-100 rounded-3xl p-6">
          <h3 className="text-xl font-extrabold text-slate-800 mb-4">Statistiques Globales</h3>
          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-sm font-bold mb-1">
                <span>Étudiants inscrits en promotion</span>
                <span className="text-blue-600">{enrolledPct === null ? '—' : `${enrolledPct}%`}</span>
              </div>
              {bar(enrolledPct, 'bg-blue-500')}
            </div>
            <div>
              <div className="flex justify-between text-sm font-bold mb-1">
                <span>Cours publiés</span>
                <span className="text-green-600">{publishedPct === null ? '—' : `${publishedPct}%`}</span>
              </div>
              {bar(publishedPct, 'bg-green-500')}
            </div>
            <div className="pt-2 border-t border-slate-100">
              <div className="flex justify-between items-center text-sm font-bold">
                <span>Comptes en attente de validation</span>
                <span className={stats?.pending ? 'text-orange-600' : 'text-slate-400'}>{stats ? stats.pending : '...'}</span>
              </div>
              {stats?.pending > 0 && (
                <Link to="/admin/users" className="inline-block mt-2 text-xs font-extrabold text-medical-600 hover:underline">Valider les comptes →</Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}