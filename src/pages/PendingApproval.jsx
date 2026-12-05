import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import FullScreenLoader from '../components/FullScreenLoader';

export default function PendingApproval() {
  const { session, user, loading, profileError, refreshProfile, logout } = useAuth();
  const [checking, setChecking] = useState(false);

  if (loading) return <FullScreenLoader />;
  if (!session) return <Navigate to="/login" replace />;
  if (user && user.status === 'active') return <Navigate to={`/dashboard/${user.role}`} replace />;

  let content;
  if (!user || profileError) {
    content = {
      icon: '⚠️',
      title: 'Profil indisponible',
      text: "Impossible de charger votre profil pour le moment. Vérifiez votre connexion puis réessayez.",
    };
  } else if (user.status === 'rejected') {
    content = {
      icon: '⛔',
      title: 'Inscription refusée',
      text: "Votre demande d'accès n'a pas été acceptée. Contactez l'administration de l'institut.",
    };
  } else if (user.status === 'suspended') {
    content = {
      icon: '🔒',
      title: 'Compte suspendu',
      text: "L'accès à votre compte est suspendu. Contactez l'administration de l'institut.",
    };
  } else {
    content = {
      icon: '⏳',
      title: 'Compte en attente de validation',
      text: "Votre inscription a bien été enregistrée. Un administrateur doit valider votre compte avant que vous puissiez accéder à l'application.",
    };
  }

  const handleCheck = async () => {
    setChecking(true);
    await refreshProfile();
    setChecking(false);
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md bg-white rounded-3xl border-2 border-slate-100 shadow-xl p-8 text-center space-y-5"
      >
        <div className="text-5xl">{content.icon}</div>
        <h1 className="text-2xl font-extrabold text-slate-800 tracking-tight">{content.title}</h1>
        <p className="text-slate-500 font-medium">{content.text}</p>
        {user?.email && <p className="text-xs font-mono text-slate-400">{user.email}</p>}
        <div className="space-y-3 pt-2">
          <button type="button" onClick={handleCheck} disabled={checking} className="w-full duo-btn-primary disabled:opacity-60">
            {checking ? 'Vérification...' : 'Vérifier mon statut'}
          </button>
          <button type="button" onClick={logout} className="w-full duo-btn-secondary">
            Se déconnecter
          </button>
        </div>
      </motion.div>
    </div>
  );
}