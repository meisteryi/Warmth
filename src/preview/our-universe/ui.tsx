'use client';
/**
 * 우리의 우주 프리뷰 — 공용 UI 조각 (따뜻한 온기 톤 + 절제된 SF 디테일)
 */
import type { CSSProperties, ReactNode } from 'react';

export const T = {
  bg: '#0d0c0b',
  panel: 'rgba(24,21,19,0.78)',
  panelSolid: '#1a1715',
  edge: 'rgba(255,232,205,0.14)',
  text: '#f4efe6',
  dim: 'rgba(244,239,230,0.6)',
  faint: 'rgba(244,239,230,0.38)',
  amber: '#e8b27e',
  rose: '#d9a38f',
  ok: '#a6e8bf',
  cool: '#9fd3ff',
  font: '"Pretendard", "Apple SD Gothic Neo", system-ui, sans-serif',
  serif: '"Noto Serif KR", "Apple SD Gothic Neo", serif',
};

export function Panel({ children, style, className }: { children: ReactNode; style?: CSSProperties; className?: string }) {
  return (
    <div
      className={className}
      style={{
        background: T.panel,
        border: `1px solid ${T.edge}`,
        borderRadius: 20,
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        color: T.text,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function Btn({
  children, onClick, kind = 'ghost', disabled, style, small, ariaLabel,
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: 'primary' | 'ghost' | 'soft' | 'danger';
  disabled?: boolean;
  style?: CSSProperties;
  small?: boolean;
  ariaLabel?: string;
}) {
  const bg = kind === 'primary' ? 'linear-gradient(180deg,#f0c896,#d8a272)' : kind === 'soft' ? 'rgba(255,240,220,0.1)' : kind === 'danger' ? 'rgba(255,120,100,0.16)' : 'transparent';
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      style={{
        minHeight: small ? 40 : 46,
        padding: small ? '6px 12px' : '10px 18px',
        borderRadius: small ? 12 : 16,
        border: kind === 'ghost' ? `1px solid ${T.edge}` : 'none',
        background: bg,
        color: kind === 'primary' ? '#2c2018' : T.text,
        fontWeight: kind === 'primary' ? 700 : 600,
        fontSize: small ? 13 : 15,
        fontFamily: T.font,
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'default' : 'pointer',
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent',
        boxShadow: kind === 'primary' ? '0 6px 24px rgba(232,178,126,0.25)' : 'none',
        ...style,
      }}
    >
      {children}
    </button>
  );
}

export function Chip({ active, children, onClick, disabled, ariaLabel }: { active?: boolean; children: ReactNode; onClick?: () => void; disabled?: boolean; ariaLabel?: string }) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      style={{
        flex: '0 0 auto',
        minHeight: 40,
        padding: '6px 13px',
        whiteSpace: 'nowrap',
        borderRadius: 999,
        border: `1px solid ${active ? T.amber : T.edge}`,
        background: active ? 'rgba(232,178,126,0.18)' : 'rgba(255,255,255,0.03)',
        color: active ? T.amber : disabled ? T.faint : T.text,
        fontSize: 13,
        fontWeight: 600,
        fontFamily: T.font,
        touchAction: 'manipulation',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {children}
    </button>
  );
}

export function Sheet({ open, onClose, title, children, tall }: { open: boolean; onClose: () => void; title: string; children: ReactNode; tall?: boolean }) {
  if (!open) return null;
  return (
    <div style={{ position: 'absolute', inset: 0, zIndex: 40, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
      <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.45)' }} />
      <div
        role="dialog"
        aria-label={title}
        style={{
          position: 'relative',
          maxHeight: tall ? '88%' : '72%',
          background: T.panelSolid,
          borderTop: `1px solid ${T.edge}`,
          borderRadius: '24px 24px 0 0',
          padding: '10px 18px calc(18px + env(safe-area-inset-bottom))',
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          WebkitOverflowScrolling: 'touch',
          color: T.text,
          fontFamily: T.font,
        }}
      >
        <div style={{ width: 40, height: 4, borderRadius: 2, background: 'rgba(255,255,255,0.2)', margin: '0 auto 12px' }} />
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>{title}</div>
          <Btn small onClick={onClose} ariaLabel="닫기">
            닫기
          </Btn>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toggle({ label, value, onChange, hint }: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 0', borderBottom: `1px solid ${T.edge}`, gap: 12 }}>
      <span>
        <span style={{ fontSize: 15 }}>{label}</span>
        {hint && <span style={{ display: 'block', fontSize: 12, color: T.faint, marginTop: 2 }}>{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        onClick={() => onChange(!value)}
        style={{
          width: 50, height: 30, borderRadius: 15, border: 'none', flex: '0 0 auto',
          background: value ? T.amber : 'rgba(255,255,255,0.15)', position: 'relative', touchAction: 'manipulation',
        }}
      >
        <span style={{ position: 'absolute', top: 3, left: value ? 23 : 3, width: 24, height: 24, borderRadius: 12, background: '#fff', transition: 'left .18s' }} />
      </button>
    </label>
  );
}

export function Swatches({ items, value, onChange }: { items: readonly { id: string; label: string; hex: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', margin: '6px 0 14px' }}>
      {items.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onChange(s.id)}
          aria-label={s.label}
          style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: T.dim, fontSize: 11, touchAction: 'manipulation', width: 56 }}
        >
          <span
            style={{
              width: 36, height: 36, borderRadius: 18,
              background: s.hex || 'conic-gradient(#cfcac2,#e7dcc4,#a7a8ad,#cfcac2)',
              border: value === s.id ? `2px solid ${T.amber}` : `1px solid ${T.edge}`,
              boxShadow: value === s.id ? '0 0 0 3px rgba(232,178,126,0.25)' : 'none',
            }}
          />
          {s.label}
        </button>
      ))}
    </div>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <div style={{ fontSize: 12, color: T.faint, letterSpacing: 0.4, margin: '12px 0 4px' }}>{children}</div>;
}
