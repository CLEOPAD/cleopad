import { useEffect, useRef, useState, type FormEvent } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { LoaderCircle, Send, Trash2 } from 'lucide-react';
import { deleteChat, fetchChat, postChat, type ChatMsg } from '@/lib/api-v4';
import { useApp } from '@/lib/app-context';
import { Avatar } from '@/components/brand';
import { FounderBadge } from '@/components/verified';

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/** Chat en vivo por token (sondeo cada 4 s mientras está abierto). Nombre y foto salen del perfil, nunca el correo. */
export function TokenChat({ mint }: { mint: string }) {
  const { authenticated, login } = usePrivy();
  const { isAdmin, notify, userId, openTrader } = useApp();
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const last = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    last.current = 0; setMsgs([]); setLoaded(false);
    const tick = async () => {
      try {
        const fresh = await fetchChat(mint, last.current);
        if (!alive) return;
        if (fresh.length) {
          last.current = fresh[fresh.length - 1].id;
          setMsgs((cur) => { const ids = new Set(cur.map((m) => m.id)); return [...cur, ...fresh.filter((m) => !ids.has(m.id))].slice(-150); });
        }
      } catch { /* se reintenta en el siguiente ciclo */ }
      if (alive) setLoaded(true);
    };
    void tick();
    const timer = setInterval(() => { if (!document.hidden) void tick(); }, 4000);
    return () => { alive = false; clearInterval(timer); };
  }, [mint]);

  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }); }, [msgs.length]);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setBusy(true);
    try {
      const m = await postChat(mint, message);
      setText('');
      last.current = Math.max(last.current, m.id);
      setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo enviar');
    } finally { setBusy(false); }
  };
  const remove = async (id: number) => {
    try { await deleteChat(mint, id); setMsgs((cur) => cur.filter((m) => m.id !== id)); } catch (err) { notify(err instanceof Error ? err.message : 'No se pudo borrar'); }
  };

  return (
    <section className="mt-4" data-testid="token-chat">
      <div ref={box} className="scrollbar-hide h-[46dvh] space-y-2.5 overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900/50 p-3">
        {!loaded ? <p className="py-10 text-center text-xs text-zinc-500">Cargando chat…</p>
          : msgs.length === 0 ? <p className="py-10 text-center text-xs text-zinc-500">Nadie ha escrito aún. ¡Sé el primero en esta moneda!</p>
          : msgs.map((m) => (
            <div key={m.id} className="flex items-start gap-2">
              <button onClick={() => openTrader(m.userId)} aria-label={`Ver perfil de ${m.handle}`}><Avatar src={m.avatarUrl} seed={m.userId} size={26} founder={m.isFounder} className="rounded-full" /></button>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-[11px]"><button onClick={() => openTrader(m.userId)} className="truncate font-bold text-zinc-200">{m.handle}</button>{m.isFounder && <FounderBadge compact />}<span className="text-[9px] text-zinc-600">{hhmm(m.createdAt)}</span>{isAdmin && <button onClick={() => void remove(m.id)} className="ml-auto text-zinc-600 hover:text-red-300" aria-label="Borrar mensaje"><Trash2 size={12} /></button>}</p>
                <p className="break-words text-xs text-zinc-300">{m.message}</p>
              </div>
            </div>
          ))}
      </div>
      {authenticated ? (
        <form onSubmit={(e) => void send(e)} className="mt-2 flex gap-2">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder="Escribe a la comunidad…" className="min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-3 text-sm text-zinc-100 outline-none focus:border-lime-300" data-testid="input-chat" />
          <button disabled={busy || !text.trim()} className="grid w-12 place-items-center rounded-xl bg-lime-300 text-zinc-950 disabled:opacity-40" aria-label="Enviar" data-testid="button-chat-send">{busy ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}</button>
        </form>
      ) : <button onClick={() => void login()} className="mt-2 w-full rounded-xl border border-zinc-700 py-3 text-xs font-bold text-lime-300">Conecta tu wallet para escribir</button>}
      <p className="mt-1.5 text-[9px] text-zinc-600">Máx. 280 caracteres, 1 mensaje cada 3 s. Los enlaces externos se ocultan. No es consejo financiero.{userId ? '' : ''}</p>
    </section>
  );
}
