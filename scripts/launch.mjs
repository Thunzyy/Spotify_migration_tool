// Installs dependencies, builds the web app when the sources changed, serves it on
// http://127.0.0.1:8081 and opens the browser. Used by the double-click launchers.
import { printBanner } from './banner.mjs';
import { execSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

printBanner();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const HOST = '127.0.0.1';
let port = Number(process.env.PORT || 8081);
const lastPort = process.env.PORT ? port : port + 10;
const address = () => 'http://' + HOST + ':' + port;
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
require('tsx/cjs');
const handleJob = require('./background.ts').createJobHandler(
  fetch, path.join(os.homedir(), '.spotify-migration', 'last-transfer.json')
);
const { handleSettings } = require('./settings-env.cjs');
const { handleSpotify } = require('./spotify-proxy.cjs');

const server = http.createServer((req, res) => {
  if (req.method === 'HEAD' && req.url === '/_spotify-migration') {
    res.writeHead(204, { 'X-Spotify-Migration': 'ready' }).end();
    return;
  }
  if (req.url === '/api/transfer') {
    void handleJob(req, res);
    return;
  }
  if (handleSettings(req, res) || handleSpotify(req, res)) return;
  const pathname = decodeURIComponent(new URL(req.url, address()).pathname);
  let file = path.join(dist, pathname);
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    file = path.join(dist, 'index.html'); // single page app: every route is index.html
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

// A second double-click should reopen the same browser storage and transfer.
async function alreadyRunning() {
  try {
    const res = await fetch(address() + '/_spotify-migration', {
      method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(1000),
    });
    return res.status === 204 && res.headers.get('x-spotify-migration') === 'ready';
  } catch {
    return false;
  }
}

server.on('error', async (error) => {
  if (error.code === 'EADDRINUSE' || error.code === 'EACCES') {
    if (await alreadyRunning()) return openApp(true);
    if (port < lastPort) {
      console.log('Port ' + port + ' unavailable, trying ' + (port + 1) + '...');
      server.listen(++port, HOST);
      return;
    }
  }
  console.error(error);
  process.exitCode = 1;
});

server.once('listening', () => {
  port = server.address().port;
  openApp(false);
});
server.listen(port, HOST);

function openApp(reused) {
  const url = address();
  console.log('Spotify Migration is running on ' + url);
  console.log('Spotify Redirect URI: ' + url + '/callback');
  if (!reused) console.log('Keep this window open during the transfer. Close it to stop the app.\n');
  if (process.env.NO_BROWSER !== '1') {
    const opener =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '""', url]]
        : process.platform === 'darwin'
          ? ['open', [url]]
          : ['xdg-open', [url]];
    spawn(opener[0], opener[1], { stdio: 'ignore', detached: true, shell: false }).unref();
  }
}
