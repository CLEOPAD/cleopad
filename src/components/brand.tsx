import { useState } from 'react';
import { Check, Shuffle } from 'lucide-react';
import { AVATARS, defaultAvatarFor } from '@/lib/avatars';
import { feedback } from '@/lib/feedback';

/** Marca: icono propio (SVG) + wordmark. */
export function Logo({ size = 32, word = true }: { size?: number; word?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <img src="/logo.svg" alt="CLEOPAD" width={size} height={size} className="rounded-[10px] shadow-[0_0_18px_rgba(190,242,100,.25)]" style={{ width: size, height: size }} />
      {word && <span className="text-[17px] font-black tracking-[-0.06em] text-zinc-100">CLEO<span className="bg-gradient-to-r from-lime-300 to-cyan-300 bg-clip-text text-transparent">PAD</span></span>}
    </span>
  );
}

/** Avatar redondeado; si no hay imagen (o falla), usa el de CLEOPAD (fundador) o uno de los 24 por defecto. */
export function Avatar({ src, seed, size = 36, className = '', founder = false }: { src?: string | null; seed: string; size?: number; className?: string; founder?: boolean }) {
  const [failed, setFailed] = useState(false);
  const url = !src || failed ? (founder ? '/logo.svg' : defaultAvatarFor(seed)) : src;
  return <img src={url} alt="" width={size} height={size} onError={() => setFailed(true)} className={`shrink-0 rounded-2xl object-cover ${className}`} style={{ width: size, height: size }} />;
}

/** Selector de los 24 avatares originales. `value` es la ruta (/avatars/NN.svg) o null. */
export function AvatarPicker({ value, onChange, seed, compact = false }: { value: string | null; onChange: (src: string) => void; seed: string; compact?: boolean }) {
  const pick = (src: string) => { feedback.tap(); onChange(src); };
  const random = () => { const others = AVATARS.filter((a) => a.src !== value); pick(others[Math.floor(Math.random() * others.length)].src); };
  return (
    <div data-testid="avatar-picker">
      <div className={`grid gap-2 ${compact ? 'grid-cols-6' : 'grid-cols-4 min-[380px]:grid-cols-6'}`}>
        {AVATARS.map((a) => {
          const selected = value === a.src;
          return (
            <button type="button" key={a.id} onClick={() => pick(a.src)} aria-label={a.label} aria-pressed={selected} data-testid={`avatar-${a.id}`}
              className={`relative aspect-square overflow-hidden rounded-2xl border-2 transition active:scale-95 ${selected ? 'border-lime-300 shadow-[0_0_16px_rgba(190,242,100,.45)]' : 'border-transparent opacity-80 hover:opacity-100'}`}>
              <img src={a.src} alt="" loading="lazy" className="size-full object-cover" />
              {selected && <span className="absolute bottom-0.5 right-0.5 grid size-4 place-items-center rounded-full bg-lime-300 text-zinc-950"><Check size={10} strokeWidth={4} /></span>}
            </button>
          );
        })}
      </div>
      <button type="button" onClick={random} className="mt-3 flex items-center gap-1.5 text-xs font-bold text-lime-300" data-testid="avatar-random"><Shuffle size={13} /> Sorpréndeme</button>
      <p className="hidden">{seed}</p>
    </div>
  );
}
