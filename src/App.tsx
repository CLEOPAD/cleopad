import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowUpRight,
  BarChart3,
  BadgeCheck,
  Coins,
  Crown,
  Pin,
  Check,
  ChevronRight,
  CircleDollarSign,
  Flame,
  Heart,
  ImagePlus,
  LoaderCircle,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  Rocket,
  Save,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  TrendingUp,
  UserRound,
  WalletCards,
  X,
  Zap,
} from 'lucide-react';
import { usePrivy } from '@privy-io/react-auth';
import {
  getGetCallsQueryKey,
  getGetLaunchDraftsQueryKey,
  getGetSavedTokensQueryKey,
  setAuthTokenGetter,
  useCreateCall,
  useCreateLaunchDraft,
  useGetCalls,
  useGetExploreTokens,
  useGetLaunchDrafts,
  useGetLiveTokens,
  useGetSavedTokens,
  useGetSolanaBalance,
  useLikeCall,
  useSaveToken,
  useUnlikeCall,
  useUnsaveToken,
  fetchCall,
  type Call,
  type LaunchDraft,
  type MarketToken,
  boostCall,
  getMyRequestsQueryKey,
  submitLaunchDraft,
  submitVerificationRequest,
  useFees,
  useMyVerificationRequests,
  useRole,
  useVerifiedTokens,
  useVerifiedUsers,
  fetchProfile,
  saveProfile as saveProfileRequest,
  uploadAvatar as uploadAvatarRequest,
  type UserProfile,
} from '@/lib/api';
import { useQueryClient } from '@tanstack/react-query';
import { Route, Switch, Router as WouterRouter } from 'wouter';
import { ComoFunciona, LegalPage, Proximamente, Transparencia } from '@/pages/info';
import NotFound from '@/pages/not-found';
import { AppProvider, feeLabel, useApp } from '@/lib/app-context';
import { FounderBadge, VerifiedBadge } from '@/components/verified';
import { PayDialog, type PayRequest } from '@/components/pay-dialog';
import { TokenSheet } from '@/components/token-sheet';
import { AdminPanel } from '@/components/admin-panel';
import { LaunchpadPage, LaunchFeedView } from '@/components/launchpad';
import { LegalFooter } from '@/components/legal';
import { request } from '@/lib/api';
import { useLaunchedMints, type LaunchToken } from '@/lib/api-dbc';
import { Avatar, AvatarPicker, Logo } from '@/components/brand';
import { CoinRow, TokenLogo } from '@/components/coin';
import { Onboarding } from '@/components/onboarding';
import { InstallBanner, PermissionsCard } from '@/components/permissions';
import { getMyProfileKey, useMyProfile, useTokenBatch } from '@/lib/api-v3';
import { feedback } from '@/lib/feedback';
import { PortfolioPage } from '@/components/portfolio';
import { BuySolButton, BuySolSheet, TopTraders, TraderSheet } from '@/components/traders';
import { DepositButton, DepositNote } from '@/components/deposit-sheet';
import { FollowButton, Leaderboard, NotificationsBell, ReferralCapture, ReferralCard, TokenSearch } from '@/components/social';
import { CallSocial } from '@/components/call-social';
import { AnalyzeBox, ReferralBanner, TrustCounter } from '@/components/trust';
import { SubscribeCard } from '@/components/subscribe-card';

// Contador «CLEOPAD en números» oculto por ahora (números bajos). Poner true para mostrarlo de nuevo.
const SHOW_TRUST_COUNTER = false;

type Tab = 'explorar' | 'lanzar' | 'calls' | 'live' | 'cartera' | 'perfil';
type CallsFilter = 'all' | 'new' | 'saved';

function formatPrice(value: number) {
  return `$${value.toLocaleString('en-US', { maximumSignificantDigits: 6 })}`;
}

function formatUsd(value: number | null | undefined) {
  if (value == null) return '—';
  return `$${new Intl.NumberFormat('es-ES', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(value)}`;
}

function shortAddress(value: string, start = 5, end = 4) {
  return value.length > start + end + 3 ? `${value.slice(0, start)}…${value.slice(-end)}` : value;
}

