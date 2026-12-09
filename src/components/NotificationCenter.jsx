import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FiBell, FiX } from 'react-icons/fi';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const EVENT_LABELS = { exam: 'Examen', stage: 'Stage', td: 'TD', cours: 'Cours', autre: 'Événement' };

const todayLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
const dayDiff = (iso) => Math.round((new Date(`${iso}T00:00:00`) - new Date(`${todayLocal()}T00:00:00`)) / 86400000);
const eventTime = (iso) => {
  const d = dayDiff(iso);
  if (d <= 0) return "Aujourd'hui";
  if (d === 1) return 'Demain';
  return `Dans ${d} jours`;
};
const agoTime = (iso) => {
  const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
  if (d <= 0) return "Aujourd'hui";
  if (d === 1) return 'Hier';
  return `Il y a ${d} jours`;
};

const seenKey = (uid) => `notif_seen_${uid}`;
const readSeen = (uid) => {
  try {
    return new Set(JSON.parse(localStorage.getItem(seenKey(uid)) ?? '[]'));
  } catch {
    return new Set();
  }
};
const writeSeen = (uid, set) => {
  try {
    localStorage.setItem(seenKey(uid), JSON.stringify([...set].slice(-200)));
  } catch {
    /* stockage indisponible : les notifications resteront "non lues" */
  }
};

export default function NotificationCenter() {
  const { user } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [seen, setSeen] = useState(() => new Set());
  const [highlight, setHighlight] = useState(() => new Set());

  const load = useCallback(async () => {
    if (!user) return;
    const today = todayLocal();
    const list = [];

    const requests = [
      supabase.from('events').select('id, title, event_type, event_date').gte('event_date', today).lte('event_date', addDays(today, 7)).order('event_date').limit(5),
    ];
    if (user.role === 'admin') {
      requests.push(supabase.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending'));
    }
    if (user.role === 'student') {
      requests.push(
        supabase.from('quizzes').select('id, title, created_at').order('created_at', { ascending: false }),
        supabase.from('quiz_attempts').select('quiz_id, finished_at'),
        supabase.from('courses').select('id, title, created_at').gte('created_at', new Date(Date.now() - 14 * 86400000).toISOString()).order('created_at', { ascending: false }).limit(3)
      );
    }
    const results = await Promise.all(requests);
    const [ev] = results;

    if (user.role === 'admin') {
      const pending = results[1].count ?? 0;
      if (pending > 0) {
        list.push({ key: `pending:${pending}`, text: `${pending} compte${pending > 1 ? 's' : ''} en attente de validation`, time: 'À traiter', to: '/admin/users' });
      }
    }
    if (user.role === 'student') {
      const [, qz, at, co] = results;
      const attempts = at.data ?? [];
      const titleById = Object.fromEntries((qz.data ?? []).map((q) => [q.id, q.title]));
      const attempted = new Set(attempts.map((a) => a.quiz_id));
      attempts.filter((a) => !a.finished_at).forEach((a) => {
        if (titleById[a.quiz_id]) list.push({ key: `resume:${a.quiz_id}`, text: `Quiz à reprendre : ${titleById[a.quiz_id]}`, time: 'En cours', to: '/quiz' });
      });
      (qz.data ?? []).filter((q) => !attempted.has(q.id)).slice(0, 3).forEach((q) => {
        list.push({ key: `quiz:${q.id}`, text: `Nouveau quiz disponible : ${q.title}`, time: agoTime(q.created_at), to: '/quiz' });
      });
      (co.data ?? []).forEach((c) => {
        list.push({ key: `course:${c.id}`, text: `Nouveau cours : ${c.title}`, time: agoTime(c.created_at), to: '/library' });
      });
    }
    (ev.data ?? []).forEach((e) => {
      list.push({ key: `event:${e.id}`, text: `${EVENT_LABELS[e.event_type] ?? 'Événement'} : ${e.title}`, time: eventTime(e.event_date), to: null });
    });

    setItems(list.slice(0, 8));
  }, [user]);

  useEffect(() => {
    if (!user) return undefined;
    setSeen(readSeen(user.id));
    load();
    const timer = setInterval(load, 120000);
    return () => clearInterval(timer);
  }, [user, load]);

  const unread = items.filter((n) => !seen.has(n.key)).length;

  const toggle = async () => {
    if (!isOpen) {
      await load();
      setHighlight(new Set(items.filter((n) => !seen.has(n.key)).map((n) => n.key)));
      const next = new Set([...seen, ...items.map((n) => n.key)]);
      setSeen(next);
      writeSeen(user.id, next);
    }
    setIsOpen(!isOpen);
  };

  return (
    <div className="relative z-50">
      <button
        onClick={toggle}
        className="p-3 bg-white border-2 border-slate-200 rounded-2xl relative text-slate-700 hover:bg-slate-50 transition-colors"
        aria-label={unread > 0 ? `Centre de notifications, ${unread} non lue${unread > 1 ? 's' : ''}` : 'Centre de notifications'}
      >
        <FiBell className="text-xl" />
        {unread > 0 && <span className="absolute top-1 right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white" />}
      </button>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 15 }}
            className="absolute right-0 mt-3 w-80 bg-white rounded-3xl border-2 border-slate-100 shadow-xl p-4"
          >
            <div className="flex justify-between items-center mb-4">
              <h4 className="font-bold text-slate-800">Notifications</h4>
              <button onClick={() => setIsOpen(false)} aria-label="Fermer"><FiX /></button>
            </div>
            <div className="space-y-3">
              {items.length === 0 && <p className="text-sm font-semibold text-slate-400">Aucune notification pour le moment.</p>}
              {items.map((n) => {
                const body = (
                  <>
                    <p className="text-sm text-slate-700 font-medium">
                      {highlight.has(n.key) && <span className="mr-2 text-[10px] font-extrabold text-red-500 uppercase">Nouveau</span>}
                      {n.text}
                    </p>
                    <span className="text-xs text-slate-400 mt-1 block">{n.time}</span>
                  </>
                );
                return n.to ? (
                  <Link key={n.key} to={n.to} onClick={() => setIsOpen(false)} className="block p-3 bg-slate-50 rounded-xl border border-slate-100 hover:bg-slate-100 transition-colors">
                    {body}
                  </Link>
                ) : (
                  <div key={n.key} className="p-3 bg-slate-50 rounded-xl border border-slate-100">{body}</div>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}