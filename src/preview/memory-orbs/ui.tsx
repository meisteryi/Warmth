'use client';

import React from 'react';

export function Row({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-1.5">{children}</div>;
}

export function Chip({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={`px-2.5 py-1 rounded-full border text-[11px] transition-colors ${on ? 'bg-[#6B1724] border-[#6B1724] text-amber-50' : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-50'}`}
    >
      {children}
    </button>
  );
}