function readableError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function Header({ setTab, notify }: { setTab: (tab: Tab) => void; notify: (message: string) => void }) {
  const { login, logout, authenticated, ready } = usePrivy();
  const { avatarUrl, userId, isAdmin, openBuySol } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-zinc-800/80 bg-[#0A0B0D]/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[68px] max-w-[480px] items-center justify-between px-4">
        <button className="flex items-center gap-2" onClick={() => setTab('explorar')} data-testid="button-logo">
          <Logo size={34} />
        </button>
        <div className="flex items-center gap-1.5">
          <NotificationsBell />
          {authenticated && <button onClick={() => setTab('perfil')} aria-label="Mi perfil" className="rounded-2xl ring-1 ring-zinc-700 transition hover:ring-lime-300" data-testid="header-avatar"><Avatar src={avatarUrl} seed={userId ?? 'x'} size={34} founder={isAdmin} /></button>}
          {authenticated ? (
            <button onClick={() => void logout()} className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-2 text-[11px] font-bold text-zinc-100 transition hover:border-lime-300 hover:text-lime-300" data-testid="button-connect">
              <LogOut size={14} /><span className="hidden min-[440px]:inline">Desconectar</span><span className="sr-only min-[440px]:hidden">Desconectar</span>
            </button>
          ) : (
            <button onClick={() => void login()} disabled={!ready} className="flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-3 py-2 text-[11px] font-bold text-zinc-100 transition hover:border-lime-300 hover:text-lime-300 disabled:opacity-50" data-testid="button-connect">
              <WalletCards size={14} /><span>Conectar wallet</span>
            </button>
          )}
          <button onClick={() => setMenuOpen(!menuOpen)} className="grid size-9 place-items-center rounded-full text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100" aria-label="Abrir menú" data-testid="button-menu">
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>
      {menuOpen && (
        <div className="mx-auto max-w-[480px] border-t border-zinc-800 bg-zinc-950 px-4 py-3">
          <button onClick={() => { setTab('perfil'); setMenuOpen(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-zinc-300 hover:bg-zinc-900" data-testid="button-menu-profile"><UserRound size={16} /> Mi perfil <ChevronRight className="ml-auto" size={15} /></button>
          <button onClick={() => { openBuySol(); setMenuOpen(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-bold text-lime-300 hover:bg-zinc-900" data-testid="button-menu-buy-sol"><WalletCards size={16} /> Comprar SOL <ChevronRight className="ml-auto" size={15} /></button>
          <a href="/como-funciona" className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-zinc-300 hover:bg-zinc-900" data-testid="button-menu-how">Cómo funciona <ChevronRight className="ml-auto" size={15} /></a>
          <a href="/transparencia" className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-zinc-300 hover:bg-zinc-900" data-testid="button-menu-transparency">Transparencia <ChevronRight className="ml-auto" size={15} /></a>
          <a href="/proximamente" className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-zinc-300 hover:bg-zinc-900" data-testid="button-menu-roadmap">Próximamente <ChevronRight className="ml-auto" size={15} /></a>
          <button onClick={() => { notify('Las preferencias de cuenta se gestionan desde tu sesión de Privy'); setMenuOpen(false); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm text-zinc-300 hover:bg-zinc-900" data-testid="button-menu-settings"><Settings2 size={16} /> Preferencias <ChevronRight className="ml-auto" size={15} /></button>
        </div>
      )}
    </header>
  );
}

function BottomNav({ tab, setTab }: { tab: Tab; setTab: (tab: Tab) => void }) {
  const items: { key: Tab; label: string; icon: typeof Search }[] = [
    { key: 'explorar', label: 'Explorar', icon: Search },
    { key: 'lanzar', label: 'Lanzar', icon: Rocket },
    { key: 'calls', label: 'Calls', icon: BarChart3 },
    { key: 'live', label: 'En Vivo', icon: Flame },
    { key: 'cartera', label: 'Cartera', icon: WalletCards },
    { key: 'perfil', label: 'Perfil', icon: UserRound },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800/90 bg-[#0A0B0D]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
      <div className="mx-auto flex h-[72px] max-w-[480px] items-center justify-around px-2">
        {items.map(({ key, label, icon: Icon }) => <button key={key} onClick={() => setTab(key)} className={`relative flex min-w-[48px] flex-col items-center gap-1.5 py-2 text-[10px] font-semibold transition ${tab === key ? 'text-lime-300' : 'text-zinc-500 hover:text-zinc-200'}`} data-testid={`nav-${key}`}><Icon size={19} strokeWidth={tab === key ? 2.5 : 1.8} />{label}{tab === key && <span className="absolute -bottom-0.5 size-1 rounded-full bg-lime-300" />}</button>)}
      </div>
    </nav>
  );
}

function StatPill({ icon: Icon, value, label }: { icon: typeof TrendingUp; value: string; label: string }) {
  return <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-2"><Icon size={15} className="text-lime-300" /><div><p className="font-mono text-[12px] font-medium text-zinc-100">{value}</p><p className="text-[9px] uppercase tracking-wider text-zinc-500">{label}</p></div></div>;
}

function MarketSkeleton() {
  return <div className="space-y-3" aria-label="Cargando tokens" data-testid="market-loading">
    {[1, 2, 3].map((item) => <div key={item} className="animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4"><div className="flex gap-3"><div className="size-11 rounded-xl bg-zinc-800" /><div className="flex-1 space-y-2 pt-1"><div className="h-3 w-28 rounded bg-zinc-800" /><div className="h-3 w-40 rounded bg-zinc-800/70" /></div></div><div className="mt-5 grid grid-cols-2 gap-3"><div className="h-9 rounded bg-zinc-800/70" /><div className="h-9 rounded bg-zinc-800/70" /><div className="h-9 rounded bg-zinc-800/70" /><div className="h-9 rounded bg-zinc-800/70" /></div></div>)}
  </div>;
}

function MarketError({ retry, message }: { retry: () => void; message: string }) {
  return <div className="rounded-2xl border border-red-400/20 bg-red-400/5 p-4" role="alert" data-testid="market-error"><p className="text-sm font-semibold text-red-200">No se cargaron los datos del mercado</p><p className="mt-1 break-words text-xs leading-relaxed text-red-200/70">{message}</p><button onClick={retry} className="mt-4 rounded-lg border border-red-300/30 px-3 py-2 text-xs font-bold text-red-100 hover:bg-red-300/10" data-testid="button-retry-market">Reintentar</button></div>;
}

function ageLabel(ms: number) {
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} d`;
}

/** Señales rápidas: antigüedad del par, cambio 1h y presión compradora (compras vs ventas 24h). */
function Signals({ token }: { token: MarketToken }) {
  const age = token.pairCreatedAt ? Date.now() - token.pairCreatedAt : null;
  const buys = token.buys24h ?? 0, sells = token.sells24h ?? 0;
  const pressure = buys + sells > 20 ? Math.round((buys / (buys + sells)) * 100) : null;
  if (age === null && token.change1h == null && pressure === null) return null;
  return <div className="mt-3 flex flex-wrap items-center gap-1.5" data-testid={`signals-${token.address}`}>
    {age !== null && age < 2 * 24 * 3600_000 && <span className="rounded-full bg-fuchsia-400/15 px-2 py-0.5 text-[10px] font-bold text-fuchsia-200">🆕 hace {ageLabel(age)}</span>}
    {age !== null && age >= 2 * 24 * 3600_000 && <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[10px] font-semibold text-zinc-400">{ageLabel(age)}</span>}
    {token.change1h != null && <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${token.change1h >= 0 ? 'bg-lime-300/10 text-lime-300' : 'bg-red-400/10 text-red-300'}`}>1h {token.change1h >= 0 ? '+' : ''}{token.change1h.toFixed(1)}%</span>}
    {pressure !== null && <span className="flex items-center gap-1.5 text-[10px] font-semibold text-zinc-500" title="Compras vs ventas en 24h"><span className="h-1.5 w-12 overflow-hidden rounded-full bg-red-400/40"><span className="block h-full rounded-full bg-lime-300" style={{ width: `${pressure}%` }} /></span>{pressure}% compras</span>}
  </div>;
}

function TokenCard({ token, saved, busy, onSave }: {
  token: MarketToken;
  saved: boolean;
  busy: boolean;
  onSave: () => void;
}) {
  const positive = token.change24h >= 0;
  const { verifiedTokens, openToken } = useApp();
  const verified = verifiedTokens.has(token.address);
  const open = () => openToken(token);

  return <article role="button" tabIndex={0} onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }} className={`animate-fade-up cursor-pointer rounded-2xl border bg-zinc-900/70 p-4 transition hover:border-zinc-700 ${verified ? 'border-sky-300/30' : 'border-zinc-800'}`} data-testid={`card-token-${token.address}`} aria-label={`Operar $${token.symbol}`}>
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <TokenLogo mint={token.address} symbol={token.symbol} src={token.imageUrl} size={46} />
        <div className="min-w-0"><div className="flex items-center gap-1.5"><h3 className="max-w-[130px] truncate font-mono text-sm font-medium text-zinc-100">${token.symbol}</h3>{verified && <VerifiedBadge size={15} />}<span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-zinc-500">Solana</span></div><p className="mt-0.5 truncate text-xs text-zinc-500">{token.name}</p></div>
      </div>
      <button onClick={(e) => { e.stopPropagation(); onSave(); }} disabled={busy} className={`grid size-8 shrink-0 place-items-center rounded-lg transition disabled:opacity-50 ${saved ? 'bg-lime-300 text-zinc-950' : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200'}`} data-testid={`button-save-token-${token.address}`} aria-label={saved ? 'Quitar de guardados' : 'Guardar token'}><Heart size={15} fill={saved ? 'currentColor' : 'none'} /></button>
    </div>
    <Signals token={token} />
    <div className="mt-4 flex items-end justify-between gap-2"><div><p className="font-mono text-xl font-medium tracking-tight text-zinc-100">{formatPrice(token.priceUsd)}</p><p className={`mt-1 text-xs font-semibold ${positive ? 'text-lime-300' : 'text-red-300'}`}>{positive ? '+' : ''}{token.change24h.toFixed(2)}% <span className="font-normal text-zinc-600">24h</span></p></div><p className="max-w-[130px] truncate text-right font-mono text-[10px] text-zinc-500">{shortAddress(token.address, 7, 5)}</p></div>
    <div className="mt-4 grid grid-cols-3 gap-x-3 gap-y-3 border-t border-zinc-800/80 pt-3">
      <div><p className="text-[9px] uppercase tracking-wider text-zinc-600">Volumen 24h</p><p className="mt-1 font-mono text-xs text-zinc-200">{formatUsd(token.volume24h)}</p></div>
      <div><p className="text-[9px] uppercase tracking-wider text-zinc-600">Liquidez</p><p className="mt-1 font-mono text-xs text-zinc-200">{formatUsd(token.liquidityUsd)}</p></div>
      <div><p className="text-[9px] uppercase tracking-wider text-zinc-600">Market cap / FDV</p><p className="mt-1 font-mono text-xs text-zinc-200">{formatUsd(token.marketCap)}</p></div>
    </div>
  </article>;
}

function TokenFeed({ tokens, isLoading, isFetching, error, refetch, notify, userId, authenticated, title }: {
  tokens: MarketToken[] | undefined;
  isLoading: boolean;
  isFetching: boolean;
  error: unknown;
  refetch: () => void;
  notify: (message: string) => void;
  userId: string | null;
  authenticated: boolean;
  title: string;
}) {
  const queryClient = useQueryClient();
  const savedQuery = useGetSavedTokens({
    query: { enabled: authenticated, staleTime: 20_000, refetchInterval: 60_000, queryKey: [...getGetSavedTokensQueryKey(), userId ?? 'guest'] },
  });
  const saveMutation = useSaveToken();
  const unsaveMutation = useUnsaveToken();
  const [busyAddress, setBusyAddress] = useState<string | null>(null);
  const savedAddresses = new Set((savedQuery.data ?? []).map((item) => item.tokenAddress));

  const toggleSaved = async (token: MarketToken) => {
    if (!authenticated) {
      notify('Conecta tu wallet para guardar tokens');
      return;
    }
    setBusyAddress(token.address);
    try {
      if (savedAddresses.has(token.address)) {
        await unsaveMutation.mutateAsync({ tokenAddress: token.address });
        notify(`$${token.symbol} quitado de guardados`);
      } else {
        await saveMutation.mutateAsync({ data: { tokenAddress: token.address } });
        notify(`$${token.symbol} guardado`);
      }
      await queryClient.invalidateQueries({ queryKey: getGetSavedTokensQueryKey() });
    } catch (saveError) {
      notify(readableError(saveError, 'No se pudo actualizar el favorito'));
    } finally {
      setBusyAddress(null);
    }
  };

  if (isLoading && !tokens) return <MarketSkeleton />;
  if (error && !tokens) return <MarketError retry={refetch} message={readableError(error, 'Error de red')} />;
  if (!tokens?.length) return <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 text-sm text-zinc-500" data-testid="market-empty">DexScreener no devolvió pares de Solana para este momento. <button onClick={refetch} className="ml-1 font-semibold text-lime-300">Reintentar</button></div>;

  return <div className="space-y-3" data-testid={`token-feed-${title.toLowerCase().replaceAll(' ', '-')}`}>
    <div className="flex items-center justify-between"><p className="text-[10px] uppercase tracking-wider text-zinc-600">{tokens.length} pares de Solana</p><button onClick={refetch} disabled={isFetching} className="flex items-center gap-1 text-xs font-semibold text-zinc-500 hover:text-lime-300 disabled:opacity-50" data-testid={`button-refresh-${title.toLowerCase()}`}>{isFetching ? <><LoaderCircle size={13} className="animate-spin" /> Actualizando</> : <>Actualizar <TrendingUp size={13} /></>}</button></div>
    {tokens.map((token) => <TokenCard key={token.address} token={token} saved={savedAddresses.has(token.address)} busy={busyAddress === token.address} onSave={() => void toggleSaved(token)} />)}
  </div>;
}

/** Lista "top monedas" estilo ranking: logo redondo (con check azul si está verificada), símbolo + MC, precio y % de cambio. */
function TopCoins({ tokens, loading }: { tokens: MarketToken[]; loading: boolean }) {
  const { openToken } = useApp();
  const top = useMemo(() => [...tokens].filter((t) => (t.marketCap ?? 0) > 0).sort((a, b) => (b.marketCap ?? 0) - (a.marketCap ?? 0)).slice(0, 6), [tokens]);
  if (!loading && top.length === 0) return null;
  return <section data-testid="top-coins"><div className="mb-2 flex items-end justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Top monedas</p><h2 className="mt-1 text-xl font-bold tracking-tight text-zinc-100">Por capitalización</h2></div><span className="text-[10px] text-zinc-600">MC · 24h</span></div>
    <div className="divide-y divide-zinc-800/60 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-1">
      {loading ? [1, 2, 3, 4].map((i) => <div key={i} className="flex items-center gap-3 px-3 py-2.5"><div className="size-[42px] animate-pulse rounded-full bg-zinc-800" /><div className="flex-1 space-y-1.5"><div className="h-3 w-16 animate-pulse rounded bg-zinc-800" /><div className="h-2.5 w-24 animate-pulse rounded bg-zinc-800" /></div></div>)
        : top.map((t, i) => <CoinRow key={t.address} token={t} rank={i + 1} onOpen={openToken} />)}
    </div></section>;
}

/** Guardados (watchlist) con logo y precio en vivo. */
function Watchlist({ authenticated, userId }: { authenticated: boolean; userId: string | null }) {
  const { openToken } = useApp();
  const saved = useGetSavedTokens({ query: { enabled: authenticated, staleTime: 20_000, queryKey: [...getGetSavedTokensQueryKey(), userId ?? 'guest'] } });
  const mints = (saved.data ?? []).map((s) => s.tokenAddress).slice(0, 30);
  const batch = useTokenBatch(authenticated ? mints : []);
  if (!authenticated || !batch.data?.length) return null;
  return <section data-testid="watchlist"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Tu watchlist</p><h2 className="mb-2 mt-1 text-xl font-bold tracking-tight text-zinc-100">Guardados</h2>
    <div className="divide-y divide-zinc-800/60 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-1">{batch.data.map((t) => <CoinRow key={t.address} token={t} onOpen={openToken} />)}</div></section>;
}

function Explore({ setTab, notify, userId, authenticated }: { setTab: (tab: Tab) => void; notify: (message: string) => void; userId: string | null; authenticated: boolean }) {
  const market = useGetExploreTokens({ query: { refetchInterval: 20_000, staleTime: 10_000 } });
  const { verifiedTokens } = useApp();
  const [filter, setFilter] = useState<'todos' | 'nuevos' | 'subiendo' | 'volumen' | 'verificados' | 'lanzados'>('todos');
  const data = market.data ?? [];
  const totalVolume = data.reduce((sum, token) => sum + token.volume24h, 0);
  const DAY_MS = 24 * 3600_000;
  const filtered = useMemo(() => {
    const list = [...data];
    if (filter === 'nuevos') return list.filter((t) => t.pairCreatedAt && Date.now() - t.pairCreatedAt < 2 * DAY_MS).sort((a, b) => (b.pairCreatedAt ?? 0) - (a.pairCreatedAt ?? 0));
    if (filter === 'subiendo') return list.filter((t) => (t.change1h ?? t.change24h) > 0).sort((a, b) => (b.change1h ?? b.change24h) - (a.change1h ?? a.change24h));
    if (filter === 'volumen') return list.sort((a, b) => b.volume24h - a.volume24h);
    if (filter === 'verificados') return list.filter((t) => verifiedTokens.has(t.address));
    return list;
  }, [data, filter, verifiedTokens, DAY_MS]);
  const chips: { id: typeof filter; label: string }[] = [{ id: 'todos', label: 'Todos' }, { id: 'lanzados', label: 'Lanzados en CLEOPAD' }, { id: 'nuevos', label: 'Nuevos' }, { id: 'subiendo', label: 'Subiendo' }, { id: 'volumen', label: 'Volumen' }, { id: 'verificados', label: 'Verificados' }];
  return <div className="space-y-7">
    <InstallBanner />
    <section className="pt-3" data-testid="hero"><p className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-2.5 py-1 text-[11px] font-semibold text-zinc-400"><span className="size-1.5 rounded-full bg-lime-300" /> Launchpad de Solana en español</p><h1 className="mt-4 max-w-[360px] text-[34px] font-extrabold leading-[1.05] tracking-[-0.035em] text-zinc-50 text-balance">Lanza y opera memecoins de Solana, en tu idioma.</h1><p className="mt-3 max-w-[340px] text-[15px] leading-relaxed text-zinc-400">Precios en vivo, liquidez bloqueada en cada lanzamiento y sin comisión de CLEOPAD por lanzar.</p><div className="mt-5 grid grid-cols-2 gap-2"><button onClick={() => setTab('lanzar')} className="btn btn-primary py-3" data-testid="button-hero-launch"><Rocket size={16} /> Lanzar token</button><button onClick={() => document.getElementById('radar')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="btn btn-secondary py-3" data-testid="button-hero-explore"><Search size={16} /> Explorar tokens</button></div></section>
    <TokenSearch />
    <AnalyzeBox />
    <SubscribeCard />
    {SHOW_TRUST_COUNTER && <TrustCounter />}
    <ReferralBanner onOpen={() => setTab('perfil')} />
    <TopCoins tokens={data} loading={market.isLoading} />
    <Watchlist authenticated={authenticated} userId={userId} />
    <div className="grid grid-cols-2 gap-2"><StatPill icon={Search} value={market.isLoading ? '…' : String(data.length)} label="Pares activos" /><StatPill icon={TrendingUp} value={market.isLoading ? '…' : formatUsd(totalVolume)} label="Volumen 24h" /></div>
    <section id="radar" className="scroll-mt-24"><div className="mb-3"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Radar de hoy</p><h2 className="mt-1 text-xl font-bold tracking-tight text-zinc-100">Tokens nuevos y en movimiento</h2></div><div className="scrollbar-hide -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4" role="tablist" aria-label="Filtros del radar">{chips.map((c) => <button key={c.id} role="tab" aria-selected={filter === c.id} onClick={() => { feedback.tap(); setFilter(c.id); }} className={`shrink-0 rounded-full border px-3.5 py-2 text-xs font-bold transition ${filter === c.id ? 'border-lime-300 bg-lime-300 text-zinc-950' : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'}`} data-testid={`chip-${c.id}`}>{c.label}</button>)}</div>{filter === 'lanzados' ? <LaunchFeedView onCreate={() => setTab('lanzar')} /> : <TokenFeed tokens={filtered} isLoading={market.isLoading} isFetching={market.isFetching} error={market.error} refetch={() => void market.refetch()} notify={notify} userId={userId} authenticated={authenticated} title="Radar" />}</section>
    <section className="card p-5"><div><div className="mb-4 flex items-center justify-between"><div className="grid size-9 place-items-center rounded-xl bg-lime-300/10 text-lime-300"><Rocket size={18} /></div><span className="rounded-full border border-zinc-800 px-2.5 py-1 text-[10px] font-semibold text-zinc-400">Curva real en Solana</span></div><h2 className="text-xl font-bold tracking-tight text-zinc-100">Lanza tu moneda.</h2><p className="mt-1.5 max-w-[300px] text-sm leading-relaxed text-zinc-400">Nombre, imagen y listo: tu moneda cotiza en 1 minuto con liquidez bloqueada y comisiones para ti.</p><button onClick={() => setTab('lanzar')} className="btn btn-primary mt-4" data-testid="button-cta-launch">Lanzar ahora <ArrowUpRight size={15} /></button></div></section>
  </div>;
}

function Live({ notify, userId, authenticated }: { notify: (message: string) => void; userId: string | null; authenticated: boolean }) {
  const market = useGetLiveTokens({ query: { refetchInterval: 35_000, staleTime: 20_000 } });
  return <section className="space-y-7 pt-2">
    <div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500"><span className="size-1.5 animate-pulse-dot rounded-full bg-orange-300" /> Mercado en vivo</div><h1 className="text-4xl font-bold leading-[.95] tracking-[-0.06em] text-zinc-100">Lo que está<br /><span className="text-orange-300">pasando ahora.</span></h1><p className="mt-4 text-sm leading-relaxed text-zinc-500">Tendencias de Solana clasificadas por impulso público en DexScreener.</p></div>
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5"><div className="flex items-center justify-between"><div className="flex items-center gap-2 text-xs font-bold text-zinc-200"><span className="size-2 animate-pulse-dot rounded-full bg-lime-300" /> Datos de DexScreener</div><span className="font-mono text-[10px] text-zinc-600">actualización automática · 35 s</span></div><p className="mt-4 text-xs leading-relaxed text-zinc-500">Sin contadores de audiencia ni actividad inventada; solo datos de mercado públicos.</p></div>
    <div><h2 className="mb-3 text-xl font-bold text-zinc-100">Tokens en tendencia</h2><TokenFeed tokens={market.data} isLoading={market.isLoading} isFetching={market.isFetching} error={market.error} refetch={() => void market.refetch()} notify={notify} userId={userId} authenticated={authenticated} title="Live" /></div>
  </section>;
}

function Calls({ notify, userId, authenticated, focusCallId }: { notify: (message: string) => void; userId: string | null; authenticated: boolean; focusCallId: number | null }) {
  const { user, login } = usePrivy();
  const { verifiedUsers, adminIds, fees, requestPay, wallet: myWallet, openToken, username: myUsername } = useApp();
  const queryClient = useQueryClient();
  const [view, setView] = useState<'feed' | 'following' | 'ranking' | 'traders'>('feed');
  const callsQuery = useGetCalls({ feed: view === 'following' ? 'following' : undefined, query: { enabled: view !== 'ranking' && view !== 'traders' && (view === 'feed' || authenticated), refetchInterval: 30_000, staleTime: 10_000, queryKey: [...getGetCallsQueryKey(), view, userId ?? 'guest'] } });
  const savedQuery = useGetSavedTokens({ query: { enabled: authenticated, staleTime: 20_000, queryKey: [...getGetSavedTokensQueryKey(), userId ?? 'guest'] } });
  const createCall = useCreateCall();
  const likeCall = useLikeCall();
  const unlikeCall = useUnlikeCall();
  const [filter, setFilter] = useState<CallsFilter>('all');
  const [text, setText] = useState('');
  const [tag, setTag] = useState('');
  const [tokenAddress, setTokenAddress] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busyCall, setBusyCall] = useState<number | null>(null);
  const savedAddresses = new Set((savedQuery.data ?? []).map((token) => token.tokenAddress));

  const visibleCalls = useMemo(() => (callsQuery.data ?? []).filter((call) => {
    if (filter === 'new') return Date.now() - new Date(call.createdAt).getTime() <= 24 * 60 * 60 * 1000;
    if (filter === 'saved') return Boolean(call.tokenAddress && savedAddresses.has(call.tokenAddress));
    return true;
  }), [callsQuery.data, filter, savedQuery.data]);

  const [focused, setFocused] = useState<Call | null>(null);
  useEffect(() => {
    if (!focusCallId) { setFocused(null); return; }
    if ((callsQuery.data ?? []).some((c) => c.id === focusCallId)) { setFocused(null); return; }
    let alive = true;
    fetchCall(focusCallId).then((c) => { if (alive) setFocused(c); }).catch(() => { if (alive) setFocused(null); });
    return () => { alive = false; };
  }, [focusCallId, callsQuery.data]);

  useEffect(() => {
    if (!focusCallId) return;
    const el = document.querySelector(`[data-testid="card-call-${focusCallId}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusCallId, visibleCalls, focused]);

  const feedCalls = useMemo(() => {
    if (!focused) return visibleCalls;
    if (visibleCalls.some((c) => c.id === focused.id)) return visibleCalls;
    return [focused, ...visibleCalls];
  }, [visibleCalls, focused]);

  const mints = useMemo(() => [...new Set(feedCalls.map((c) => c.tokenAddress).filter((m): m is string => Boolean(m)))].slice(0, 30), [feedCalls]);
  const batch = useTokenBatch(mints);
  const caps = useMemo(() => new Map((batch.data ?? []).map((t) => [t.address, t.marketCap])), [batch.data]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!authenticated) {
      void login();
      return;
    }
    try {
      const handle = myUsername
        ? `@${myUsername.replace(/^@/, '')}`
        : user?.twitter?.username
          ? `@${user.twitter.username}`
          : undefined;
      const embeddedWallet = user?.linkedAccounts.find((account) => account.type === 'wallet' && account.chainType === 'solana' && account.walletClientType === 'privy');
      const solanaWallet = (embeddedWallet as { address?: string } | undefined)?.address ?? (user?.wallet?.chainType === 'solana' ? user.wallet.address : null);
      await createCall.mutateAsync({ data: {
        authorHandle: handle?.slice(0, 48),
        wallet: solanaWallet,
        text: text.trim(),
        tag: tag.trim() ? `$${tag.trim().replace(/^\$/, '').toUpperCase()}` : null,
        tokenAddress: tokenAddress.trim() || null,
      } });
      setText('');
      setTag('');
      setTokenAddress('');
      await queryClient.invalidateQueries({ queryKey: getGetCallsQueryKey() });
      notify('Call publicada');
    } catch (error) {
      setFormError(readableError(error, 'No se pudo publicar la call'));
    }
  };

  const toggleLike = async (call: Call) => {
    if (!authenticated) {
      notify('Conecta tu wallet para dar like');
      return;
    }
    setBusyCall(call.id);
    try {
      if (call.isLiked) await unlikeCall.mutateAsync({ callId: call.id });
      else await likeCall.mutateAsync({ callId: call.id });
      await queryClient.invalidateQueries({ queryKey: getGetCallsQueryKey() });
    } catch (error) {
      notify(readableError(error, 'No se pudo actualizar el like'));
    } finally {
      setBusyCall(null);
    }
  };

  const filters: { id: CallsFilter; label: string; testId: string }[] = [
    { id: 'all', label: 'Todas', testId: 'filter-calls-all' },
    { id: 'new', label: 'Nuevas', testId: 'filter-calls-new' },
    { id: 'saved', label: 'Guardadas', testId: 'filter-calls-saved' },
  ];

  return <section className="space-y-6 pt-2">
    <div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500"><MessageCircle size={14} /> Señales de la comunidad</div><h1 className="text-4xl font-bold leading-[.95] tracking-[-0.06em] text-zinc-100">Calls sin<br /><span className="text-lime-300">ruido.</span></h1><p className="mt-4 text-sm leading-relaxed text-zinc-500">Publicaciones reales, vinculadas a una sesión verificada de Privy.</p></div>
    {authenticated ? <form onSubmit={submit} className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4" data-testid="form-create-call">
      <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Tu tesis</span><textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={1200} rows={4} placeholder="¿Qué estás viendo en el mercado?" className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-300" required data-testid="input-call-text" /></label>
      <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
        <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Ticker <span className="font-normal text-zinc-600">· opcional</span></span><input value={tag} onChange={(event) => setTag(event.target.value.slice(0, 28))} placeholder="BONK" className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 font-mono text-xs uppercase text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-300" data-testid="input-call-tag" /></label>
        <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Dirección <span className="font-normal text-zinc-600">· opcional</span></span><input value={tokenAddress} onChange={(event) => setTokenAddress(event.target.value.trim().slice(0, 64))} placeholder="Mint address Solana" className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 font-mono text-xs text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-300" data-testid="input-call-address" /></label>
      </div>
      {formError && <p className="text-xs leading-relaxed text-red-200" role="alert">{formError}</p>}
      <button type="submit" disabled={createCall.isPending || !text.trim()} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 disabled:opacity-50" data-testid="button-submit-call">{createCall.isPending ? <LoaderCircle size={15} className="animate-spin" /> : <Send size={15} />} Publicar call</button>
    </form> : <button onClick={() => void login()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-lime-300/30 bg-lime-300/10 py-3 text-sm font-bold text-lime-200" data-testid="button-login-to-call"><LogIn size={15} /> Conecta Privy para publicar y dar like</button>}
    <div className="flex gap-1 rounded-2xl border border-zinc-800 bg-zinc-950 p-1" data-testid="calls-views">{([['feed', 'Feed'], ['following', 'Siguiendo'], ['ranking', 'Callers'], ['traders', 'Traders']] as const).map(([id, label]) => <button key={id} onClick={() => setView(id)} className={`flex-1 rounded-xl py-2.5 text-xs font-bold transition ${view === id ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-500 hover:text-zinc-200'}`} data-testid={`calls-view-${id}`}>{label}</button>)}</div>
    {view === 'ranking' ? <Leaderboard /> : view === 'traders' ? <TopTraders /> : view === 'following' && !authenticated ? <p className="rounded-2xl border border-zinc-800 p-5 text-center text-sm text-zinc-500">Conecta tu wallet para ver las calls de quienes sigues.</p> : <>
    <div className="flex gap-2 overflow-x-auto pb-1">{filters.map(({ id, label, testId }) => <button key={id} onClick={() => setFilter(id)} className={`rounded-full px-4 py-2 text-xs font-semibold ${filter === id ? 'bg-lime-300 text-zinc-950' : 'border border-zinc-800 text-zinc-500 hover:border-zinc-600 hover:text-zinc-200'}`} data-testid={testId}>{label}</button>)}</div>
    {filter === 'saved' && <p className="text-[10px] text-zinc-600">Muestra calls asociadas a tokens que tienes guardados.</p>}
    {callsQuery.isLoading ? <MarketSkeleton /> : callsQuery.error ? <MarketError retry={() => void callsQuery.refetch()} message={readableError(callsQuery.error, 'No se pudieron cargar las calls')} /> : feedCalls.length === 0 ? <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 text-center" data-testid="calls-empty"><MessageCircle className="mx-auto text-zinc-700" size={23} /><p className="mt-3 text-sm font-semibold text-zinc-300">{filter === 'all' ? 'Sé el primero en publicar' : filter === 'new' ? 'No hay calls nuevas en las últimas 24 horas' : 'Aún no hay calls de tus tokens guardados'}</p>{view === 'following' && <p className="mt-1 text-xs text-zinc-600">Sigue a traders desde el Ranking o desde sus calls.</p>}<p className="mt-1 text-xs text-zinc-600">{filter === 'all' ? 'Comparte una tesis real con la comunidad.' : 'Prueba otro filtro o guarda un token desde Explorar.'}</p></div> : <div className="space-y-3">{feedCalls.map((call) => <article key={call.id} className={`rounded-2xl border bg-zinc-900/70 p-4 ${focusCallId === call.id ? 'border-lime-300/50 ring-1 ring-lime-300/30' : 'border-zinc-800'}`} data-testid={`card-call-${call.id}`}>
      <div className="flex items-start gap-3"><Avatar src={call.authorAvatar} seed={call.authorId} size={36} founder={Boolean(call.isFounder) || adminIds.has(call.authorId)} className="rounded-full border border-zinc-700" /><div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="max-w-[150px] truncate text-sm font-bold text-zinc-100" data-testid={`call-author-${call.id}`}>{call.authorHandle}</p>{(call.isFounder || adminIds.has(call.authorId)) ? <FounderBadge compact /> : verifiedUsers.has(call.authorId) && <VerifiedBadge size={15} />}{call.boosted && <span className="inline-flex items-center gap-1 rounded-full bg-lime-300/15 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider text-lime-300" data-testid={`badge-boosted-${call.id}`}><Pin size={9} /> Destacada</span>}<FollowButton userId={call.authorId} /><span className="size-1 rounded-full bg-zinc-700" /><p className="text-[10px] text-zinc-600">{new Date(call.createdAt).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</p></div>
        <p className="mt-3 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-300">{call.text}</p>
        {call.tag && <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-lime-300/10 py-1 pl-1 pr-2.5 font-mono text-[11px] font-medium text-lime-300">{call.tokenAddress && <TokenLogo mint={call.tokenAddress} symbol={call.tokenSymbol ?? call.tag.replace('$', '')} size={18} />}{!call.tokenAddress && <span className="w-1.5" />}{call.tag}</span>}
        {call.tokenAddress && <button onClick={() => openToken({ address: call.tokenAddress as string, pairAddress: '', name: call.tokenSymbol ?? 'Token', symbol: call.tokenSymbol ?? (call.tag ?? '').replace('$', '') ?? '?', priceUsd: 0, change24h: 0, volume24h: 0, liquidityUsd: 0, marketCap: null, imageUrl: null })} className="ml-2 mt-3 inline-flex items-center gap-1 rounded-md bg-lime-300 px-2 py-1 text-[10px] font-bold text-zinc-950" data-testid={`button-trade-call-${call.id}`}><Zap size={11} /> Operar</button>}
        {call.priceAtCall ? <p className="mt-2 text-[10px] text-zinc-600">Precio al publicar: <span className="font-mono text-zinc-400">{formatPrice(call.priceAtCall)}</span></p> : null}
        {call.tokenAddress && <p className="mt-2 font-mono text-[10px] text-zinc-600">{shortAddress(call.tokenAddress, 7, 5)}</p>}
        <CallSocial call={call} busy={busyCall === call.id} onLike={() => void toggleLike(call)} marketCap={call.tokenAddress ? (caps.get(call.tokenAddress) ?? null) : null} autoOpen={focusCallId === call.id} extra={userId && call.authorId === userId && !call.boosted ? <button onClick={() => requestPay({ kind: 'boost', title: 'Destacar call', description: 'Tu call aparece fijada arriba del feed durante 7 días.', intentBody: { kind: 'boost', callId: call.id }, submit: ({ wallet, signature }) => boostCall(call.id, { wallet, signature }), onDone: () => void queryClient.invalidateQueries({ queryKey: getGetCallsQueryKey() }) })} disabled={!fees?.configured} className="flex items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-lime-300 disabled:cursor-not-allowed disabled:text-zinc-600" data-testid={`button-boost-${call.id}`}><Pin size={14} /> Destacar · {feeLabel(fees, 'boost')}</button> : null} />
      </div></div>
    </article>)}</div>}
    </>}
  </section>;
}

function DraftCard({ draft }: { draft: LaunchDraft }) {
  const { fees, requestPay } = useApp();
  const queryClient = useQueryClient();
  return <article className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4" data-testid={`card-draft-${draft.id}`}>
    <div className="flex items-center gap-3">{draft.logo ? <img src={draft.logo} alt="" className="size-12 rounded-xl object-cover" /> : <div className="grid size-12 place-items-center rounded-xl bg-lime-300 text-lg font-bold text-zinc-950">{draft.symbol.slice(0, 1)}</div>}<div className="min-w-0"><p className="truncate font-semibold text-zinc-100">{draft.name}</p><p className="font-mono text-xs text-lime-300">${draft.symbol}</p></div><span className="ml-auto rounded-full border border-amber-300/20 bg-amber-300/5 px-2 py-1 text-[9px] font-bold uppercase tracking-wider text-amber-200">Borrador</span></div>
    <p className="mt-3 whitespace-pre-wrap text-xs leading-relaxed text-zinc-500">{draft.description || 'Sin descripción.'}</p><p className="mt-3 text-[10px] text-zinc-600">Guardado {new Date(draft.createdAt).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}</p>
    {draft.submittedAt ? <p className="mt-3 flex items-center gap-1.5 rounded-lg bg-lime-300/10 px-3 py-2 text-[11px] font-semibold text-lime-300" data-testid={`draft-submitted-${draft.id}`}><Check size={13} /> Enviado a revisión</p> : <button onClick={() => requestPay({ kind: 'launch', title: 'Enviar a revisión', description: 'Envías este borrador al equipo de CLEOPAD para revisión. Sigue sin crearse ningún token: solo se paga la comisión de envío.', intentBody: { kind: 'launch', draftId: draft.id }, submit: ({ wallet, signature }) => submitLaunchDraft(draft.id, { wallet, signature }), onDone: () => void queryClient.invalidateQueries({ queryKey: getGetLaunchDraftsQueryKey() }) })} disabled={!fees?.configured} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-lime-300/30 py-2.5 text-xs font-bold text-lime-300 disabled:cursor-not-allowed disabled:border-zinc-800 disabled:text-zinc-600" data-testid={`button-submit-draft-${draft.id}`}><Coins size={14} /> Enviar a revisión · {feeLabel(fees, 'launch')}</button>}
  </article>;
}

function Launch({ notify, userId, authenticated }: { notify: (message: string) => void; userId: string | null; authenticated: boolean }) {
  const { login } = usePrivy();
  const queryClient = useQueryClient();
  const drafts = useGetLaunchDrafts({ query: { enabled: authenticated, staleTime: 15_000, queryKey: [...getGetLaunchDraftsQueryKey(), userId ?? 'guest'] } });
  const createDraft = useCreateLaunchDraft();
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [description, setDescription] = useState('');
  const [logo, setLogo] = useState<string | null>(null);
  const [savedDraft, setSavedDraft] = useState<LaunchDraft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const handleLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFormError('El logo debe ser una imagen.');
      return;
    }
    if (file.size > 150_000) {
      setFormError('El logo debe pesar menos de 150 KB para guardarlo dentro del borrador.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogo(reader.result);
        setFormError(null);
      }
    };
    reader.onerror = () => setFormError('No se pudo leer el archivo de imagen.');
    reader.readAsDataURL(file);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!authenticated) {
      void login();
      return;
    }
    try {
      const result = await createDraft.mutateAsync({ data: {
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        description: description.trim(),
        logo,
      } });
      setSavedDraft(result);
      setName('');
      setSymbol('');
      setDescription('');
      setLogo(null);
      await queryClient.invalidateQueries({ queryKey: getGetLaunchDraftsQueryKey() });
      notify('Borrador guardado');
    } catch (error) {
      setFormError(readableError(error, 'No se pudo guardar el borrador'));
    }
  };

  return <section className="animate-fade-up space-y-7 pt-2">
    <div><div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500"><Rocket size={14} /> Crea tu señal</div><h1 className="text-4xl font-bold leading-[.95] tracking-[-0.06em] text-zinc-100">Prepara un<br /><span className="text-lime-300">borrador.</span></h1><p className="mt-4 max-w-[320px] text-sm leading-relaxed text-zinc-500">Guarda los datos de tu proyecto en tu cuenta Privy. Esto no crea un token ni envía una transacción.</p></div>
    {savedDraft && <div className="rounded-2xl border border-lime-300/25 bg-lime-300/10 p-4" role="status" data-testid="launch-draft-success"><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-lime-300">Borrador guardado</p><p className="mt-2 text-sm leading-relaxed text-zinc-200"><strong>{savedDraft.name} (${savedDraft.symbol})</strong> quedó guardado. No se ha creado ningún token ni se ha gastado dinero.</p></div>}
    {!authenticated && <button onClick={() => void login()} className="flex w-full items-center justify-center gap-2 rounded-xl border border-lime-300/30 bg-lime-300/10 py-3 text-sm font-bold text-lime-200"><LogIn size={15} /> Conecta Privy para guardar borradores</button>}
    <form onSubmit={submit} className="space-y-4">
      <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Nombre del proyecto</span><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Miso Protocol" maxLength={80} className="w-full rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-300" data-testid="input-project-name" required /></label>
      <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Símbolo</span><div className="flex items-center rounded-xl border border-zinc-800 bg-zinc-900 focus-within:border-lime-300"><span className="pl-4 font-mono text-sm text-lime-300">$</span><input value={symbol} onChange={(event) => setSymbol(event.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 12))} placeholder="MISO" className="w-full bg-transparent px-2 py-3 font-mono text-sm uppercase text-zinc-100 outline-none placeholder:text-zinc-600" data-testid="input-project-ticker" required /></div></label>
      <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Descripción <span className="font-normal text-zinc-600">· opcional</span></span><textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="¿Qué estás construyendo?" rows={4} maxLength={1000} className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-300" data-testid="input-project-description" /></label>
      <div><span className="mb-2 block text-xs font-semibold text-zinc-300">Logo <span className="font-normal text-zinc-600">· opcional · máximo 150 KB</span></span><label className="flex min-h-[96px] cursor-pointer items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-700 bg-zinc-900/70 p-4 text-center hover:border-lime-300">{logo ? <img src={logo} alt="Vista previa del logo" className="size-16 rounded-xl object-cover" /> : <><div className="grid size-10 place-items-center rounded-xl bg-zinc-800 text-zinc-400"><ImagePlus size={18} /></div><div><p className="text-xs font-semibold text-zinc-300">Selecciona una imagen</p><p className="mt-1 text-[10px] text-zinc-600">PNG, JPG o WebP</p></div></>}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogo} className="hidden" data-testid="input-project-logo" /></label></div>
      {formError && <p className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs leading-relaxed text-red-200" role="alert">{formError}</p>}
      <button type="submit" className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3.5 text-sm font-bold text-zinc-950 transition hover:bg-lime-200 disabled:opacity-50" disabled={createDraft.isPending || !name.trim() || !symbol.trim() || !authenticated} data-testid="button-submit-launch">{createDraft.isPending ? <><LoaderCircle size={16} className="animate-spin" /> Guardando...</> : <><Save size={16} /> Guardar borrador</>}</button>
      <p className="flex items-center justify-center gap-1.5 text-center text-[10px] text-zinc-600"><ShieldCheck size={12} /> No se crea ningún token ni se envía una transacción</p>
    </form>
    <section className="space-y-3"><div className="flex items-end justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Tu cuenta</p><h2 className="mt-1 text-xl font-bold text-zinc-100">Borradores guardados</h2></div><span className="font-mono text-xs text-zinc-600">{drafts.data?.length ?? 0}</span></div>
      {!authenticated ? <p className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-xs text-zinc-500">Conecta Privy para consultar tus borradores guardados.</p> : drafts.isLoading ? <p className="flex items-center gap-2 py-4 text-xs text-zinc-500"><LoaderCircle size={14} className="animate-spin" /> Cargando borradores...</p> : drafts.error ? <div className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs text-red-200" role="alert">{readableError(drafts.error, 'No se pudieron cargar los borradores')} <button onClick={() => void drafts.refetch()} className="ml-2 font-semibold underline">Reintentar</button></div> : drafts.data?.length ? <div className="space-y-3">{drafts.data.map((draft) => <DraftCard key={draft.id} draft={draft} />)}</div> : <p className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-xs text-zinc-500">Todavía no guardaste borradores.</p>}
    </section>
  </section>;
}

function Profile({ notify, userId }: { notify: (message: string) => void; userId: string | null }) {
  const { ready, authenticated, user, login } = usePrivy();
  const email = user?.email?.address;
  const twitter = user?.twitter;
  const solanaAccount = user?.linkedAccounts.find((account) => account.type === 'wallet' && account.chainType === 'solana' && account.walletClientType === 'privy');
  const wallet = (solanaAccount as { address?: string } | undefined)?.address ?? (user?.wallet?.chainType === 'solana' ? user.wallet.address : undefined);
  const shortWallet = wallet ? `${wallet.slice(0, 5)}...${wallet.slice(-4)}` : undefined;
  const queryClient = useQueryClient();
  const { isAdmin, role, fees, requestPay, permissions } = useApp();
  const verifiedSelf = Boolean(role?.verified);
  const myRequests = useMyVerificationRequests(authenticated, userId);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [avatarUrl, setAvatarUrl] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [isLoadingProfile, setIsLoadingProfile] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [avatarUploadError, setAvatarUploadError] = useState<string | null>(null);
  const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);
  const avatarFileInputRef = useRef<HTMLInputElement>(null);
  const activeWalletRef = useRef(wallet);
  const balance = useGetSolanaBalance(wallet ?? '', { query: { enabled: authenticated && Boolean(wallet), refetchInterval: 30_000, staleTime: 15_000 } });
  const savedTokens = useGetSavedTokens({ query: { enabled: authenticated, staleTime: 20_000, queryKey: [...getGetSavedTokensQueryKey(), userId ?? 'guest'] } });
  const userCalls = useGetCalls({ query: { enabled: authenticated, staleTime: 20_000, queryKey: [...getGetCallsQueryKey(), userId ?? 'guest'] } });

  useEffect(() => {
    activeWalletRef.current = wallet;
  }, [wallet]);

  useEffect(() => {
    let isCurrent = true;
    if (!authenticated || !wallet) {
      setProfile(null);
      setAvatarUrl('');
      setUsername('');
      setBio('');
      setIsEditing(false);
      setIsLoadingProfile(false);
      setLoadError(null);
      setSaveError(null);
      setAvatarUploadError(null);
      return () => { isCurrent = false; };
    }

    setIsLoadingProfile(true);
    setLoadError(null);
    setSaveError(null);
    setAvatarUploadError(null);
    setProfile(null);
    setAvatarUrl('');
    setUsername('');
    setBio('');
    const loadProfile = async () => {
      try {
        const savedProfile = await fetchProfile();
        if (!isCurrent) return;
        setProfile(savedProfile);
        setAvatarUrl(savedProfile?.avatar_url ?? '');
        setUsername(savedProfile?.username ?? '');
        setBio(savedProfile?.bio ?? '');
        setIsEditing(!savedProfile);
      } catch (error) {
        if (!isCurrent) return;
        setLoadError(readableError(error, 'No se pudo cargar el perfil.'));
        setIsEditing(true);
      } finally {
        if (isCurrent) setIsLoadingProfile(false);
      }
    };
    void loadProfile();
    return () => { isCurrent = false; };
  }, [authenticated, wallet]);

  const uploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    const uploadWallet = wallet;
    if (!file || !uploadWallet || !user?.id) return;
    if (!file.type.startsWith('image/')) {
      setAvatarUploadError('Selecciona un archivo de imagen.');
      input.value = '';
      return;
    }
    if (file.size > 5_000_000) {
      setAvatarUploadError('La imagen debe pesar menos de 5 MB.');
      input.value = '';
      return;
    }

    setAvatarUploadError(null);
    setSaveError(null);
    setIsUploadingAvatar(true);
    try {
      const { url } = await uploadAvatarRequest(file);
      if (activeWalletRef.current !== uploadWallet) return;
      setAvatarUrl(url);
      setAvatarLoadFailed(false);
      notify('Foto subida. Pulsa Guardar Perfil para aplicar el cambio.');
    } catch (error) {
      if (activeWalletRef.current !== uploadWallet) return;
      setAvatarUploadError(readableError(error, 'No se pudo subir la imagen.'));
    } finally {
      input.value = '';
      if (activeWalletRef.current === uploadWallet) setIsUploadingAvatar(false);
    }
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!wallet || isUploadingAvatar) return;
    setIsSavingProfile(true);
    setSaveError(null);
    const updatedProfile: UserProfile = {
      wallet_address: wallet,
      avatar_url: avatarUrl.trim() || null,
      username: username.trim() || null,
      bio: bio.trim() || null,
    };
    try {
      const savedProfile = await saveProfileRequest(updatedProfile);
      setProfile(savedProfile);
      queryClient.setQueryData(getMyProfileKey(userId), savedProfile);
      feedback.success();
      setIsEditing(false);
      notify('Perfil guardado');
    } catch (error) {
      setSaveError(readableError(error, 'No se pudo guardar el perfil.'));
    } finally {
      setIsSavingProfile(false);
    }
  };

  if (!authenticated) return <section className="space-y-7 pt-2"><div className="grid size-16 place-items-center rounded-2xl border border-lime-300/30 bg-lime-300/10 text-lime-300"><UserRound size={28} /></div><div><p className="text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500">Tu espacio</p><h1 className="mt-2 text-4xl font-bold leading-[.95] tracking-[-0.06em] text-zinc-100">Conecta tu<br /><span className="text-lime-300">billetera.</span></h1><p className="mt-4 max-w-[320px] text-sm leading-relaxed text-zinc-500">Guarda tokens, publica calls y consulta tu perfil de Solana.</p></div><div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5"><div className="flex items-center gap-3"><div className="grid size-11 place-items-center rounded-xl bg-zinc-800 text-zinc-500"><WalletCards size={20} /></div><div><p className="text-sm font-bold text-zinc-200">Perfil desconectado</p><p className="mt-1 text-xs text-zinc-600">Los datos personales no se muestran</p></div></div><button onClick={() => void login()} disabled={!ready} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 disabled:opacity-50" data-testid="button-profile-connect"><LogIn size={16} /> Conectar con Privy</button></div></section>;

  const initials = (profile?.username || twitter?.username || 'CL').slice(0, 2).toUpperCase();
  const displayName = profile?.username || twitter?.name || (twitter?.username ? `@${twitter.username}` : null) || 'Explorador';
  const displaySub = twitter?.username ? `@${twitter.username}` : (profile?.username ? `@${profile.username}` : null);
  const isMod = role?.isModerator === true;
  return <section className="space-y-7 pt-2">
    <div className="flex items-start justify-between"><div><div className={`grid size-16 place-items-center overflow-hidden rounded-2xl bg-lime-300 text-xl font-bold text-zinc-950 ${isAdmin ? 'ring-[3px] ring-amber-300 ring-offset-[3px] ring-offset-[#0A0B0D]' : verifiedSelf ? 'ring-2 ring-sky-300 ring-offset-2 ring-offset-[#0A0B0D]' : ''}`} data-testid="profile-avatar-frame"><Avatar src={profile?.avatar_url} seed={userId ?? initials} size={64} founder={isAdmin} className="size-full rounded-none" /></div>{isAdmin ? <div className="mt-4"><FounderBadge /></div> : isMod ? <p className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-fuchsia-300/40 bg-fuchsia-400/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-fuchsia-200" data-testid="badge-moderator"><ShieldCheck size={12} /> Moderador</p> : <p className="mt-4 text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-500">Perfil conectado</p>}<h1 className={`mt-2 flex items-center gap-2 text-3xl font-bold tracking-[-0.05em] ${isAdmin ? 'bg-gradient-to-r from-amber-200 via-yellow-100 to-amber-400 bg-clip-text text-transparent' : 'text-zinc-100'}`}>{displayName}{verifiedSelf && !isAdmin && <VerifiedBadge size={22} />}</h1>{displaySub && <p className="mt-1 text-sm text-zinc-500">{displaySub}</p>}</div><button onClick={() => notify('La sesión y los métodos de acceso se administran en Privy')} className="grid size-10 place-items-center rounded-xl border border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:text-zinc-100" data-testid="button-profile-settings" aria-label="Preferencias"><Settings2 size={17} /></button></div>
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4"><div className="mb-4"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Tu identidad on-chain</p><h2 className="mt-1 text-lg font-bold text-zinc-100">Perfil permanente</h2><p className="mt-1 text-xs leading-relaxed text-zinc-500">Tu perfil se guarda asociado a tu wallet Solana.</p></div>
      {isLoadingProfile ? <div className="flex items-center gap-2 py-6 text-sm text-zinc-400" role="status" data-testid="profile-loading"><LoaderCircle size={17} className="animate-spin text-lime-400" /> Cargando perfil...</div> : !wallet ? <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-relaxed text-amber-200" role="status" data-testid="profile-wallet-missing">No encontramos una wallet Solana vinculada a esta sesión.</p> : isEditing ? <form onSubmit={saveProfile} className="space-y-4" data-testid="form-edit-profile">
        <div className="flex flex-col items-center pb-1"><button type="button" onClick={() => avatarFileInputRef.current?.click()} disabled={isUploadingAvatar} aria-label="Subir o cambiar foto de perfil" className="group relative grid size-24 place-items-center overflow-hidden rounded-full border-2 border-lime-400/50 bg-zinc-800 text-lime-300 transition hover:border-lime-300 hover:brightness-110 disabled:cursor-wait" data-testid="button-upload-profile-avatar">{avatarUrl.trim() && !avatarLoadFailed ? <img src={avatarUrl.trim()} alt="Vista previa circular de la foto de perfil" className="size-full object-cover" onError={() => setAvatarLoadFailed(true)} data-testid="img-profile-preview" /> : <UserRound size={34} />}<span className="absolute bottom-0 right-0 grid size-7 place-items-center rounded-full border-2 border-zinc-900 bg-lime-400 text-zinc-950 shadow-lg transition group-hover:scale-110"><ImagePlus size={13} strokeWidth={2.5} /></span></button><input ref={avatarFileInputRef} type="file" accept="image/*" onChange={uploadAvatar} className="sr-only" data-testid="input-profile-avatar-file" />{isUploadingAvatar ? <p className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-lime-300" role="status" data-testid="avatar-uploading"><LoaderCircle size={13} className="animate-spin" /> Subiendo imagen...</p> : <p className="mt-2 text-[10px] text-zinc-600">Toca la foto para cambiarla</p>}</div>
        <div><span className="mb-2 block text-xs font-semibold text-zinc-300">O elige un avatar de CLEOPAD</span><AvatarPicker value={avatarUrl.startsWith('/avatars/') ? avatarUrl : null} onChange={(src) => { setAvatarUrl(src); setAvatarLoadFailed(false); }} seed={userId ?? ''} compact /></div>
        <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Nombre de usuario</span><input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Tu username" maxLength={32} className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-400" data-testid="input-profile-username" /></label>
        <label className="block"><span className="mb-2 block text-xs font-semibold text-zinc-300">Biografía</span><textarea value={bio} onChange={(event) => setBio(event.target.value)} placeholder="Cuéntale a la comunidad quién eres..." rows={4} maxLength={240} className="w-full resize-none rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-lime-400" data-testid="input-profile-bio" /><span className="mt-1 block text-right text-[10px] text-zinc-600">{bio.length}/240</span></label>
        {loadError && <p className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-relaxed text-amber-200" role="status" data-testid="profile-load-error">No se pudo cargar el perfil existente: {loadError}</p>}{avatarUploadError && <p className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs leading-relaxed text-red-200" role="alert" data-testid="avatar-upload-error">No se pudo subir la foto: {avatarUploadError}</p>}{saveError && <p className="rounded-xl border border-red-400/20 bg-red-400/5 p-3 text-xs leading-relaxed text-red-200" role="alert" data-testid="profile-save-error">No se pudo guardar: {saveError}</p>}
        <button type="submit" disabled={isSavingProfile || isUploadingAvatar} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-400 py-3.5 text-sm font-bold text-zinc-950 transition hover:bg-lime-300 disabled:cursor-not-allowed disabled:opacity-60" data-testid="button-save-profile">{isSavingProfile ? <><LoaderCircle size={16} className="animate-spin" /> Guardando...</> : <><Save size={16} /> Guardar Perfil</>}</button>
        {profile && <button type="button" onClick={() => { setAvatarUrl(profile.avatar_url ?? ''); setUsername(profile.username ?? ''); setBio(profile.bio ?? ''); setSaveError(null); setIsEditing(false); }} className="w-full rounded-xl border border-zinc-800 py-3 text-xs font-semibold text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200" data-testid="button-cancel-profile-edit">Cancelar</button>}
      </form> : profile ? <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4" data-testid="profile-saved-view"><div className="flex items-center gap-3"><Avatar src={profile.avatar_url} seed={userId ?? 'x'} size={48} founder={isAdmin} className="rounded-full" /><p className="text-sm font-bold text-zinc-100">{profile.username || 'Sin username'}</p></div><p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-zinc-400">{profile.bio || 'Aún no agregaste una biografía.'}</p><button onClick={() => setIsEditing(true)} className="mt-4 w-full rounded-xl border border-zinc-700 py-3 text-xs font-bold text-zinc-200 transition hover:border-lime-400 hover:text-lime-300" data-testid="button-edit-profile">Editar Perfil</button></div> : null}
    </div>
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4"><div className="flex items-center justify-between"><div className="flex items-center gap-2 text-xs font-semibold text-zinc-400"><CircleDollarSign size={15} className="text-lime-300" /> Saldo de SOL</div><div className="flex items-center gap-2"><span className="rounded-full bg-lime-300/10 px-2 py-1 text-[10px] font-bold text-lime-300">Mainnet</span><button onClick={() => void balance.refetch()} disabled={!wallet || balance.isFetching} className="grid size-7 place-items-center rounded-lg text-zinc-500 hover:bg-zinc-800 hover:text-lime-300 disabled:opacity-50" aria-label="Actualizar saldo" data-testid="button-refresh-balance"><TrendingUp size={14} /></button></div></div>{balance.isLoading ? <p className="mt-5 flex items-center gap-2 font-mono text-2xl text-zinc-400" data-testid="text-balance"><LoaderCircle size={17} className="animate-spin text-lime-300" /> Consultando</p> : balance.error ? <div className="mt-4"><p className="font-mono text-xl text-red-200" data-testid="text-balance-error">Saldo no disponible</p><p className="mt-2 text-[10px] leading-relaxed text-red-200/70">{readableError(balance.error, 'Error de RPC')}</p><button onClick={() => void balance.refetch()} className="mt-3 text-xs font-semibold text-lime-300">Reintentar</button></div> : balance.data ? <><p className="mt-5 font-mono text-3xl text-zinc-100" data-testid="text-balance">{balance.data.sol.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 9 })} <span className="text-lg text-zinc-500">SOL</span></p><p className="mt-1 text-[10px] text-zinc-600">Wallet embebida de Privy · {shortAddress(balance.data.address, 5, 4)}</p></> : <p className="mt-4 text-xs text-zinc-600">No se encontró una wallet Solana embebida.</p>}</div>
    <div className="space-y-1.5"><DepositButton testId="button-deposit-profile" /><DepositNote className="px-1" /></div>
    <div className="space-y-2"><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-600">Identidad</p>{email && <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-3"><span className="text-xs text-zinc-500">Email</span><span className="max-w-[210px] truncate text-xs text-zinc-200" data-testid="text-profile-email">{email}</span></div>}{twitter && <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-3"><span className="text-xs text-zinc-500">Twitter</span><span className="text-xs text-zinc-200" data-testid="text-profile-twitter">@{twitter.username || twitter.name || twitter.subject}</span></div>}{wallet && <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/70 px-3 py-3"><span className="text-xs text-zinc-500">Wallet Solana</span><span className="font-mono text-xs text-lime-300" data-testid="text-profile-wallet">{shortWallet}</span></div>}</div>
    <div className="grid grid-cols-2 gap-2"><StatPill icon={Heart} value={savedTokens.data ? String(savedTokens.data.length) : '—'} label="Guardados" /><StatPill icon={MessageCircle} value={userCalls.data ? String(userCalls.data.filter((call) => call.authorId === userId).length) : '—'} label="Calls publicadas" /></div>
    <BuySolButton />
    <ReferralCard />
    <PermissionsCard />
    {permissions.length > 0 && <AdminPanel />}
    <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4" data-testid="card-verification">
      <div><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Cuenta verificada</p><h2 className="mt-1 text-lg font-bold text-zinc-100">Insignia de verificado</h2></div>
      {isAdmin ? <p className="text-xs leading-relaxed text-zinc-500">Eres el fundador: tu perfil ya tiene el marco dorado y no necesitas pagar por verificar.</p> : verifiedSelf ? <p className="flex items-center gap-2 rounded-xl border border-sky-300/25 bg-sky-300/10 p-3 text-xs font-semibold text-sky-200"><BadgeCheck size={15} /> Tu cuenta está verificada.</p> : <>
        <p className="text-xs leading-relaxed text-zinc-500">Solicita la verificación de tu cuenta: el equipo la revisa y, si se aprueba, aparece la insignia en tus calls y perfil.</p>
        <button onClick={() => requestPay({ kind: 'verification', title: 'Verificar mi cuenta', description: 'Solicitud de verificación de tu cuenta de CLEOPAD. Si se aprueba, tus calls y tu perfil muestran la insignia de verificado.', intentBody: { kind: 'verification', target: 'account' }, submit: ({ wallet: w, signature }) => submitVerificationRequest({ target: 'account', wallet: w, signature }), onDone: () => void queryClient.invalidateQueries({ queryKey: getMyRequestsQueryKey() }) })} disabled={!fees?.configured || !wallet} className="flex w-full items-center justify-center gap-2 rounded-xl bg-lime-300 py-3 text-sm font-bold text-zinc-950 disabled:cursor-not-allowed disabled:opacity-50" data-testid="button-request-account-verification"><BadgeCheck size={16} /> Solicitar verificación · {feeLabel(fees, 'verification')}</button>
      </>}
      {(myRequests.data ?? []).slice(0, 3).map((r) => <div key={r.id} className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2.5 text-xs"><span className="text-zinc-400">{r.kind === 'token' ? `Token ${r.mint?.slice(0, 6)}…` : 'Cuenta'}</span><span className={`font-bold ${r.status === 'approved' ? 'text-lime-300' : r.status === 'rejected' ? 'text-red-300' : 'text-amber-200'}`}>{r.status === 'approved' ? 'Aprobada' : r.status === 'rejected' ? 'Rechazada' : 'Pendiente'}</span></div>)}
    </div>
    <div className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4" data-testid="card-fees">
      <div className="flex items-center gap-2"><Coins size={15} className="text-lime-300" /><p className="text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">Comisiones de la plataforma</p></div>
      {([['verification', 'Verificar token o cuenta'], ['launch', 'Enviar borrador a revisión'], ['boost', 'Destacar una call (7 días)']] as const).map(([kind, label]) => <div key={kind} className="flex items-center justify-between text-xs"><span className="text-zinc-400">{label}</span><span className={`font-mono font-semibold ${fees?.configured ? 'text-zinc-100' : 'text-zinc-600'}`} data-testid={`fee-${kind}`}>{feeLabel(fees, kind)}</span></div>)}
      <p className="pt-1 text-[10px] leading-relaxed text-zinc-600">{fees?.configured ? 'Se pagan en SOL desde tu wallet de Privy y se verifican en la red.' : 'La billetera de cobro aún no está configurada: los pagos están desactivados.'}</p>
    </div>
    <p className="text-[10px] leading-relaxed text-zinc-700">Calls, borradores y perfil están ligados a tu sesión de Privy y se verifican en el servidor.</p>
  </section>;
}

function AppShell() {
  const focusCallId = (() => {
    const q = new URLSearchParams(window.location.search).get('call');
    const path = window.location.pathname.match(/\/calls\/(\d{1,12})\/?$/);
    const n = Number(q ?? path?.[1] ?? 0);
    return Number.isInteger(n) && n > 0 ? n : null;
  })();
  const [tab, setTabState] = useState<Tab>(() => {
    const q = new URLSearchParams(window.location.search).get('tab');
    const fromQuery = (['explorar', 'lanzar', 'calls', 'live', 'cartera', 'perfil'] as const).find((t) => t === q);
    if (fromQuery) return fromQuery;
    if (focusCallId) return 'calls';
    return 'explorar';
  });
  const setTab = (next: Tab) => { feedback.tap(); setTabState(next); window.scrollTo({ top: 0 }); };
  const [notice, setNotice] = useState<string | null>(null);
  const { getAccessToken, getIdentityToken, user, authenticated } = usePrivy() as ReturnType<typeof usePrivy> & { getIdentityToken?: () => Promise<string | null> };
  const userId = authenticated ? user?.id ?? null : null;
  // Preferimos el token de identidad (trae wallets y emails) y caemos al access token.
  const tokenRef = useRef({ getAccessToken, getIdentityToken });
  tokenRef.current = { getAccessToken, getIdentityToken };
  const [payRequest, setPayRequest] = useState<PayRequest | null>(null);
  const [sheetToken, setSheetToken] = useState<MarketToken | null>(null);
  const [traderId, setTraderId] = useState<string | null>(null);
  const [buySolOpen, setBuySolOpen] = useState(false);
  const roleQuery = useRole(userId, authenticated);
  const profileQuery = useMyProfile(userId, authenticated);
  const feesQuery = useFees();
  const verifiedTokensQuery = useVerifiedTokens();
  const verifiedUsersQuery = useVerifiedUsers();
  const launchedQuery = useLaunchedMints();
  const solAccount = user?.linkedAccounts.find((account) => account.type === 'wallet' && account.chainType === 'solana' && account.walletClientType === 'privy');
  const myWallet = (solAccount as { address?: string } | undefined)?.address ?? (user?.wallet?.chainType === 'solana' ? user.wallet.address : null) ?? null;
  const notify = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice((current) => current === message ? null : current), 2600);
  };

  // Enlace compartido de una moneda lanzada en CLEOPAD: /?tab=lanzar&mint=<mint> abre su ficha.
  useEffect(() => {
    const mint = new URLSearchParams(window.location.search).get('mint');
    if (!mint || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) return;
    request<LaunchToken>(`/dbc/token/${mint}`).then(setSheetToken).catch(() => request<MarketToken>(`/tokens/${mint}`).then(setSheetToken).catch(() => undefined));
  }, []);

  useEffect(() => {
    const getter = async () => {
      try {
        const identity = await tokenRef.current.getIdentityToken?.();
        if (identity) return identity;
      } catch { /* el dashboard de Privy puede no tener tokens de identidad activados */ }
      return tokenRef.current.getAccessToken();
    };
    setAuthTokenGetter(getter);
    return () => setAuthTokenGetter(null);
  }, []);

  let page;
  if (tab === 'lanzar') page = <LaunchpadPage draft={<Launch notify={notify} userId={userId} authenticated={authenticated} />} />;
  else if (tab === 'calls') page = <Calls notify={notify} userId={userId} authenticated={authenticated} focusCallId={focusCallId} />;
  else if (tab === 'live') page = <Live notify={notify} userId={userId} authenticated={authenticated} />;
  else if (tab === 'cartera') page = <PortfolioPage />;
  else if (tab === 'perfil') page = <Profile notify={notify} userId={userId} />;
  else page = <Explore setTab={setTab} notify={notify} userId={userId} authenticated={authenticated} />;

  const ctx = {
    authenticated,
    userId,
    wallet: myWallet,
    role: roleQuery.data,
    isAdmin: authenticated && roleQuery.data?.isAdmin === true,
    permissions: authenticated ? roleQuery.data?.permissions ?? [] : [],
    avatarUrl: profileQuery.data?.avatar_url ?? null,
    username: profileQuery.data?.username ?? null,
    modIds: verifiedUsersQuery.data?.mods ?? new Set<string>(),
    fees: feesQuery.data,
    verifiedTokens: verifiedTokensQuery.data ?? new Set<string>(),
    launchedTokens: launchedQuery.data ?? new Set<string>(),
    verifiedUsers: verifiedUsersQuery.data?.ids ?? new Set<string>(),
    adminIds: verifiedUsersQuery.data?.admins ?? new Set<string>(),
    requestPay: (request: PayRequest) => { if (!authenticated) notify('Conecta tu wallet para pagar'); else setPayRequest(request); },
    openToken: setSheetToken,
    openTrader: setTraderId,
    openBuySol: () => setBuySolOpen(true),
    notify,
  };

  return <AppProvider value={ctx}><ReferralCapture /><Onboarding /><div className="min-h-[100dvh] bg-[#0A0B0D]"><Header setTab={setTab} notify={notify} /><main className="scrollbar-hide mx-auto w-full max-w-[480px] px-4 pb-28 pt-[92px]">{page}<LegalFooter /></main><BottomNav tab={tab} setTab={setTab} /><TokenSheet token={sheetToken} onClose={() => setSheetToken(null)} /><TraderSheet userId={traderId} onClose={() => setTraderId(null)} /><BuySolSheet open={buySolOpen} onClose={() => setBuySolOpen(false)} /><PayDialog request={payRequest} onClose={() => setPayRequest(null)} />{notice && <div className="fixed bottom-24 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-2 rounded-full border border-lime-300/20 bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-zinc-100 shadow-xl" role="status" data-testid="status-notification"><Check size={14} className="shrink-0 text-lime-300" />{notice}</div>}</div></AppProvider>;
}

function Router() {
  return <Switch><Route path="/" component={AppShell} /><Route path="/calls/:id" component={AppShell} /><Route path="/como-funciona" component={ComoFunciona} /><Route path="/transparencia" component={Transparencia} /><Route path="/proximamente" component={Proximamente} /><Route path="/legal" component={LegalPage} /><Route component={NotFound} /></Switch>;
}

export default function App() {
  return <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><Router /></WouterRouter>;
}
