import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { usePrivy } from '@privy-io/react-auth';
import { Eye, Heart, LoaderCircle, MessageCircle, Share2, Trash2 } from 'lucide-react';
import {
  callShareUrl,
  deleteCallComment,
  fetchCallComments,
  postCallComment,
  recordCallViewOnce,
  type Call,
  type CallComment,
} from '@/lib/api';
import { useApp } from '@/lib/app-context';
import { compactUsd } from '@/components/coin';
import { Avatar } from '@/components/brand';
import { FounderBadge } from '@/components/verified';

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

export function CallSocial({
  call, busy, onLike, marketCap, autoOpen = false, extra,
}: {
  call: Call;
  busy: boolean;
  onLike: () => void;
  marketCap: number | null;
  autoOpen?: boolean;
  extra?: ReactNode;
}) {
  const { login, authenticated } = usePrivy();
  const { isAdmin, notify, openTrader } = useApp();
  const [open, setOpen] = useState(autoOpen);
  const [comments, setComments] = useState<CallComment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [views, setViews] = useState(call.viewCount ?? 0);
  const [commentCount, setCommentCount] = useState(call.commentCount ?? 0);
  const loadedFor = useRef<number | null>(null);

  useEffect(() => { setViews(call.viewCount ?? 0); setCommentCount(call.commentCount ?? 0); }, [call.id, call.viewCount, call.commentCount]);
  useEffect(() => { if (autoOpen) setOpen(true); }, [autoOpen, call.id]);

  useEffect(() => {
    void recordCallViewOnce(call.id).then((r) => { if (r && r.viewCount > 0) setViews(r.viewCount); });
  }, [call.id]);

  useEffect(() => {
    if (!open) return;
    if (loadedFor.current === call.id) return;
    let alive = true;
    loadedFor.current = call.id;
    setLoaded(false);
    fetchCallComments(call.id)
      .then((rows) => { if (alive) { setComments(rows); setCommentCount(rows.length); setLoaded(true); } })
      .catch(() => { if (alive) { setComments([]); setLoaded(true); } });
    return () => { alive = false; };
  }, [open, call.id]);

  const share = async () => {
    const url = callShareUrl(call.id);
    const textShare = `${call.text}${call.tag ? ` ${call.tag}` : ''}`.slice(0, 200);
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'CLEOPAD', text: textShare, url });
        return;
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
    }
    try { await navigator.clipboard.writeText(url); notify('Enlace copiado'); }
    catch { notify('No se pudo compartir'); }
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!message || sending) return;
    setSending(true);
    try {
      const m = await postCallComment(call.id, message);
      setText('');
      setComments((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
      setCommentCount((n) => n + 1);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'No se pudo comentar');
    } finally { setSending(false); }
  };

  const remove = async (id: number) => {
    try {
      await deleteCallComment(call.id, id);
      setComments((cur) => cur.filter((m) => m.id !== id));
      setCommentCount((n) => Math.max(0, n - 1));
    } catch (err) { notify(err instanceof Error ? err.message : 'No se pudo borrar'); }
  };

  const mc = marketCap != null && marketCap > 0 ? compactUsd(marketCap) : null;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-3.5 text-zinc-500" data-testid={`call-social-${call.id}`}>
        <button onClick={onLike} disabled={busy} className={`flex items-center gap-1.5 text-[11px] disabled:opacity-50 ${call.isLiked ? 'text-lime-300' : 'hover:text-zinc-200'}`} data-testid={`button-like-${call.id}`} aria-label="Me gusta">
          <Heart size={16} fill={call.isLiked ? 'currentColor' : 'none'} />{call.likeCount}
        </button>
        <button onClick={() => setOpen((v) => !v)} className={`flex items-center gap-1.5 text-[11px] hover:text-zinc-200 ${open ? 'text-lime-300' : ''}`} data-testid={`button-comments-${call.id}`} aria-label="Comentarios">
          <MessageCircle size={16} />{commentCount}
        </button>
        <button onClick={() => void share()} className="flex items-center gap-1.5 text-[11px] hover:text-zinc-200" data-testid={`button-share-call-${call.id}`} aria-label="Compartir">
          <Share2 size={16} />
        </button>
        <span className="flex items-center gap-1.5 text-[11px]" data-testid={`call-views-${call.id}`} title="Vistas"><Eye size={16} />{views}</span>
        {extra}
        {mc && <span className="ml-auto font-mono text-[11px] font-bold text-lime-300" data-testid={`call-mc-${call.id}`}>{mc} <span className="font-sans font-black tracking-wide">MC</span></span>}
      </div>
      {open && (
        <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-3" data-testid={`call-thread-${call.id}`}>
          <div className="max-h-56 space-y-2 overflow-y-auto">
            {!loaded ? <p className="py-3 text-center text-[11px] text-zinc-500">Cargando comentarios…</p>
              : comments.length === 0 ? <p className="py-3 text-center text-[11px] text-zinc-500">Sé el primero en comentar.</p>
              : comments.map((m) => (
                <div key={m.id} className="flex items-start gap-2">
                  <button onClick={() => openTrader(m.userId)} aria-label={`Ver perfil de ${m.handle}`}><Avatar src={m.avatarUrl} seed={m.userId} size={22} founder={m.isFounder} className="rounded-full" /></button>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 text-[11px]"><button onClick={() => openTrader(m.userId)} className="truncate font-bold text-zinc-200">{m.handle}</button>{m.isFounder && <FounderBadge compact />}<span className="text-[9px] text-zinc-600">{hhmm(m.createdAt)}</span>{isAdmin && <button onClick={() => void remove(m.id)} className="ml-auto text-zinc-600 hover:text-red-300" aria-label="Borrar comentario"><Trash2 size={12} /></button>}</p>
                    <p className="break-words text-xs text-zinc-300">{m.message}</p>
                  </div>
                </div>
              ))}
          </div>
          {authenticated ? (
            <form onSubmit={(e) => void send(e)} className="mt-2 flex gap-2">
              <input value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder="Escribe un comentario…" className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-xs text-zinc-100 outline-none focus:border-lime-300" data-testid={`input-call-comment-${call.id}`} />
              <button disabled={sending || !text.trim()} className="grid w-9 place-items-center rounded-lg bg-lime-300 text-zinc-950 disabled:opacity-40" aria-label="Enviar comentario">{sending ? <LoaderCircle size={14} className="animate-spin" /> : <MessageCircle size={14} />}</button>
            </form>
          ) : <button onClick={() => void login()} className="mt-2 w-full rounded-lg border border-zinc-700 py-2 text-[11px] font-bold text-lime-300">Conecta tu wallet para comentar</button>}
        </div>
      )}
    </div>
  );
}
