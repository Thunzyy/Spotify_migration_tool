import { describe, expect, it, vi } from 'vitest';
import { buildUrl, createSpotifyClient, SpotifyApiError } from './client';

function response(status: number, body?: unknown, headers: Record<string, string> = {}) {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(status === 204 ? null : text, { status, headers });
}

function setup(responses: Response[], tokens: string[] = ['t1', 't2']) {
  const fetchImpl = vi.fn(async (..._args: Parameters<typeof fetch>) => {
    const next = responses.shift();
    if (!next) throw new Error('no more responses');
    return next;
  });
  const sleep = vi.fn(async (_ms: number) => {});
  let i = 0;
  const getToken = vi.fn(async (opts?: { forceRefresh?: boolean }) => (opts?.forceRefresh ? tokens[++i] : tokens[i]));
  const client = createSpotifyClient({ getToken, fetchImpl: fetchImpl as typeof fetch, sleep });
  return { client, fetchImpl, sleep, getToken };
}

async function rejection(p: Promise<unknown>): Promise<SpotifyApiError> {
  try {
    await p;
  } catch (e) {
    return e as SpotifyApiError;
  }
  throw new Error('Expected the request to fail');
}

const authOf = (init: RequestInit | undefined) => (init?.headers as Record<string, string>).Authorization;

