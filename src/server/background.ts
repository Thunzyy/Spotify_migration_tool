import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { API_BASE, createSpotifyClient } from '../lib/spotify/client';
import { tokenProvider } from '../lib/spotify/oauth';
import { activityOf, haltError } from '../lib/transfer/activity';
import { runTransfer } from '../lib/transfer/runner';
import { mergeReports } from '../lib/transfer-view';
import type { JobInput, JobStatus } from '../lib/transfer/job';
import { dailyScheduler } from './daily';

// The browser owns the plan. The launcher owns exactly one writer and retains its latest result.
// OAuth grants live only in the running task, never in the status response.
export function startJob(
  input: JobInput,
  upstream: typeof fetch = fetch,
  checkpoint: (value: JobStatus) => void = () => {}
) {
  const { saved, clientId } = input;
  const controller = new AbortController();
  const { signal } = controller;
  const status: JobStatus = {
    progress: saved.progress,
    earlier: saved.earlier,
    activity: [],
    run: { phase: 'running' },
    quotaUntil: input.notBefore,
  };
  let lastWrite = 0;
  const save = () => {
    checkpoint(status);
    lastWrite = Date.now();
  };
  const gate = {
    until: () => status.quotaUntil,
    block: (until: number) => {
      status.quotaUntil = until;
      save();
    },
  };
  const delay = async (ms: number) => {
    const until = Date.now() + ms;
    while (until > Date.now()) await sleep(Math.min(until - Date.now(), 3600000), undefined, { signal });
  };
  const client = (role: 'source' | 'dest') =>
    createSpotifyClient({
      getToken: tokenProvider(
        clientId,
        async () => input[role],
        async (next) => {
          input[role] = next;
          save();
        }
      ),
      gate,
      sleep: delay,
      waitForCapacity: true,
      fetchImpl: (url, init) => {
        if (signal.aborted || typeof url !== 'string' || !url.startsWith(API_BASE))
          throw new Error('Stopped');
        return upstream(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(60000) });
      },
      onRateLimit: (ms) => {
        status.run.waitUntil = Date.now() + ms;
        save();
      },
    });
  const source = client('source');
  const dest = client('dest');

  async function run() {
    let verified = false;
    while (!signal.aborted) {
      while (status.quotaUntil > Date.now()) {
        await delay(Math.min(status.quotaUntil - Date.now() + 250, 3600000));
      }
      status.quotaUntil = 0;
      if (!verified) {
        try {
          const from = await source.get<{ id: string }>('me');
          const to = await dest.get<{ id: string }>('me');
          if (from.id !== saved.sourceId || to.id !== saved.destId || from.id === to.id) {
            status.run = { phase: 'paused', error: 'accounts' };
            return;
          }
          verified = true;
        } catch (error) {
          if (status.quotaUntil > Date.now()) continue;
          throw error;
        }
      }
      const report = await runTransfer({
        plan: saved.plan,
        source,
        dest,
        progress: status.progress,
        signal,
        onProgress: (progress) => {
          const created = Object.entries(progress).some(
            ([id, step]) => step.destPlaylistId && !status.progress[id]?.destPlaylistId
          );
          status.progress = progress;
          if (created || Date.now() - lastWrite >= 1000) save();
        },
        onEvent: (event) => {
          if (event.type === 'step-progress') status.run.current = event.current;
          const line = activityOf(event);
          if (line) {
            status.activity.unshift(line);
            if (status.activity.length > 200) status.activity.pop();
          }
        },
      });
      const reports = [...(status.earlier ?? []), report];
      if (!report.stopped) {
        status.report = mergeReports(reports);
        status.run = { phase: 'finished' };
        return;
      }
      status.earlier = reports;
      save();
      if (!signal.aborted && report.halted?.status === 429 && status.quotaUntil > Date.now()) continue;
      status.run = {
        phase: 'paused',
        error: !signal.aborted && report.halted ? haltError(report.halted.status) : undefined,
      };
      return;
    }
  }

  save();
  const done = run()
    .catch((error) => {
      status.run = { phase: 'paused', error: signal.aborted ? undefined : haltError(error?.status) };
    })
    .finally(save);
  return {
    status,
    done,
    pause: () => {
      if (status.run.phase === 'running') {
        status.run.phase = 'stopping';
        controller.abort();
        save();
      }
    },
  };
}

