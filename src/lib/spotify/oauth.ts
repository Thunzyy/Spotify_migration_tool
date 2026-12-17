import type { TokenProvider } from './client';

export type StoredToken = { accessToken: string; refreshToken?: string; expiresAt: number; scope?: string };
export class AuthError extends Error {
  /** 401 for an expired session, so code that only knows HTTP statuses reads it right. */
  readonly status?: number;
  constructor(
    public code: 'denied' | 'state' | 'exchange' | 'expired',
    message?: string
  ) {
    super(message ?? code);
    if (code === 'expired') this.status = 401;
  }
}

export async function requestToken(body: Record<string, string>): Promise<StoredToken> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new AuthError(
      body.grant_type === 'refresh_token' ? 'expired' : 'exchange',
      json.error_description ?? json.error
    );
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
    scope: json.scope,
  };
}

/** Access tokens last one hour: refresh a minute early, or when the API says 401. */
export function tokenProvider(
  clientId: string,
  read: () => Promise<StoredToken | null>,
  write: (token: StoredToken) => Promise<void>
): TokenProvider {
  let refreshing: Promise<StoredToken> | null = null;
  return async ({ forceRefresh } = {}) => {
    const token = await read();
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
        await write(next);
        return next;
      })
      .finally(() => {
        refreshing = null;
      });
    return (await refreshing).accessToken;
  };
}
