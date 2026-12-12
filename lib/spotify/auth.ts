import { loadJSON, remove, saveJSON } from '@/lib/storage';
import type { TokenProvider } from '@/lib/spotify/client';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

export type Role = 'source' | 'dest';

export const SCOPES: Record<Role, string[]> = {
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

const DISCOVERY = {
  authorizationEndpoint: 'https://accounts.spotify.com/authorize',
  tokenEndpoint: 'https://accounts.spotify.com/api/token',
};

type StoredToken = { accessToken: string; refreshToken?: string; expiresAt: number; scope?: string };
type PendingLogin = { role: Role; verifier: string; redirectUri: string; clientId: string };

export class AuthError extends Error {
  /** 401 for an expired session, so code that only knows HTTP statuses reads it right. */
  readonly status?: number;
  constructor(public code: 'denied' | 'state' | 'exchange' | 'expired', message?: string) {
    super(message ?? code);
    if (code === 'expired') this.status = 401;
  }
}

const tokenKey = (role: Role) => `token.${role}`;

/** Spotify only accepts the loopback IP, never "localhost", for http redirects. */
export function getRedirectUri(): string {
  if (Platform.OS === 'web') {
    const origin = window.location.origin.replace('//localhost', '//127.0.0.1');
    const base = (process.env.EXPO_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
    return `${origin}${base}/callback`;
  }
  return AuthSession.makeRedirectUri({ scheme: 'spotify-migration', path: 'callback' });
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

async function requestToken(body: Record<string, string>): Promise<StoredToken> {
  const res = await fetch(DISCOVERY.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new AuthError(body.grant_type === 'refresh_token' ? 'expired' : 'exchange', json.error_description ?? json.error);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    scope: json.scope,
  };
}

/**
 * Web: full page redirect to Spotify, finished by completeWebLogin on /callback.
 * Native: in-app browser session, finished here. Returns true when connected.
 */
export async function startLogin(clientId: string, role: Role): Promise<boolean> {
  const redirectUri = getRedirectUri();
  if (Platform.OS === 'web') {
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
    window.location.assign(`${DISCOVERY.authorizationEndpoint}?${params}`);
    return false;
  }

  WebBrowser.maybeCompleteAuthSession();
  const request = new AuthSession.AuthRequest({
    clientId,
    scopes: SCOPES[role],
    redirectUri,
    usePKCE: true,
    extraParams: { show_dialog: 'true' },
  });
  const result = await request.promptAsync(DISCOVERY);
  if (result.type !== 'success') {
    if (result.type === 'error') throw new AuthError('denied', result.error?.message);
    return false;
  }
  const token = await requestToken({
    grant_type: 'authorization_code',
    code: result.params.code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: request.codeVerifier ?? '',
  });
  await remove('account.' + role);
  await saveJSON(tokenKey(role), token);
  return true;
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

/** Access tokens last one hour: refresh a minute early, or when the API says 401. */
export function createTokenProvider(clientId: string, role: Role): TokenProvider {
  let refreshing: Promise<StoredToken> | null = null;
  return async ({ forceRefresh } = {}) => {
    const token = await loadJSON<StoredToken>(tokenKey(role));
    if (!token) throw new AuthError('expired');
    if (!forceRefresh && token.expiresAt - Date.now() > 60_000) return token.accessToken;
    if (!token.refreshToken) throw new AuthError('expired');
    refreshing ??= requestToken({
      grant_type: 'refresh_token',
      refresh_token: token.refreshToken,
      client_id: clientId,
    })
      .then(async (fresh) => {
        const next = { ...fresh, refreshToken: fresh.refreshToken ?? token.refreshToken };
        await saveJSON(tokenKey(role), next);
        return next;
      })
      .finally(() => {
        refreshing = null;
      });
    return (await refreshing).accessToken;
  };
}
