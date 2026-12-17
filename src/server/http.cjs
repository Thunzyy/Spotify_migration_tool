const fs = require('node:fs');
const path = require('node:path');
const { handleSettings } = require('./settings-env.cjs');
const { handleSpotify } = require('./spotify-proxy.cjs');
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function serve(root, handleJob, { container = false } = {}) {
  return (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    const origin = 'http://' + host;
    const read = req.method === 'GET' || req.method === 'HEAD';
    // Docker forwards connections through its bridge. Desktop clients must be local.
    if (
      (!container && !LOOPBACK.has(req.socket.remoteAddress)) ||
      req.headers.host !== host ||
      ((req.headers.origin || !read) && req.headers.origin !== origin) ||
      !req.url.startsWith('/') ||
      req.url.startsWith('//')
    )
      return res.writeHead(403).end();
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/health' && read) return res.writeHead(200).end('ready');
    if (req.method === 'HEAD' && req.url === '/_spotify-migration') {
      return res.writeHead(204, { 'X-Spotify-Migration': 'ready' }).end();
    }
    if (req.url === '/api/transfer') return void handleJob(req, res);
    if (handleSettings(req, res) || handleSpotify(req, res)) return;
    if (!read) return res.writeHead(405).end();
    try {
      const name = decodeURIComponent(new URL(req.url, origin).pathname);
      const candidate = path.resolve(root, '.' + name);
      if (candidate !== root && !candidate.startsWith(root + path.sep))
        return res.writeHead(404).end();
      const file = fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()
        ? candidate
        : path.join(root, 'index.html');
      res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
      fs.createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch {
      res.writeHead(400).end();
    }
  };
}
module.exports = { serve };
