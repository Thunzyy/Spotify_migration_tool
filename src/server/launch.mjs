// Installs dependencies, builds the web app when the sources changed, serves it on
// http://127.0.0.1:8081 and opens the browser. Used by the double-click launchers.
import { printBanner } from './banner.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
import { createHash } from 'node:crypto';
import { execSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

printBanner();
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');
const HOST = '127.0.0.1';
// Local browser data and the Spotify callback both belong to the port used last time.
const portFile = path.join(os.homedir(), '.spotify-migration', 'port');
let preferred;
try {
  preferred = Number(fs.readFileSync(portFile, 'utf8'));
} catch {
  // First launch.
}
const ports = Array.from({ length: 11 }, (_, i) => 8081 + i);
if (ports.includes(preferred)) ports.unshift(...ports.splice(ports.indexOf(preferred), 1));
let port = process.env.PORT ? Number(process.env.PORT) : ports.shift();
const address = () => 'http://' + HOST + ':' + port;
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (args) => execSync([npm, ...args].join(' '), { cwd: root, stdio: 'inherit' });

// Hash contents instead of timestamps so extracting an update over a previous copy works.
function fingerprint(inputs) {
  const hash = createHash('sha256');
  function add(relative) {
    const file = path.join(root, relative);
    if (fs.statSync(file).isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) add(path.join(relative, name));
    } else {
      hash.update(relative).update(fs.readFileSync(file));
    }
  }
  inputs.forEach(add);
  return hash.digest('hex');
}

function matches(file, hash) {
  return fs.existsSync(file) && fs.readFileSync(file, 'utf8') === hash;
}

const packages = ['package.json', 'package-lock.json'];
const stamp = path.join(root, 'node_modules', '.launch-installed');
const dependencies = fingerprint(packages);
if (!matches(stamp, dependencies) || !['vite', 'tsx'].every((name) =>
  fs.existsSync(path.join(root, 'node_modules', name, 'package.json'))
)) {
  console.log('Installing dependencies...');
  const install = () => run(['ci', '--include=dev', '--no-audit', '--no-fund']);
  try {
    install();
  } catch (error) {
    // Windows scanners can briefly lock a directory during npm ci cleanup.
    if (process.platform !== 'win32' || ![-4048, -4082, -4051].includes(error.status | 0)) throw error;
    console.log('Windows locked a dependency. Retrying in two seconds...');
    await sleep(2000);
    install();
  }
  fs.writeFileSync(stamp, dependencies);
}

const inputs = [...packages, 'src', 'docs/spotify.svg',
  'index.html', 'vite.config.mts', 'tsconfig.json'];
const buildHash = fingerprint(inputs);
const built = path.join(dist, '.launch-built');
if (!matches(built, buildHash) || !fs.existsSync(path.join(dist, 'index.html'))) {
  console.log('Building the React app...');
  run(['run', 'build']);
  fs.writeFileSync(built, buildHash);
}

// Serve the production bundle and the local APIs.
const require = createRequire(import.meta.url);
require('tsx/cjs');
const { serve } = require('./http.cjs');
let handleJob;
const server = http.createServer(serve(dist, (req, res) => handleJob(req, res)));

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
    if (!process.env.PORT && ports.length) {
      const next = ports.shift();
      console.log('Port ' + port + ' unavailable, trying ' + next + '...');
      port = next;
      server.listen(port, HOST);
      return;
    }
  }
  console.error(error);
  process.exitCode = 1;
});

server.once('listening', () => {
  handleJob = require('./background.ts').createJobHandler(
    fetch, path.join(os.homedir(), '.spotify-migration', 'last-transfer.json'),
    undefined, path.join(os.homedir(), '.spotify-migration', 'daily.key')
  );
  port = server.address().port;
  openApp(false);
});
server.listen(port, HOST);

function openApp(reused) {
  if (!process.env.PORT && port !== preferred) {
    try {
      fs.mkdirSync(path.dirname(portFile), { recursive: true });
      fs.writeFileSync(portFile, String(port));
    } catch {
      console.warn('Could not remember the port. Use PORT=' + port + ' next time.');
    }
  }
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
