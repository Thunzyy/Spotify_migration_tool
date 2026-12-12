// Relays the app's Web API calls through this computer: the browser cannot read Spotify's
// Retry-After header (Spotify does not expose it to pages), but a same-origin reply can carry it.
// Served at /api/spotify/v1/... by the launcher and by the Expo dev server (metro.config.js).
const API = 'https://api.spotify.com/';
const PREFIX = '/api/spotify/';
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const PASSED_BACK = ['content-type', 'retry-after'];

function deny(res, status, error) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({ error }));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(chunks.length ? Buffer.concat(chunks).toString('utf8') : undefined));
    req.on('error', reject);
  });
}

/** Returns a handler that serves /api/spotify/ and returns true, or returns false for other requests. */
function createSpotifyProxy(fetchImpl = (...a) => fetch(...a)) {
  return function handleSpotify(req, res) {
    if (!req.url.startsWith(PREFIX)) return false;
    const rest = req.url.slice(PREFIX.length);
    if (!rest.startsWith('v1/') || rest.includes('..')) return deny(res, 404, 'not found'), true;
    if (!LOOPBACK.has(req.socket.remoteAddress)) return deny(res, 403, 'local only'), true;
    // Only this app's own pages: another site open in the browser gets nothing.
    const origin = req.headers.origin;
    if (origin && origin !== `http://${req.headers.host}`) return deny(res, 403, 'same origin only'), true;

    (async () => {
      try {
        const headers = {};
        if (req.headers.authorization) headers.authorization = req.headers.authorization;
        if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
        const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req);
        const upstream = await fetchImpl(API + rest, { method: req.method, headers, body });
        const out = { 'Cache-Control': 'no-store' };
        for (const name of PASSED_BACK) {
          const value = upstream.headers.get(name);
          if (value != null) out[name] = value;
        }
        const text = await upstream.text();
        res.writeHead(upstream.status, out);
        res.end(text);
      } catch {
        deny(res, 502, 'Spotify did not answer');
      }
    })();
    return true;
  };
}

module.exports = { createSpotifyProxy, handleSpotify: createSpotifyProxy() };
