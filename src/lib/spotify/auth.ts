import { AuthError, requestToken, tokenProvider, type StoredToken } from './oauth';
export { AuthError } from './oauth';
import { loadJSON, remove, saveJSON } from '@/lib/storage';
import type { TokenProvider } from '@/lib/spotify/client';

export type Role = 'source' | 'dest';

const SCOPES: Record<Role, string[]> = {
  source: [
    'user-read-private',
    'user-read-email',
    'user-library-read',
    'playlist-read-private',
    'playlist-read-collaborative',
    'user-follow-read',
    'user-read-playback-position',
  ],
  dest: [
    'user-read-private',
    'user-read-email',
    'user-library-read',
    'user-library-modify',
    'playlist-read-private',
    'playlist-modify-private',
    'playlist-modify-public',
    'user-follow-read',
    'user-follow-modify',
  ],
};

type PendingLogin = { role: Role; verifier: string; redirectUri: string; clientId: string };

const tokenKey = (role: Role) => `token.${role}`;

/** Spotify only accepts the loopback IP, never "localhost", for http redirects. */
export function getRedirectUri(): string {
  const origin = window.location.origin.replace('//localhost', '//127.0.0.1');
  return origin + import.meta.env.BASE_URL + 'callback';
}

function base64Url(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomString(length: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const values = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(values, (v) => chars[v % chars.length]).join('');
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export async function startLogin(clientId: string, role: Role): Promise<void> {
  const redirectUri = getRedirectUri();
  const verifier = randomString(64);
  const state = `${role}.${randomString(16)}`;
  await saveJSON(`pkce.${state}`, { role, verifier, redirectUri, clientId } satisfies PendingLogin);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPES[role].join(' '),
    redirect_uri: redirectUri,
    code_challenge_method: 'S256',
    code_challenge: await challengeFor(verifier),
    state,
    show_dialog: 'true',
  });
  window.location.assign(`https://accounts.spotify.com/authorize?${params}`);
}

export async function completeWebLogin(params: { code?: string; state?: string; error?: string }): Promise<Role> {
  if (params.error) throw new AuthError('denied', params.error);
  if (!params.code || !params.state) throw new AuthError('state');
  const pending = await loadJSON<PendingLogin>(`pkce.${params.state}`);
  if (!pending) throw new AuthError('state');
  await remove(`pkce.${params.state}`);
  const token = await requestToken({
    grant_type: 'authorization_code',
    code: params.code,
    redirect_uri: pending.redirectUri,
    client_id: pending.clientId,
    code_verifier: pending.verifier,
  });
  await remove('account.' + pending.role);
  await saveJSON(tokenKey(pending.role), token);
  return pending.role;
}

export async function hasSession(role: Role): Promise<boolean> {
  return (await loadJSON<StoredToken>(tokenKey(role))) != null;
}

export async function disconnect(role: Role): Promise<void> {
  await Promise.all([remove(tokenKey(role)), remove(`account.${role}`)]);
}

export function sessionFor(role: Role) {
  return loadJSON<StoredToken>(tokenKey(role));
}

export function createTokenProvider(clientId: string, role: Role): TokenProvider {
  return tokenProvider(clientId, () => sessionFor(role), (token) => saveJSON(tokenKey(role), token));
}
