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
      className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300/30 bg-amber-300/10 font-bold uppercase tracking-[0.1em] text-amber-200 ${compact ? 'px-1.5 py-0.5 text-[8px]' : 'px-2.5 py-1 text-[10px]'}`}
      data-testid="badge-founder"
    >
      <Crown size={compact ? 9 : 12} strokeWidth={2.6} /> Fundador · Admin
    </span>
  );
}
