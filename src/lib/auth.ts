// Keeping you signed in. See auth.web.ts for the browser version.
import { TurboModule, TurboModuleRegistry } from 'react-native';

import { getActivePuuid, upsertAccount, validTokensFor } from './accounts';
import { httpError } from './errors';
import { AUTH_URL, jwtClaims, parseTokens, request, Tokens } from './riot';

/**
 * Returns valid cached tokens for the given account, or silently refreshes via
 * the WebView's shared Riot session cookie when that cookie belongs to it.
 * Works in background tasks too.
 */
export async function silentAuth(puuid: string | null = getActivePuuid()): Promise<Tokens | null> {
  const cached = validTokensFor(puuid);
  if (cached) return cached;

  const r = await request(AUTH_URL, { credentials: 'include', redirect: 'manual' });
  if (r.status >= 500) throw httpError(r.status, 'auth.riotgames.com');
  const tokens = parseTokens(r.headers.get('location') ?? '');
  if (!tokens) return null;

  // Don't silently log into a different account if the cookie belongs to another login.
  const sub = jwtClaims(tokens.idToken).sub as string;
  if (puuid && sub !== puuid) return null;

  upsertAccount(tokens);
  return tokens;
}

/** Saves the account and its short-lived tokens for fast switching. */
export function rememberLogin(tokens: Tokens) {
  upsertAccount(tokens);
}

/** Clears Riot's cookies in the shared WebView cookie jar. */
export function clearRiotSession(): Promise<void> {
  type Networking = TurboModule & { clearCookies(cb: (cleared: boolean) => void): void };
  const net = TurboModuleRegistry.get<Networking>('Networking');
  return new Promise(resolve => (net ? net.clearCookies(() => resolve()) : resolve()));
}
