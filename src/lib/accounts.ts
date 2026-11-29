// Saved Riot accounts, persisted on device / in browser.
import Storage from './kv';
import { jwtClaims, Tokens } from './riot';

export type SavedAccount = {
  puuid: string;
  riotId: string | null;
  tokens: Tokens;
  expiresAt: number;
};

const ACCOUNTS_KEY = 'accounts';
const ACTIVE_KEY = 'activeAccount';
const LEGACY_WEB_KEY = 'riotLogin';
const FALLBACK_LIFETIME_MS = 55 * 60_000;
const MARGIN_MS = 60_000;

function expiry(jwt: string): number {
  try {
    const exp = jwtClaims(jwt).exp;
    if (typeof exp === 'number') return exp * 1000;
  } catch {}
  return Date.now() + FALLBACK_LIFETIME_MS;
}

function accountFromTokens(tokens: Tokens, expiresAt = expiry(tokens.accessToken)): SavedAccount {
  const user = jwtClaims(tokens.idToken);
  return {
    puuid: user.sub,
    riotId: user.acct?.game_name ? `${user.acct.game_name}#${user.acct.tag_line}` : null,
    tokens,
    expiresAt,
  };
}

function saveAccounts(list: SavedAccount[]) {
  Storage.setItemSync(ACCOUNTS_KEY, JSON.stringify(list));
}

export function getAccounts(): SavedAccount[] {
  const raw = Storage.getItemSync(ACCOUNTS_KEY);
  if (raw) return JSON.parse(raw) as SavedAccount[];

  // Migrate single-account web storage if present.
  const legacy = Storage.getItemSync(LEGACY_WEB_KEY);
  if (legacy) {
    try {
      const { expiresAt, ...tokens } = JSON.parse(legacy) as Tokens & { expiresAt?: number };
      const acc = accountFromTokens(tokens, expiresAt);
      saveAccounts([acc]);
      Storage.setItemSync(ACTIVE_KEY, acc.puuid);
      Storage.removeItemSync(LEGACY_WEB_KEY);
      return [acc];
    } catch {
      Storage.removeItemSync(LEGACY_WEB_KEY);
    }
  }
  return [];
}

export function getActivePuuid(): string | null {
  return Storage.getItemSync(ACTIVE_KEY);
}

export function setActivePuuid(puuid: string | null) {
  if (puuid) Storage.setItemSync(ACTIVE_KEY, puuid);
  else Storage.removeItemSync(ACTIVE_KEY);
}

export function upsertAccount(tokens: Tokens): SavedAccount {
  const acc = accountFromTokens(tokens);
  const next = getAccounts().filter(a => a.puuid !== acc.puuid);
  next.unshift(acc);
  saveAccounts(next);
  setActivePuuid(acc.puuid);
  return acc;
}

/** Removes an account and returns the next active puuid (or null if none left). */
export function removeStoredAccount(puuid: string): string | null {
  const next = getAccounts().filter(a => a.puuid !== puuid);
  saveAccounts(next);
  const active = getActivePuuid();
  if (active && active !== puuid) return active;
  const fallback = next[0]?.puuid ?? null;
  setActivePuuid(fallback);
  return fallback;
}

export function validTokensFor(puuid: string | null): Tokens | null {
  if (!puuid) return null;
  const acc = getAccounts().find(a => a.puuid === puuid);
  if (!acc) return null;
  return Date.now() < acc.expiresAt - MARGIN_MS ? acc.tokens : null;
}
