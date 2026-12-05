import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FiRefreshCw, FiCheck, FiX, FiPauseCircle, FiRotateCcw } from 'react-icons/fi';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const ROLE_LABELS = { admin: 'Administrateur', teacher: 'Formateur', student: 'Étudiant' };
const STATUS_LABELS = { pending: 'En attente', active: 'Actif', suspended: 'Suspendu', rejected: 'Refusé' };
const STATUS_STYLES = {
  pending: 'bg-yellow-50 text-yellow-700 border-yellow-200',
  active: 'bg-green-50 text-green-700 border-green-200',
  suspended: 'bg-orange-50 text-orange-700 border-orange-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
};
const FILTERS = [
  { key: 'pending', label: 'En attente' },
  { key: 'active', label: 'Actifs' },
  { key: 'closed', label: 'Refusés / suspendus' },
  { key: 'all', label: 'Tous' },
];

const matchesFilter = (row, key) => {
  if (key === 'all') return true;
  if (key === 'closed') return row.status === 'suspended' || row.status === 'rejected';
  return row.status === key;
};

const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '-');

export default function AdminUsers() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [filter, setFilter] = useState('pending');
  const [roleChoice, setRoleChoice] = useState({});
  const [busyId, setBusyId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name, phone, role, status, created_at, approved_at')
      .order('created_at', { ascending: false });
    if (error) {
      setLoadError('Impossible de charger les comptes. Vérifiez votre connexion puis réessayez.');
    } else {
      setRows(data ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.key, rows.filter((r) => matchesFilter(r, f.key)).length])),
    [rows]
  );
  const visible = useMemo(() => rows.filter((r) => matchesFilter(r, filter)), [rows, filter]);

  const displayName = (row) => row.full_name?.trim() || row.email;

  const applyAccess = async (row, newStatus) => {
    const newRole = roleChoice[row.id] ?? row.role;
    const name = displayName(row);

    if (newStatus === 'active' && newRole === 'admin') {
      if (!window.confirm(`Donner le rôle Administrateur à ${name} ? Cette personne aura un accès complet.`)) return;
    }
    if (newStatus === 'rejected' && !window.confirm(`Refuser l'inscription de ${name} ?`)) return;
    if (newStatus === 'suspended' && !window.confirm(`Suspendre le compte de ${name} ?`)) return;

    setBusyId(row.id);
    setActionError('');
    setNotice('');
    const { error } = await supabase.rpc('admin_set_user_access', {
      target_user: row.id,
      new_role: newRole,
      new_status: newStatus,
    });
    if (error) {
      setActionError(`Action impossible pour ${name} : ${error.message}`);
    } else {
      setRows((prev) =>
        prev.map((r) => (r.id === row.id ? { ...r, role: newRole, status: newStatus, approved_at: new Date().toISOString() } : r))
      );
      setRoleChoice((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      setNotice(`${name} : ${STATUS_LABELS[newStatus]} (${ROLE_LABELS[newRole]}).`);
    }
    setBusyId(null);
  };

  const btn = 'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold border transition-all disabled:opacity-50';

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-slate-800">Gestion des comptes</h1>
          <p className="text-slate-500 font-medium">Validez les inscriptions et attribuez les rôles.</p>
        </div>
        <button type="button" onClick={load} disabled={loading} className="duo-btn-secondary flex items-center justify-center gap-2 text-sm disabled:opacity-60">
          <FiRefreshCw className={loading ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={`px-4 py-2 rounded-2xl text-sm font-extrabold border-2 transition-all ${
              filter === f.key
                ? 'bg-medical-50 text-medical-600 border-medical-500/30'
                : 'bg-white text-slate-500 border-slate-100 hover:bg-slate-50'
            }`}
          >
            {f.label} <span className="ml-1 text-xs opacity-70">({counts[f.key]})</span>
          </button>
        ))}
      </div>

      {actionError && (
        <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{actionError}</div>
      )}
      {notice && (
        <div role="status" className="p-3 rounded-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold">{notice}</div>
      )}
      {loadError && (
        <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">{loadError}</div>
      )}

      {loading && rows.length === 0 ? (
        <p className="text-slate-400 font-bold">Chargement...</p>
      ) : visible.length === 0 ? (
        <div className="bg-white border-2 border-slate-100 rounded-3xl p-8 text-center text-slate-400 font-bold">
          Aucun compte dans cette catégorie.
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((row) => {
            const isSelf = row.id === user?.id;
            const busy = busyId === row.id;
            const chosenRole = roleChoice[row.id] ?? row.role;
            const roleChanged = chosenRole !== row.role;
            return (
              <div key={row.id} className="bg-white border-2 border-slate-100 rounded-3xl p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-extrabold text-lg text-slate-800 truncate">{displayName(row)}</h3>
                    <span className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${STATUS_STYLES[row.status]}`}>
                      {STATUS_LABELS[row.status]}
                    </span>
                    {isSelf && <span className="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-medical-50 text-medical-600">Vous</span>}
                  </div>
                  <p className="text-sm font-medium text-slate-500 truncate">{row.email}</p>
                  <p className="text-xs font-semibold text-slate-400 mt-1">
                    Inscrit le {formatDate(row.created_at)} · Rôle actuel : {ROLE_LABELS[row.role]}
                  </p>
                </div>

                {!isSelf && (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <select
                      value={chosenRole}
                      disabled={busy}
                      onChange={(e) => setRoleChoice((prev) => ({ ...prev, [row.id]: e.target.value }))}
                      aria-label={`Rôle de ${displayName(row)}`}
                      className="bg-slate-50 border-2 border-slate-200 rounded-xl py-2 px-3 text-sm font-bold text-slate-700 outline-none"
                    >
                      <option value="student">Étudiant</option>
                      <option value="teacher">Formateur</option>
                      <option value="admin">Administrateur</option>
                    </select>

                    <div className="flex flex-wrap gap-2">
                      {(row.status === 'pending' || row.status === 'rejected') && (
                        <button type="button" disabled={busy} onClick={() => applyAccess(row, 'active')} className={`${btn} bg-green-500 text-white border-green-500 hover:bg-green-600`}>
                          <FiCheck /> {row.status === 'pending' ? 'Valider' : 'Accepter'}
                        </button>
                      )}
                      {row.status === 'pending' && (
                        <button type="button" disabled={busy} onClick={() => applyAccess(row, 'rejected')} className={`${btn} bg-white text-red-600 border-red-200 hover:bg-red-50`}>
                          <FiX /> Refuser
                        </button>
                      )}
                      {row.status === 'active' && roleChanged && (
                        <button type="button" disabled={busy} onClick={() => applyAccess(row, 'active')} className={`${btn} bg-medical-500 text-white border-medical-500 hover:bg-medical-600`}>
                          <FiCheck /> Appliquer le rôle
                        </button>
                      )}
                      {row.status === 'active' && (
                        <button type="button" disabled={busy} onClick={() => applyAccess(row, 'suspended')} className={`${btn} bg-white text-orange-600 border-orange-200 hover:bg-orange-50`}>
                          <FiPauseCircle /> Suspendre
                        </button>
                      )}
                      {row.status === 'suspended' && (
                        <button type="button" disabled={busy} onClick={() => applyAccess(row, 'active')} className={`${btn} bg-green-500 text-white border-green-500 hover:bg-green-600`}>
                          <FiRotateCcw /> Réactiver
                        </button>
                      )}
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