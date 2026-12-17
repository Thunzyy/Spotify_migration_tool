import type { Activity, RunState, SavedTransfer } from '../app-state';
import type { StoredToken } from '../spotify/oauth';
import { defaultSchedule, type ScheduleOptions } from './schedule';

export type JobInput = {
  saved: SavedTransfer;
  clientId: string;
  source: StoredToken;
  dest: StoredToken;
  notBefore: number;
};

export type JobStatus = Pick<SavedTransfer, 'progress' | 'earlier' | 'report'> & {
  run: RunState;
  activity: Activity[];
  quotaUntil: number;
  resumeAfterLimit?: boolean;
};

export type JobCommand = 'start' | 'status' | 'pause';

export type DailyStatus = {
  sourceId: string;
  destId: string;
  next: number;
  notBefore: number;
  last?: number;
  added: number;
  running: boolean;
  error?: 'expired' | 'limit' | 'failed';
};

export async function dailyCommand(
  command: 'daily' | 'configureDaily' | 'enableDaily' | 'disableDaily',
  input?: JobInput | ScheduleOptions
): Promise<{ daily: DailyStatus | null; options: ScheduleOptions }> {
  const res = await fetch('/api/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ command, input }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (command === 'disableDaily' && [400, 404, 405].includes(res.status))
    return { daily: null, options: defaultSchedule };
  if (!res.ok) throw new Error('Daily sync unavailable');
  const data = await res.json();
  if (!('daily' in data)) throw new Error('Invalid scheduler response');
  return { daily: data.daily, options: data.options ?? defaultSchedule };
}

export async function jobCommand(
  id: string,
  command: JobCommand,
  input?: JobInput
): Promise<JobStatus | null> {
  const res = await fetch('/api/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, command, input }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error('Launcher unavailable');
  const status = await res.json();
  if (!status?.run?.phase) throw new Error('Invalid launcher response');
  return status;
}
