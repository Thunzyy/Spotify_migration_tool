import type { Activity, RunError } from '../app-state';
import type { TransferEvent } from './runner';

export function activityOf(e: TransferEvent): Activity | null {
  const at = Date.now();
  switch (e.type) {
    case 'item-added':
      return { at, kind: 'added', stepId: e.stepId, count: e.count, ...(e.name ? { name: e.name } : {}) };
    case 'item-skipped':
      return e.reason === 'already-there'
        ? { at, kind: 'already', stepId: e.stepId, ...(e.name ? { name: e.name } : {}) }
        : null;
    case 'item-failed':
      return { at, kind: 'failed', stepId: e.stepId, ...(e.name ? { name: e.name } : {}) };
    case 'step-done':
      return { at, kind: 'step-done', stepId: e.stepId };
    default:
      return null;
  }
}

export function haltError(status?: number): RunError {
  if (status === 401) return 'expired';
  if (status === 429) return 'limit';
  return 'network';
}
