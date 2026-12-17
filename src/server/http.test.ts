import http from 'node:http';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';

const { serve } = createRequire(import.meta.url)('./http.cjs');
let server: http.Server;
afterEach(() => server?.close());

it.each([false, true])(
  'checks the browser origin before dispatch (container=%s)',
  async (container) => {
    const job = vi.fn((_req: http.IncomingMessage, res: http.ServerResponse) =>
      res.end('received')
    );
    server = http.createServer(serve(process.cwd(), job, { container }));
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const base = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
    expect(await (await fetch(base + '/health')).text()).toBe('ready');
    const other = { Origin: 'https://example.invalid' };
    for (const path of ['/api/transfer', '/api/settings', '/api/spotify/v1/me']) {
      const response = await fetch(base + path, { method: 'PUT', headers: other });
      expect(response.status).toBe(403);
    }
    const target = base + '/api/transfer';
    expect((await fetch(target, { method: 'POST' })).status).toBe(403);
    expect(job).not.toHaveBeenCalled();
    const response = await fetch(target, { method: 'POST', headers: { Origin: base } });
    expect(await response.text()).toBe('received');
    expect(job).toHaveBeenCalledOnce();
  }
);
