// Settings kept in the .env file next to the app, so every browser on this computer shares them.
// Served at /api/settings by the launcher and by the Expo dev server (metro.config.js).
// Only the Client ID is stored: PKCE needs no client secret.
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '..', '.env');
const KEY = 'EXPO_PUBLIC_SPOTIFY_CLIENT_ID';
const LINE = /^[ \t]*EXPO_PUBLIC_SPOTIFY_CLIENT_ID[ \t]*=[ \t]*["']?([^"'\s#]*)["']?[^\n]*$/m;
const CLIENT_ID = /^[0-9a-f]{32}$/i;
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function readEnv() {
  try {
    return fs.readFileSync(FILE, 'utf8');
  } catch {
    return '';
  }
}

function read() {
  const value = readEnv().match(LINE)?.[1] ?? '';
  return { clientId: CLIENT_ID.test(value) ? value : null };
}

/** Sets or removes the Client ID line, keeping every other line of .env as it is. */
function write(clientId) {
  const env = readEnv();
  const line = clientId ? `${KEY}=${clientId}` : '';
  let next;
  if (LINE.test(env)) next = env.replace(LINE, () => line);
  else if (clientId) next = (env && !env.endsWith('\n') ? env + '\n' : env) + line + '\n';
  else return;
  fs.writeFileSync(FILE, next.replace(/\n{3,}/g, '\n\n'));
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

/** Handles /api/settings and returns true, or returns false for any other request. */
function handleSettings(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/api/settings') return false;
  if (!LOOPBACK.has(req.socket.remoteAddress)) return send(res, 403, { error: 'local only' }), true;

  if (req.method === 'GET') return send(res, 200, read()), true;
  // JSON only: a page from another site cannot send it without a CORS preflight, which is never allowed.
  if (req.method !== 'PUT' || !String(req.headers['content-type']).startsWith('application/json')) {
    return send(res, 405, { error: 'GET or PUT JSON' }), true;
  }
  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
    if (body.length > 1000) req.destroy();
  });
  req.on('end', () => {
    try {
      const { clientId } = JSON.parse(body);
      if (clientId !== null && !(typeof clientId === 'string' && CLIENT_ID.test(clientId))) {
        return send(res, 400, { error: 'invalid Client ID' });
      }
      write(clientId);
      send(res, 200, { clientId });
    } catch {
      send(res, 400, { error: 'invalid JSON' });
    }
  });
  return true;
}

module.exports = { handleSettings };
