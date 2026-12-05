import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

const AuthContext = createContext(null);

const PROFILE_COLUMNS = 'id, email, full_name, phone, avatar, matricule, role, status';

async function fetchProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', userId)
    .maybeSingle();
  if (error) return { data: null, error: error.message };
  if (!data) return { data: null, error: 'Profil introuvable' };
  return { data, error: null };
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [profileError, setProfileError] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);

  // 1. Session Supabase (restauration au demarrage + ecoute des changements)
  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session ?? null);
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession ?? null);
      setAuthLoading(false);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // 2. Profil (role + statut) : toujours lu depuis la base, jamais depuis le navigateur
  const userId = session?.user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      setProfile(null);
      setProfileError(null);
      return undefined;
    }
    let cancelled = false;
    setProfile(null);
    setProfileError(null);
    fetchProfile(userId).then(({ data, error }) => {
      if (cancelled) return;
      setProfile(data);
      setProfileError(error);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const refreshProfile = useCallback(async () => {
    if (!userId) return;
    const { data, error } = await fetchProfile(userId);
    setProfile(data);
    setProfileError(error);
  }, [userId]);

  const signIn = useCallback(
    (email, password) => supabase.auth.signInWithPassword({ email, password }),
    []
  );

  const signUp = useCallback(
    (email, password, fullName) =>
      supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } }),
    []
  );

  const logout = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const user = useMemo(
    () => (profile ? { ...profile, name: profile.full_name?.trim() || profile.email } : null),
    [profile]
  );

  // Tant que la session ou le profil se charge, on n'affiche ni l'app ni la page de connexion
  const loading = authLoading || (!!userId && profile === null && profileError === null);

  const value = useMemo(
    () => ({ session, user, loading, profileError, signIn, signUp, logout, refreshProfile }),
    [session, user, loading, profileError, signIn, signUp, logout, refreshProfile]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => useContext(AuthContext);