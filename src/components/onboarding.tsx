// Onboarding: bienvenida (primera visita) → avatar (primer inicio de sesión, con uno aleatorio ya elegido) → permiso de avisos.
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Coins, LoaderCircle, Search, Zap } from 'lucide-react';
import { saveProfile } from '@/lib/api';
import { getMyProfileKey, useMyProfile } from '@/lib/api-v3';
import { useApp } from '@/lib/app-context';
import { defaultAvatarFor } from '@/lib/avatars';
import { getPrefs, setPrefs, usePrefs } from '@/lib/prefs';
import { feedback } from '@/lib/feedback';
import { Avatar, AvatarPicker, Logo } from '@/components/brand';
import { NotificationPrompt, shouldAskNotifications } from '@/components/permissions';

const SLIDES = [
  { icon: Search, title: 'Descubre antes', text: 'Pares nuevos y en tendencia de Solana en vivo, con puntaje anti-rug y gráfico.' },
  { icon: Zap, title: 'Opera en un toque', text: 'Compra y vende con Jupiter desde tu wallet integrada. Sin extensiones ni seed phrases.' },
  { icon: Coins, title: 'Gana con tu comunidad', text: 'Invita a tus amigos y recibe pagos automáticos en SOL de sus comisiones.' },
];

function Sheet({ children, label }: { children: React.ReactNode; label: string }) {
  return <div className="fixed inset-0 z-[65] flex items-end justify-center bg-black/80 backdrop-blur-sm min-[520px]:items-center" role="dialog" aria-modal="true" aria-label={label}><div className="max-h-[92dvh] w-full max-w-[480px] overflow-y-auto rounded-t-3xl border border-zinc-800 bg-zinc-950 p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] min-[520px]:rounded-3xl">{children}</div></div>;
}

function Welcome() {
  const [i, setI] = useState(0);
  const s = SLIDES[i]; const last = i === SLIDES.length - 1;
  const done = () => { setPrefs({ seenWelcome: true }); feedback.tap(); };
  return (
    <Sheet label="Bienvenida">
      <div data-testid="onboarding-welcome" className="text-center">
        <div className="flex justify-center"><Logo size={44} /></div>
        <div className="mx-auto mt-8 grid size-20 place-items-center rounded-3xl border border-lime-300/30 bg-lime-300/10 text-lime-300"><s.icon size={34} strokeWidth={2.2} /></div>
        <h2 className="mt-5 text-3xl font-black tracking-[-0.05em] text-zinc-100">{s.title}</h2>
        <p className="mx-auto mt-2 max-w-[300px] text-sm leading-relaxed text-zinc-400">{s.text}</p>
        <div className="mt-6 flex justify-center gap-1.5">{SLIDES.map((_, k) => <span key={k} className={`h-1.5 rounded-full transition-all ${k === i ? 'w-6 bg-lime-300' : 'w-1.5 bg-zinc-700'}`} />)}</div>
        <button onClick={() => (last ? done() : (feedback.tap(), setI(i + 1)))} className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-300 py-3.5 text-sm font-black text-zinc-950" data-testid="button-welcome-next">{last ? 'Empezar' : 'Siguiente'} <ArrowRight size={16} /></button>
        {!last && <button onClick={done} className="mt-2 py-2 text-xs font-semibold text-zinc-500">Saltar</button>}
      </div>
    </Sheet>
  );
}

function AvatarStep({ userId, wallet, current, onDone }: { userId: string; wallet: string; current: { username: string | null; bio: string | null } | null; onDone: () => void }) {
  const { notify } = useApp();
  const qc = useQueryClient();
  const [avatar, setAvatar] = useState<string>(() => defaultAvatarFor(userId));
  const [name, setName] = useState(current?.username ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setError(null);
    try {
      const saved = await saveProfile({ wallet_address: wallet, avatar_url: avatar, username: name.trim() || null, bio: current?.bio ?? null });
      qc.setQueryData(getMyProfileKey(userId), saved);
      setPrefs({ onboarded: { ...getPrefs().onboarded, [userId]: true } });
      feedback.success(); notify('¡Listo! Perfil creado'); onDone();
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo guardar. Inténtalo de nuevo.'); feedback.error(); } finally { setBusy(false); }
  };
  return (
    <Sheet label="Elige tu avatar">
      <div data-testid="onboarding-avatar">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-lime-300">Bienvenido a CLEOPAD</p>
        <h2 className="mt-1 text-2xl font-black tracking-tight text-zinc-100">Elige tu avatar</h2>
        <div className="my-4 flex items-center gap-4"><Avatar src={avatar} seed={userId} size={76} className="ring-2 ring-lime-300/60" /><div className="flex-1"><label className="text-[10px] font-bold uppercase tracking-wider text-zinc-500" htmlFor="ob-name">Tu nombre (opcional)</label><input id="ob-name" value={name} onChange={(e) => setName(e.target.value.slice(0, 32))} placeholder="@tu_usuario" className="mt-1 w-full rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2.5 text-sm text-zinc-100 outline-none focus:border-lime-300" data-testid="input-onboarding-name" /></div></div>
        <AvatarPicker value={avatar} onChange={setAvatar} seed={userId} />
        {error && <p className="mt-3 rounded-xl border border-red-400/20 bg-red-400/5 p-2.5 text-xs text-red-200" role="alert">{error}</p>}
        <button onClick={() => void save()} disabled={busy} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-300 py-3.5 text-sm font-black text-zinc-950 disabled:opacity-60" data-testid="button-onboarding-save">{busy ? <LoaderCircle size={16} className="animate-spin" /> : null}Continuar</button>
        <p className="mt-2 text-center text-[11px] text-zinc-600">Luego puedes cambiarlo o subir tu propia foto en Perfil.</p>
      </div>
    </Sheet>
  );
}

export function Onboarding() {
  const { authenticated, userId, wallet } = useApp();
  const prefs = usePrefs();
  const profile = useMyProfile(userId, authenticated);
  const [askNotif, setAskNotif] = useState(false);

  const needAvatar = authenticated && Boolean(userId) && profile.isSuccess && !profile.data?.avatar_url && !prefs.onboarded[userId!];
  // Permiso de avisos: tras el avatar, o (si ya estaba onboarded) unos segundos después de entrar, como mucho cada 14 días.
  useEffect(() => {
    if (!authenticated || !profile.isSuccess || needAvatar || askNotif) return;
    if (!shouldAskNotifications()) return;
    const t = setTimeout(() => setAskNotif(true), 3500);
    return () => clearTimeout(t);
  }, [authenticated, profile.isSuccess, needAvatar, askNotif]);

  if (!authenticated && !prefs.seenWelcome) return <Welcome />;
  if (needAvatar && wallet) return <AvatarStep userId={userId!} wallet={wallet} current={profile.data ?? null} onDone={() => setAskNotif(shouldAskNotifications())} />;
  if (askNotif) return <NotificationPrompt onDone={() => setAskNotif(false)} />;
  return null;
}
