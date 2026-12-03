import { BadgeCheck, Crown } from 'lucide-react';

export function VerifiedBadge({ size = 14, label = 'Verificado' }: { size?: number; label?: string }) {
  return (
    <span className="inline-flex shrink-0 items-center text-sky-300" title={label} aria-label={label} data-testid="badge-verified">
      <BadgeCheck size={size} strokeWidth={2.4} fill="rgba(125,211,252,.18)" />
    </span>
  );
}

export function FounderBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300/50 bg-gradient-to-r from-amber-300/25 via-yellow-200/20 to-amber-500/25 font-black uppercase tracking-[0.12em] text-amber-200 shadow-[0_0_14px_rgba(251,191,36,.25)] ${compact ? 'px-1.5 py-0.5 text-[8px]' : 'px-2.5 py-1 text-[10px]'}`}
      data-testid="badge-founder"
    >
      <Crown size={compact ? 9 : 12} strokeWidth={2.6} /> Fundador · Admin
    </span>
  );
}
