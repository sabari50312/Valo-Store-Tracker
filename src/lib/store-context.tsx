import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';

import { getAccounts, getActivePuuid, removeStoredAccount, SavedAccount, setActivePuuid } from './accounts';
import { markSeen, onSignedIn, onSignedOut } from './alerts';
import { clearRiotSession, rememberLogin, silentAuth } from './auth';
import { loadCatalog } from './catalog';
import { AppError, toAppError } from './errors';
import { openSession, Tokens } from './riot';
import { loadStore, Store } from './store';

export type StoreState =
  | { kind: 'loading'; label: string }
  | { kind: 'signedOut' } // no Riot session: show the sign-in prompt
  | { kind: 'login' } // Riot's login page is open
  | { kind: 'store'; store: Store }
  | { kind: 'error'; error: AppError };

type Ctx = {
  state: StoreState;
  riotId: string | null;
  accounts: SavedAccount[];
  activePuuid: string | null;
  refresh: () => void;
  refreshing: boolean;
  pullToRefresh: () => void;
  openLogin: () => void;
  addAccount: () => Promise<void>;
  switchAccount: (puuid: string) => void;
  closeLogin: () => void;
  onLogin: (t: Tokens) => void;
  signOut: (puuid?: string) => Promise<void>;
};

const StoreContext = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoreState>({ kind: 'loading', label: 'signing in…' });
  const [accounts, setAccounts] = useState<SavedAccount[]>(() => getAccounts());
  const [activePuuid, setActivePuuidState] = useState<string | null>(() => getActivePuuid());
  const [riotId, setRiotId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const syncAccounts = useCallback(() => {
    setAccounts(getAccounts());
    setActivePuuidState(getActivePuuid());
  }, []);

  // quiet: keep the current screen up (pull-to-refresh shows its own spinner).
  const load = useCallback(async (tokens: Tokens, quiet = false) => {
    if (!quiet) setState({ kind: 'loading', label: 'loading your offers…' });
    try {
      // The catalog only adds names and images; the store still loads without it.
      const [session, catalog] = await Promise.all([openSession(tokens), loadCatalog().catch(() => null)]);
      setRiotId(session.riotId);
      const { store, raw } = await loadStore(session, catalog);
      markSeen(raw, session.puuid);
      setState({ kind: 'store', store });
    } catch (e) {
      setState({ kind: 'error', error: toAppError(e) });
    }
  }, []);

  const afterSilentAuth = useCallback(
    (tokens: Tokens | null) => {
      syncAccounts();
      if (tokens) load(tokens);
      else setState({ kind: 'signedOut' });
    },
    [load, syncAccounts],
  );
  const onError = useCallback((e: unknown) => setState({ kind: 'error', error: toAppError(e) }), []);

  const refresh = useCallback(() => {
    setState({ kind: 'loading', label: 'signing in…' });
    silentAuth().then(afterSilentAuth, onError);
  }, [afterSilentAuth, onError]);

  const pullToRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const tokens = await silentAuth();
      if (tokens) await load(tokens, true);
      else setState({ kind: 'signedOut' });
    } catch (e) {
      onError(e);
    } finally {
      setRefreshing(false);
    }
  }, [load, onError]);

  // Initial state is already "signing in", so start straight with the request.
  useEffect(() => {
    silentAuth().then(afterSilentAuth, onError);
  }, [afterSilentAuth, onError]);

  const onLogin = useCallback(
    (tokens: Tokens) => {
      rememberLogin(tokens);
      syncAccounts();
      onSignedIn();
      load(tokens);
    },
    [load, syncAccounts],
  );

  const addAccount = useCallback(async () => {
    // Clear the shared WebView cookie jar so Riot shows a fresh login form.
    await clearRiotSession();
    setState({ kind: 'login' });
  }, []);

  const switchAccount = useCallback(
    (puuid: string) => {
      if (puuid === activePuuid && state.kind === 'store') return;
      setActivePuuid(puuid);
      syncAccounts();
      const target = getAccounts().find(a => a.puuid === puuid);
      setRiotId(target?.riotId ?? null);
      setState({ kind: 'loading', label: 'switching account…' });
      silentAuth(puuid).then(tokens => (tokens ? load(tokens) : setState({ kind: 'login' })), onError);
    },
    [activePuuid, load, onError, state.kind, syncAccounts],
  );

  const signOut = useCallback(
    async (puuid?: string) => {
      const target = puuid ?? activePuuid;
      if (!target) {
        await clearRiotSession();
        onSignedOut();
        setRiotId(null);
        setState({ kind: 'signedOut' });
        return;
      }

      const nextPuuid = removeStoredAccount(target);
      onSignedOut(target);
      syncAccounts();

      if (nextPuuid) {
        if (target === activePuuid) refresh();
        return;
      }

      await clearRiotSession();
      onSignedOut();
      setRiotId(null);
      setState({ kind: 'signedOut' });
    },
    [activePuuid, refresh, syncAccounts],
  );

  return (
    <StoreContext.Provider
      value={{
        state,
        riotId,
        accounts,
        activePuuid,
        refresh,
        refreshing,
        pullToRefresh,
        openLogin: () => setState({ kind: 'login' }),
        addAccount,
        switchAccount,
        closeLogin: () => (accounts.length > 0 && activePuuid ? refresh() : setState({ kind: 'signedOut' })),
        onLogin,
        signOut,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
