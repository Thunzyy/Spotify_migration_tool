import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { completeWebLogin, getRedirectUri, hasSession, startLogin } from './auth';
import { loadJSON } from '../storage';

describe('browser sign-in', () => {
  const values = new Map<string, string>();
  const assign = vi.fn();
  const exchange = vi.fn();

  beforeEach(() => {
    values.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
    vi.stubGlobal('window', { location: { origin: 'http://localhost:8082', assign } });
    vi.stubGlobal('fetch', exchange);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('keeps existing sessions and in-progress plans in the same browser profile', async () => {
    values.set('sm.token.dest', JSON.stringify({ accessToken: 'sample' }));
    values.set('sm.transfer', JSON.stringify({ jobId: 'running' }));
    expect(await hasSession('dest')).toBe(true);
    expect(await hasSession('source')).toBe(false);
    expect(await loadJSON('transfer')).toEqual({ jobId: 'running' });
  });

  it('uses the configured base path in the redirect URI', () => {
    vi.stubEnv('BASE_URL', '/music/');
    try {
      expect(getRedirectUri()).toBe('http://127.0.0.1:8082/music/callback');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('binds a single-use PKCE callback to the selected account', async () => {
    await startLogin('test-client', 'dest');
    const params = new URL(assign.mock.calls[0][0]).searchParams;
    const state = params.get('state')!;
    expect(params.get('code_challenge_method')).toBe('S256');
    expect(params.get('redirect_uri')).toBe('http://127.0.0.1:8082/callback');
    await expect(completeWebLogin({ state: 'unknown', code: 'sample' })).rejects.toMatchObject({ code: 'state' });
    expect(exchange).not.toHaveBeenCalled();
    exchange.mockResolvedValueOnce(Response.json({ access_token: 'sample', expires_in: 3600 }));
    expect(await completeWebLogin({ state, code: 'sample' })).toBe('dest');
    expect(await hasSession('dest')).toBe(true);
    expect(await hasSession('source')).toBe(false);
    await expect(completeWebLogin({ state, code: 'sample' })).rejects.toMatchObject({ code: 'state' });
    expect(exchange).toHaveBeenCalledTimes(1);
  });
});
