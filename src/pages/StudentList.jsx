import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiSearch, FiSliders, FiMail, FiPhone, FiEdit2, FiRefreshCw } from 'react-icons/fi';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const initials = (name) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || '?';

const dbMessage = (error) => {
  if (!error) return '';
  if (error.code === '23505') return 'Ce matricule est déjà attribué à un autre compte.';
  if (error.code === '23514') return 'Valeur invalide : le matricule fait 30 caractères maximum, le téléphone 30, le nom 120.';
  if (error.code === '42501') return 'Action refusée : réservée aux administrateurs.';
  if (error.code === 'P0002') return 'Compte introuvable.';
  return `Erreur : ${error.message}`;
};

export default function StudentList() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';

  const [students, setStudents] = useState([]);
  const [enrollments, setEnrollments] = useState([]);
  const [promotions, setPromotions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [search, setSearch] = useState('');
  const [filterPromo, setFilterPromo] = useState('All');
  const [edit, setEdit] = useState(null);
  const [editError, setEditError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const [s, e, p] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, email, phone, matricule, avatar')
        .eq('role', 'student')
        .eq('status', 'active')
        .order('full_name'),
      supabase.from('enrollments').select('student_id, promotion_id').eq('is_current', true),
      supabase.from('promotions').select('id, name, academic_year').order('academic_year', { ascending: false }).order('name'),
    ]);
    if (s.error || e.error || p.error) {
      setLoadError("Impossible de charger l'annuaire. Vérifiez votre connexion puis réessayez.");
    } else {
      setStudents(s.data ?? []);
      setEnrollments(e.data ?? []);
      setPromotions(p.data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const promotionsById = useMemo(() => Object.fromEntries(promotions.map((x) => [x.id, x])), [promotions]);
  const promoOfStudent = useMemo(() => Object.fromEntries(enrollments.map((x) => [x.student_id, x.promotion_id])), [enrollments]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      const name = (s.full_name?.trim() || s.email || '').toLowerCase();
      const matchesSearch = !q || name.includes(q) || (s.email ?? '').toLowerCase().includes(q) || (s.matricule ?? '').toLowerCase().includes(q);
      const promoId = promoOfStudent[s.id] ?? null;
      const matchesPromo = filterPromo === 'All' || (filterPromo === 'none' ? promoId === null : promoId === filterPromo);
      return matchesSearch && matchesPromo;
    });
  }, [students, search, filterPromo, promoOfStudent]);

  const openEdit = (s) => {
    setEdit({ id: s.id, label: s.full_name?.trim() || s.email, fullName: s.full_name ?? '', phone: s.phone ?? '', matricule: s.matricule ?? '' });
    setEditError('');
    setNotice('');
  };

  const submitEdit = async (e) => {
    e.preventDefault();
    if (!edit.fullName.trim()) return setEditError('Saisissez le nom complet.');
    setBusy(true);
    setEditError('');
    const { error } = await supabase.rpc('admin_update_profile', {
      target_user: edit.id,
      new_full_name: edit.fullName,
      new_phone: edit.phone,
      new_matricule: edit.matricule,
    });
    if (error) {
      setEditError(dbMessage(error));
    } else {
      setNotice(`Fiche de « ${edit.fullName.trim()} » mise à jour.`);
      setEdit(null);
      await load();
    }
    setBusy(false);
  };

  const inputClass = 'w-full p-3 bg-slate-50 border-2 border-slate-200 rounded-xl focus:border-medical-500 outline-none text-sm font-semibold';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800">Annuaire des Étudiants</h1>
          <p className="text-slate-500 font-medium">
            {isAdmin ? 'Liste complète des promotions infirmières.' : 'Les étudiants de vos promotions.'}
            {!loading && <span className="ml-2 text-slate-400">({filtered.length} étudiant{filtered.length > 1 ? 's' : ''})</span>}
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="duo-btn-secondary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
          <FiRefreshCw className={loading ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {/* Filters bar */}
      <div className="flex flex-col sm:flex-row gap-4 items-center bg-white border-2 border-slate-100 p-4 rounded-2xl shadow-sm">
        <div className="relative flex-1 w-full">
          <FiSearch className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-lg" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par nom, e-mail ou matricule..."
            className="w-full bg-slate-50 border-2 border-slate-200 rounded-xl py-3 pl-12 pr-4 text-slate-700 outline-none focus:border-medical-500 transition-colors"
          />
        </div>
        <div className="flex items-center space-x-2 w-full sm:w-auto">
          <FiSliders className="text-slate-400 hidden sm:block" />
          <select
            value={filterPromo}
            onChange={(e) => setFilterPromo(e.target.value)}
            className="w-full sm:w-auto bg-slate-50 border-2 border-slate-200 rounded-xl py-3 px-4 font-bold text-slate-700 outline-none"
          >
            <option value="All">Toutes les promos</option>
            {promotions.map((p) => (
              <option key={p.id} value={p.id}>{p.name} ({p.academic_year})</option>
            ))}
            {isAdmin && <option value="none">Sans promotion</option>}
          </select>
        </div>
      </div>

      {notice && <div role="status" className="p-3 rounded-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold">{notice}</div>}
      {loadError && <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{loadError}</div>}

      {edit && (
        <form onSubmit={submitEdit} className="bg-white border-2 border-medical-500/30 rounded-3xl p-5 space-y-4 shadow-sm">
          <h2 className="font-extrabold text-lg text-slate-800">Fiche de {edit.label}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="e-name" className="block text-xs font-bold text-slate-500 mb-1">Nom complet</label>
              <input id="e-name" className={inputClass} value={edit.fullName} onChange={(e) => setEdit({ ...edit, fullName: e.target.value })} maxLength={120} />
            </div>
            <div>
              <label htmlFor="e-matricule" className="block text-xs font-bold text-slate-500 mb-1">Matricule</label>
              <input id="e-matricule" className={inputClass} value={edit.matricule} onChange={(e) => setEdit({ ...edit, matricule: e.target.value })} maxLength={30} placeholder="IFSI-2026-001" />
            </div>
            <div>
              <label htmlFor="e-phone" className="block text-xs font-bold text-slate-500 mb-1">Téléphone</label>
              <input id="e-phone" className={inputClass} value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} maxLength={30} />
            </div>
          </div>
          {editError && <div role="alert" className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{editError}</div>}
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="duo-btn-primary text-sm disabled:opacity-60">Enregistrer</button>
            <button type="button" onClick={() => setEdit(null)} className="duo-btn-secondary text-sm">Annuler</button>
          </div>
        </form>
      )}

      {/* Student Cards Grid */}
      {loading && students.length === 0 ? (
        <p className="text-slate-400 font-bold">Chargement...</p>
      ) : filtered.length === 0 ? (
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-8 text-center text-slate-400 font-bold">
          {students.length === 0
            ? isAdmin
              ? 'Aucun étudiant actif pour le moment.'
              : "Aucun étudiant dans vos promotions pour le moment."
            : 'Aucun étudiant ne correspond à votre recherche.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filtered.map((student) => {
            const promo = promotionsById[promoOfStudent[student.id]];
            const displayName = student.full_name?.trim() || student.email;
            return (
              <div key={student.id} className="bg-white border-2 border-slate-100 rounded-3xl p-6 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center space-x-4 mb-4">
                    <div className="w-16 h-16 bg-slate-50 border border-slate-100 rounded-2xl flex items-center justify-center text-3xl shadow-inner shrink-0">
                      {student.avatar || <span className="text-xl font-black text-medical-600">{initials(displayName)}</span>}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="font-extrabold text-lg text-slate-800 truncate">{displayName}</h3>
                      <p className="text-xs font-mono text-slate-400">{student.matricule || 'Matricule non renseigné'}</p>
                      <span className="inline-block mt-1 text-[11px] font-extrabold bg-medical-50 text-medical-600 px-2.5 py-0.5 rounded-full">
                        {promo ? promo.name : 'Sans promotion'}
                      </span>
                    </div>
                    {isAdmin && (
                      <button type="button" onClick={() => openEdit(student)} aria-label={`Modifier la fiche de ${displayName}`} className="text-slate-400 hover:text-medical-600 self-start">
                        <FiEdit2 />
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-slate-50 py-3 mt-3 text-sm text-slate-600 font-medium">
                    <div className="flex items-center gap-2 min-w-0"><FiMail className="text-slate-400 shrink-0" /> <span className="truncate">{student.email}</span></div>
                    <div className="flex items-center gap-2"><FiPhone className="text-slate-400 shrink-0" /> {student.phone || 'Téléphone non renseigné'}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}