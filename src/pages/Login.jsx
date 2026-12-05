import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useAuth } from '../context/AuthContext';

const translateError = (error) => {
  const msg = (error?.message || '').toLowerCase();
  if (msg.includes('invalid login credentials')) return 'E-mail ou mot de passe incorrect.';
  if (msg.includes('email not confirmed')) return "Confirmez d'abord votre adresse e-mail (lien reçu par e-mail).";
  if (msg.includes('rate limit') || error?.status === 429) return 'Trop de tentatives. Réessayez dans quelques minutes.';
  if (msg.includes('already registered')) return 'Un compte existe déjà avec cet e-mail.';
  if (msg.includes('password')) return 'Mot de passe refusé : utilisez au moins 8 caractères.';
  return 'Une erreur est survenue. Réessayez.';
};

export default function Login() {
  const { session, user, loading, signIn, signUp } = useAuth();
  const [mode, setMode] = useState('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  if (!loading && session) {
    const target = user && user.status === 'active' ? `/dashboard/${user.role}` : '/en-attente';
    return <Navigate to={target} replace />;
  }

  const switchMode = (next) => {
    setMode(next);
    setError('');
    setInfo('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setInfo('');

    if (mode === 'signup') {
      if (fullName.trim().length < 3) {
        setError('Saisissez votre nom complet.');
        return;
      }
      if (password.length < 8) {
        setError('Le mot de passe doit contenir au moins 8 caractères.');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'login') {
        const { error: err } = await signIn(email.trim(), password);
        if (err) setError(translateError(err));
      } else {
        const { data, error: err } = await signUp(email.trim(), password, fullName.trim());
        if (err) {
          setError(translateError(err));
        } else if (!data.session) {
          setInfo("Compte créé. Confirmez votre adresse e-mail grâce au lien reçu, puis attendez la validation de l'administration.");
          setMode('login');
          setPassword('');
        }
      }
    } catch {
      setError('Connexion impossible. Vérifiez votre réseau.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full p-4 bg-slate-50 border-2 border-slate-200 rounded-2xl focus:border-medical-500 outline-none transition-all';
  const tabClass = (active) =>
    `flex-1 py-2.5 rounded-xl text-sm font-extrabold transition-all ${
      active ? 'bg-white text-medical-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'
    }`;

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md bg-white rounded-3xl border-2 border-slate-100 shadow-xl p-8"
      >
        <div className="text-center mb-6">
          <div className="w-16 h-16 bg-medical-500 rounded-2xl mx-auto flex items-center justify-center text-white text-3xl font-black shadow-lg mb-4">🩺</div>
          <h1 className="text-3xl font-extrabold text-slate-800 tracking-tight">InfiniCare Studio</h1>
          <p className="text-slate-500 font-medium mt-1">Gestion de classe &amp; Apprentissage Gamifié</p>
        </div>

        <div className="flex gap-1 p-1 bg-slate-100 rounded-2xl mb-6">
          <button type="button" onClick={() => switchMode('login')} className={tabClass(mode === 'login')}>
            Connexion
          </button>
          <button type="button" onClick={() => switchMode('signup')} className={tabClass(mode === 'signup')}>
            Inscription
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {mode === 'signup' && (
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2" htmlFor="fullName">Nom complet</label>
              <input
                id="fullName"
                type="text"
                required
                autoComplete="name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Prénom et nom"
                className={inputClass}
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2" htmlFor="email">Identifiant / Email</label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="votre.nom@exemple.com"
              className={inputClass}
            />
          </div>

          <div>
            <label className="block text-sm font-bold text-slate-700 mb-2" htmlFor="password">Mot de passe</label>
            <input
              id="password"
              type="password"
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className={inputClass}
            />
            {mode === 'signup' && <p className="text-xs text-slate-400 font-medium mt-2">8 caractères minimum.</p>}
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-sm font-bold">
              {error}
            </div>
          )}
          {info && (
            <div role="status" className="p-3 rounded-2xl bg-green-50 border border-green-200 text-green-700 text-sm font-bold">
              {info}
            </div>
          )}

          <button type="submit" disabled={submitting} className="w-full duo-btn-primary mt-2 disabled:opacity-60">
            {submitting ? 'Veuillez patienter...' : mode === 'login' ? 'Se connecter' : "S'inscrire"}
          </button>

          {mode === 'signup' && (
            <p className="text-xs text-slate-400 font-medium text-center">
              Après inscription, votre compte doit être validé par un administrateur avant tout accès.
            </p>
          )}
        </form>
      </motion.div>
    </div>
  );
}