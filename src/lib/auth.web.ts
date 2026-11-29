// Browser version of auth.ts. A web page can't use Riot's session cookie (it
// belongs to auth.riotgames.com), so there's no silent reauth: the tokens from
// the last login are kept until they expire, about an hour later.
import { getActivePuuid, upsertAccount, validTokensFor } from './accounts';
import { Tokens } from './riot';

export async function silentAuth(puuid: string | null = getActivePuuid()): Promise<Tokens | null> {
  return validTokensFor(puuid);
}

export function rememberLogin(tokens: Tokens) {
  upsertAccount(tokens);
}

export async function clearRiotSession() {}
