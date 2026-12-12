import http from 'node:http';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { createSpotifyProxy } = createRequire(import.meta.url)('./spotify-proxy.cjs');

let server: http.Server | undefined;
afterEach(() => server?.close());

async function serve(fetchImpl: typeof fetch) {
  const handle = createSpotifyProxy(fetchImpl);
  server = http.createServer((req, res) => {
    if (!handle(req, res)) res.writeHead(404).end();
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', () => r()));
  return `http://127.0.0.1:${(server!.address() as { port: number }).port}`;
}

describe('Spotify relay', () => {
  it('forwards to the Web API and passes Retry-After back', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response('{"error":{"status":429,"reason":"QUOTA_EXCEEDED"}}', {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '56253' },
        }),
    );
    const base = await serve(fetchImpl as unknown as typeof fetch);
    const res = await fetch(`${base}/api/spotify/v1/me?limit=1`, { headers: { Authorization: 'Bearer t' } });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('56253');
    expect(await res.json()).toEqual({ error: { status: 429, reason: 'QUOTA_EXCEEDED' } });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.spotify.com/v1/me?limit=1');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer t');
  });

  it('sends the body of a PUT', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    const base = await serve(fetchImpl as unknown as typeof fetch);
    await fetch(`${base}/api/spotify/v1/me/tracks`, {
      method: 'PUT',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      body: '{"ids":["a"]}',
    });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('PUT');
    expect(init.body).toBe('{"ids":["a"]}');
  });

  it('refuses other sites and other paths', async () => {
    const fetchImpl = vi.fn();
    const base = await serve(fetchImpl as unknown as typeof fetch);
    expect((await fetch(`${base}/api/spotify/v1/me`, { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
    expect((await fetch(`${base}/api/spotify/v2/me`)).status).toBe(404);
    expect((await fetch(`${base}/api/spotify/v1/../../x`)).status).toBe(404);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