// The desktop launcher keeps progress only. A host may provide a protected store for active work.
export interface PendingStore {
  load(): { id: string; input: JobInput } | undefined;
  save(id: string, input: JobInput): void;
  clear(): void;
}

export function createJobHandler(upstream: typeof fetch = fetch, file?: string, pending?: PendingStore, dailyKey?: string) {
  function checkpoint(id: string, value: JobStatus) {
    if (!file) return;
    try {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      const { progress, report, earlier } = value;
      const quotaUntil = Math.max(value.quotaUntil, value.run.waitUntil ?? 0);
      const resumeAfterLimit = value.run.phase === 'running' && quotaUntil > Date.now();
      writeFileSync(file + '.tmp', JSON.stringify({ id, progress, quotaUntil, report, earlier, resumeAfterLimit }), {
        mode: 0o600,
      });
      renameSync(file + '.tmp', file);
    } catch {
      console.warn('Could not save the launcher checkpoint.');
    }
  }

  function restore(id: string): JobStatus | undefined {
    if (!file) return;
    try {
      const record = JSON.parse(readFileSync(file, 'utf8'));
      if (record.id !== id) return;
      const { progress, quotaUntil, report, earlier } = record;
      return {
        progress,
        quotaUntil,
        report,
        earlier,
        activity: [],
        run: { phase: report ? 'finished' : 'paused' },
        resumeAfterLimit: !report && record.resumeAfterLimit === true,
      };
    } catch {
      return;
    }
  }
  let current: { id: string; job: ReturnType<typeof startJob> } | undefined;
  function launch(id: string, input: JobInput) {
    let source = input.source;
    let dest = input.dest;
    pending?.save(id, input);
    const job = startJob(input, upstream, (status) => {
      checkpoint(id, status);
      if (status.run.phase !== 'running') pending?.clear();
      else if (source !== input.source || dest !== input.dest) {
        pending?.save(id, input);
        source = input.source;
        dest = input.dest;
      }
    });
    current = { id, job };
  }

  const previous = pending?.load();
  if (previous) {
    const { id, input } = previous;
    const last = restore(id);
    if (last && !last.report) {
      input.saved = { ...input.saved, progress: last.progress, earlier: last.earlier };
      input.notBefore = Math.max(input.notBefore, last.quotaUntil);
      launch(id, input);
    } else pending?.clear();
  }

  const busy = () => !!current && ['running', 'stopping'].includes(current.job.status.run.phase);
  const daily = file && dailyKey ? dailyScheduler(file + '.daily', dailyKey, upstream, busy) : undefined;
  return async (req: IncomingMessage, res: ServerResponse) => {
    function send(code: number, value: unknown = {}) {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(value));
    }
    const host = '127.0.0.1:' + req.socket.localPort;
    if (
      req.method !== 'POST' ||
      req.headers.host !== host ||
      req.headers.origin !== 'http://' + host ||
      req.headers['content-type'] !== 'application/json'
    )
      return send(403);
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) return send(413);
        chunks.push(chunk);
      }
      const { id, command, input } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (daily && ['daily', 'configureDaily', 'enableDaily', 'disableDaily'].includes(command)) {
        if (command === 'configureDaily') daily.configure(input);
        if (command === 'enableDaily') daily.enable(input);
        if (command === 'disableDaily') daily.disable();
        return send(200, { daily: daily.status(), options: daily.options() });
      }
      if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) return send(400);
      if (command === 'start' && current?.id !== id) {
        if (busy() || daily?.running()) return send(409);
        if (
          !input?.source ||
          !input.dest ||
          !input.clientId ||
          !input.saved?.plan?.steps ||
          input.saved.sourceId !== input.saved.plan.sourceUserId ||
          input.saved.sourceId === input.saved.destId ||
          !Number.isFinite(input.notBefore)
        )
          return send(400);
        launch(id, input);
      }
      if (!current || current.id !== id) {
        const previous = command === 'status' && restore(id);
        return previous ? send(200, previous) : send(404);
      }
      if (command === 'pause') current.job.pause();
      send(200, current.job.status);
    } catch {
      send(400);
    }
  };
}
