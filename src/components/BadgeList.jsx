import React from 'react';

export default function BadgeList({ badges = [] }) {
  if (badges.length === 0) {
    return <p className="text-sm font-semibold text-slate-400">Aucun badge à afficher pour le moment.</p>;
  }
  return (
    <div className="grid grid-cols-2 gap-4">
      {badges.map((b) => (
        <div
          key={b.code}
          title={b.description}
          className={`flex flex-col items-center p-4 border-2 rounded-2xl text-center transition-all ${
            b.earned ? 'text-yellow-600 bg-yellow-50 border-yellow-200' : 'text-slate-400 bg-slate-50 border-slate-100 grayscale opacity-70'
          }`}
        >
          <span className="text-3xl mb-2" aria-hidden="true">{b.earned ? b.emoji : '🔒'}</span>
          <span className="text-xs font-bold">{b.name}</span>
          <span className="text-[10px] font-semibold mt-1 opacity-80">{b.description}</span>
        </div>
      ))}
    </div>
  );
}