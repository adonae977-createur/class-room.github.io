import React from 'react';

export default function FullScreenLoader() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center" role="status" aria-label="Chargement">
      <div className="w-12 h-12 rounded-full border-4 border-slate-200 border-t-medical-500 animate-spin" />
    </div>
  );
}