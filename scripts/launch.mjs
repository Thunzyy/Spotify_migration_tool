// Installs dependencies, builds the web app when the sources changed, serves it on
// http://127.0.0.1:8081 and opens the browser. Used by the double-click launchers.
import { execSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8081);
const URL_ = `http://${HOST}:${PORT}`;
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';

const run = (cmd, args) => execSync([cmd, ...args].join(' '), { cwd: root, stdio: 'inherit' });

function mtime(p) {
  try {
    return fs.statSync(p).mtimeMs;
  } catch {
    return 0;
  }
}

function newestIn(dir) {
  let newest = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestIn(p) : mtime(p));
  }
  return newest;
}

// 1. Dependencies
const lock = path.join(root, 'package-lock.json');
const stamp = path.join(root, 'node_modules', '.launch-installed');
if (!fs.existsSync(stamp) || mtime(lock) > mtime(stamp)) {
  console.log('Installing dependencies (first launch takes a few minutes)...');
  run(npm, ['ci', '--no-audit', '--no-fund']);
  fs.writeFileSync(stamp, new Date().toISOString());
}

// 2. Build
const sources = ['app', 'components', 'lib', 'assets', 'public'].map((d) => newestIn(path.join(root, d)));
const configs = ['app.json', 'global.css', 'tailwind.config.js', 'package-lock.json'].map((f) => mtime(path.join(root, f)));
const built = mtime(path.join(dist, 'index.html'));
if (!built || Math.max(...sources, ...configs) > built) {
  console.log('Building the app...');
  run(npx, ['expo', 'export', '--platform', 'web', '--output-dir', 'dist']);
}

// 3. Serve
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

const require = createRequire(import.meta.url);
const { handleSettings } = require('./settings-env.cjs');
const { handleSpotify } = require('./spotify-proxy.cjs');

const server = http.createServer((req, res) => {
  if (handleSettings(req, res) || handleSpotify(req, res)) return;
  const pathname = decodeURIComponent(new URL(req.url, URL_).pathname);
  let file = path.join(dist, pathname);
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(dist, 'index.html'); // single page app: every route is index.html
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' || e.code === 'EACCES') {
    console.error(`\nPort ${PORT} is used by another program. Close it, then start again.`);
    console.error(`(Spotify redirects to ${URL_}/callback, so the app must use this port.)`);
  } else {
    console.error(e);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`\nSpotify Migration is running on ${URL_}`);
  console.log('Keep this window open during the transfer. Close it to stop the app.\n');
  if (process.env.NO_BROWSER !== '1') {
    const opener =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', URL_]]
        : process.platform === 'darwin'
          ? ['open', [URL_]]
          : ['xdg-open', [URL_]];
    spawn(opener[0], opener[1], { stdio: 'ignore', detached: true, shell: false }).unref();
  }
});