describe('createSpotifyClient', () => {
  it('builds URLs from the API base and keeps absolute next links as is', async () => {
    const { client, fetchImpl } = setup([response(200, { ok: 1 }), response(200, { ok: 2 })]);
    await client.get('me/tracks', { limit: 50, offset: undefined });
    await client.get('https://api.spotify.com/v1/me/tracks?offset=50&limit=50');
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.spotify.com/v1/me/tracks?limit=50');
    expect(fetchImpl.mock.calls[1][0]).toBe('https://api.spotify.com/v1/me/tracks?offset=50&limit=50');
    expect(authOf(fetchImpl.mock.calls[0][1])).toBe('Bearer t1');
  });

  it('encodes query values', () => {
    expect(buildUrl('me/library', { uris: 'spotify:track:a,spotify:track:b' })).toBe(
      'https://api.spotify.com/v1/me/library?uris=spotify%3Atrack%3Aa%2Cspotify%3Atrack%3Ab',
    );
  });

  it('sends a JSON body and returns undefined for 204 or empty bodies', async () => {
    const { client, fetchImpl } = setup([response(204), response(200, '')]);
    await expect(client.put('me/tracks', { body: { timestamped_ids: [] } })).resolves.toBeUndefined();
    await expect(client.post('me/playlists', { body: { name: 'x' } })).resolves.toBeUndefined();
    const init = fetchImpl.mock.calls[0][1]!;
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('{"timestamped_ids":[]}');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('waits Retry-After seconds on 429 and retries', async () => {
    const { client, sleep, fetchImpl } = setup([
      response(429, undefined, { 'Retry-After': '3' }),
      response(429),
      response(200, { id: 'me' }),
    ]);
    await expect(client.get('me')).resolves.toEqual({ id: 'me' });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([3000, 4000]);
  });

  it('doubles the wait when Retry-After is hidden, up to 30 seconds', async () => {
    // The browser hides Retry-After from cross-origin pages: never hammer Spotify once a second.
    const { client, sleep } = setup([...Array.from({ length: 6 }, () => response(429)), response(200, { id: 'me' })]);
    await expect(client.get('me')).resolves.toEqual({ id: 'me' });
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([2000, 4000, 8000, 16000, 30000, 30000]);
  });

  it('never retries a spent Development Mode quota', async () => {
    const { client, fetchImpl, sleep } = setup([
      response(429, { error: { status: 429, message: 'Too many requests', reason: 'QUOTA_EXCEEDED' } }),
      response(200, { id: 'me' }),
    ]);
    const err = await rejection(client.get('me'));
    expect(err).toBeInstanceOf(SpotifyApiError);
    expect(err.status).toBe(429);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('remembers until when a spent quota blocks, and sends nothing until then', async () => {
    let until = 0;
    const gate = { until: () => until, block: vi.fn((t: number) => (until = t)) };
    const fetchImpl = vi.fn(async () =>
      response(429, { error: { status: 429, reason: 'QUOTA_EXCEEDED' } }, { 'Retry-After': '56253' }),
    );
    const client = createSpotifyClient({ getToken: async () => 't', fetchImpl, sleep: vi.fn(), gate, now: () => 1_000 });
    const first = await rejection(client.get('me'));
    expect(first.status).toBe(429);
    expect(gate.block).toHaveBeenCalledWith(1_000 + 56_253_000);
    const second = await rejection(client.get('me/playlists'));
    expect(second.status).toBe(429);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('sends again once the block is over', async () => {
    const gate = { until: () => 5_000, block: vi.fn() };
    const fetchImpl = vi.fn(async () => response(200, { id: 'me' }));
    const client = createSpotifyClient({ getToken: async () => 't', fetchImpl, sleep: vi.fn(), gate, now: () => 6_000 });
    await expect(client.get('me')).resolves.toEqual({ id: 'me' });
  });

  it('keeps waiting through repeated temporary limits for background jobs', async () => {
    let calls = 0;
    const sleep = vi.fn(async (_ms: number) => {});
    const client = createSpotifyClient({
      waitForCapacity: true, sleep, getToken: async () => 'test',
      fetchImpl: async () => ++calls <= 11
        ? response(429, {}, { 'Retry-After': calls === 11 ? '121' : '2' })
        : response(200, { ok: true }),
    });
    await expect(client.get('me')).resolves.toEqual({ ok: true });
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([...Array(9).fill(2000), 60000, 121000]);
  });

  it('honors an HTTP date in the quota deadline', async () => {
    const gate = { until: () => 0, block: vi.fn() };
    const client = createSpotifyClient({
      gate, now: () => 1000, waitForCapacity: true, getToken: async () => 'test',
      fetchImpl: async () => response(429, { error: { reason: 'QUOTA_EXCEEDED' } },
        { 'Retry-After': new Date(60000).toUTCString() }),
    });
    await expect(client.get('me')).rejects.toMatchObject({ status: 429 });
    expect(gate.block).toHaveBeenCalledWith(60000);
  });

  it('gives up after 10 rate limited tries', async () => {
    const { client, fetchImpl } = setup(Array.from({ length: 12 }, () => response(429)));
    const err = await rejection(client.get('me'));
    expect(err).toBeInstanceOf(SpotifyApiError);
    expect(err.status).toBe(429);
    expect(fetchImpl).toHaveBeenCalledTimes(10);
  });

  it('refreshes the token once on 401', async () => {
    const { client, getToken, fetchImpl } = setup([response(401), response(200, { id: 'me' })]);
    await expect(client.get('me')).resolves.toEqual({ id: 'me' });
    expect(getToken).toHaveBeenLastCalledWith({ forceRefresh: true });
    expect(authOf(fetchImpl.mock.calls[1][1])).toBe('Bearer t2');
  });

  it('throws when the refreshed token is also refused', async () => {
    const { client, fetchImpl } = setup([response(401), response(401, { error: { status: 401, message: 'Expired' } })]);
    const err = await rejection(client.get('me'));
    expect(err).toBeInstanceOf(SpotifyApiError);
    expect(err.status).toBe(401);
    expect(err.message).toBe('Expired');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('retries server errors with backoff, then throws', async () => {
    const { client, sleep } = setup([response(502), response(503), response(500), response(503, { error: { message: 'Down' } })]);
    const err = await rejection(client.get('me'));
    expect(err).toBeInstanceOf(SpotifyApiError);
    expect(err.status).toBe(503);
    expect(err.message).toBe('Down');
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([500, 1000, 2000]);
  });

  it('does not resend a POST after a server error, since Spotify may have applied it', async () => {
    const { client, fetchImpl } = setup([response(502), response(201, { snapshot_id: 'x' })]);
    const err = await rejection(client.post('playlists/p/items', { body: { uris: ['a'] } }));
    expect(err.status).toBe(502);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('does not resend a POST after a network error', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const client = createSpotifyClient({ getToken: async () => 't', fetchImpl: fetchImpl as unknown as typeof fetch, sleep: async () => {} });
    await expect(client.post('me/playlists', { body: { name: 'x' } })).rejects.toThrow('Network request failed');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('recovers when a server error clears up', async () => {
    const { client } = setup([response(500), response(200, [true])]);
    await expect(client.get('me/library/contains', { uris: 'x' })).resolves.toEqual([true]);
  });

  it('throws other errors with status, message and body', async () => {
    const body = { error: { status: 403, message: 'Insufficient client scope' } };
    const { client } = setup([response(403, body)]);
    const err = await rejection(client.put('me/library', { query: { uris: 'spotify:album:x' } }));
    expect(err).toBeInstanceOf(SpotifyApiError);
    expect(err.status).toBe(403);
    expect(err.message).toBe('Insufficient client scope');
    expect(err.body).toEqual(body);
  });
});

describe('rate limit reporting', () => {
  it('tells the caller how long Spotify asked to wait', async () => {
    const fetchImpl = vi.fn(async () => (fetchImpl.mock.calls.length === 1 ? response(429, undefined, { 'Retry-After': '120' }) : response(200, { ok: true })));
    const waits: number[] = [];
    const client = createSpotifyClient({
      getToken: async () => 't',
      fetchImpl: fetchImpl as unknown as typeof fetch,
      sleep: async () => {},
      onRateLimit: (ms) => waits.push(ms),
    });
    await client.get('me');
    expect(waits).toEqual([120_000]);
  });
});
