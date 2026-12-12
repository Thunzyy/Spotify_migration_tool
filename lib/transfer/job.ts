import type { Activity, RunState, SavedTransfer } from '../app-state';
import type { StoredToken } from '../spotify/oauth';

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
};

export type JobCommand = 'start' | 'status' | 'pause';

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
