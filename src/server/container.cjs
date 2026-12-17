'use strict';
const fs = require('node:fs');
const http = require('node:http');
const crypto = require('node:crypto');
const { createJobHandler } = require('./jobs.cjs');
const { serve } = require('./http.cjs');
process.umask(0o077);

const file = '/data/pending.bin';
const keyFile = '/keys/worker.key';
if (!fs.existsSync(keyFile)) {
  if (fs.existsSync(file)) throw new Error('Missing encryption key for pending work');
  fs.writeFileSync(keyFile, crypto.randomBytes(32), { flag: 'wx', mode: 0o600 });
}
const key = fs.readFileSync(keyFile);
const pending = {
  save(id, input) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const payload = Buffer.concat([
      cipher.update(JSON.stringify({ id, input }), 'utf8'),
      cipher.final(),
    ]);
    fs.writeFileSync(file + '.tmp', Buffer.concat([iv, cipher.getAuthTag(), payload]), {
      mode: 0o600,
    });
    fs.renameSync(file + '.tmp', file);
  },
  load() {
    if (!fs.existsSync(file)) return;
    const raw = fs.readFileSync(file);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(
      Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
    );
  },
  clear() {
    fs.rmSync(file, { force: true });
    fs.rmSync(file + '.tmp', { force: true });
  },
};

const handleJob = createJobHandler(fetch, '/data/progress.json', pending, '/keys/daily.key');

// Compose publishes the port on host loopback only.
http.createServer(serve('/app/web', handleJob, { container: true })).listen(8787, '0.0.0.0');
