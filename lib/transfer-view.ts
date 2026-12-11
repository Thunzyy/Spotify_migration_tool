import type { SavedTransfer } from '@/lib/app-state';
import type { PlanStep, StepKind } from '@/lib/transfer/plan';
import type { StepReport, TransferReport } from '@/lib/transfer/runner';

type Labels = Record<'liked' | 'albums' | 'shows' | 'episodes' | 'artists', string>;

export function stepTitle(step: { kind: StepKind; label: { name?: string } }, t: Labels): string {
  if (step.kind === 'playlist-copy' || step.kind === 'playlist-follow') return step.label.name ?? '';
  return t[step.kind];
}

export function stepTotal(step: PlanStep, saved: SavedTransfer): number {
  return saved.progress[step.id]?.total ?? step.total;
}

export function overallProgress(saved: SavedTransfer): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const step of saved.plan.steps) {
    const p = saved.progress[step.id];
    const stepTotalValue = p?.total ?? step.total;
    total += stepTotalValue;
    done += p?.status === 'done' ? stepTotalValue : Math.min(p?.done ?? 0, stepTotalValue);
  }
  return { done, total };
}

/** A paused then resumed transfer has one report per run: add them up. */
export function mergeReports(reports: TransferReport[]): TransferReport {
  const last = reports[reports.length - 1]!;
  const steps = new Map<string, StepReport>();
  for (const r of reports) {
    for (const s of r.steps) {
      const prev = steps.get(s.stepId);
      steps.set(
        s.stepId,
        prev
          ? {
              ...s,
              added: prev.added + s.added,
              alreadyThere: prev.alreadyThere + s.alreadyThere,
              skippedLocal: prev.skippedLocal + s.skippedLocal,
              failed: [...prev.failed, ...s.failed],
            }
          : { ...s, failed: [...s.failed] }
      );
    }
  }
  const merged = last.steps.map((s) => steps.get(s.stepId)!);
  return {
    startedAt: reports[0]!.startedAt,
    finishedAt: last.finishedAt,
    stopped: last.stopped,
    steps: merged,
    totals: merged.reduce(
      (t, s) => ({
        added: t.added + s.added,
        alreadyThere: t.alreadyThere + s.alreadyThere,
        skippedLocal: t.skippedLocal + s.skippedLocal,
        failed: t.failed + s.failed.length,
      }),
      { added: 0, alreadyThere: 0, skippedLocal: 0, failed: 0 }
    ),
  };
}

/** A failure a retry can redo: a refused library item, or a step that stopped part way. */
export function isRetryable(s: StepReport, f: StepReport['failed'][number]): boolean {
  if (!f.uri) return true; // the step itself failed: it resumes from its position
  if (s.kind === 'playlist-copy') return false; // a playlist track cannot be put back at its place
  // Not found or not available for the account: Spotify will answer the same again.
  return f.status !== 404 && f.status !== 403;
}

export function retryableCount(report: TransferReport): number {
  return report.steps.reduce((n, s) => n + s.failed.filter((f) => isRetryable(s, f)).length, 0);
}

/**
 * The same transfer, set up to redo only what failed. The finished report is kept as history,
 * minus the failures being retried, so the final report counts every item once.
 */
export function prepareRetry(saved: SavedTransfer): SavedTransfer | null {
  const report = saved.report;
  if (!report || retryableCount(report) === 0) return null;
  const byStep = new Map(report.steps.map((s) => [s.stepId, s]));
  const progress = { ...saved.progress };

  const steps = saved.plan.steps.map((step): PlanStep => {
    const sr = byStep.get(step.id);
    const retry = sr ? sr.failed.filter((f) => isRetryable(sr, f)) : [];
    if (!retry.length) return step;
    if (retry.some((f) => !f.uri)) {
      // Step-level failure: resume from where it stopped (a playlist keeps its copy).
      progress[step.id] = { ...progress[step.id]!, status: 'pending' };
      return step;
    }
    const uris = new Set(retry.map((f) => f.uri));
    if (!('items' in step)) return step;
    const items = step.items.filter((i) => uris.has(i.uri));
    progress[step.id] = { done: 0, total: items.length, status: 'pending', localCounted: true };
    return { ...step, items, total: items.length } as PlanStep;
  });

  const history: TransferReport = {
    ...report,
    steps: report.steps.map((s) => ({ ...s, failed: s.failed.filter((f) => !isRetryable(s, f)) })),
  };
  history.totals = { ...report.totals, failed: retryableFailedLeft(history) };

  return {
    plan: { ...saved.plan, steps },
    progress,
    sourceId: saved.sourceId,
    destId: saved.destId,
    earlier: [history],
  };
}

const retryableFailedLeft = (r: TransferReport) => r.steps.reduce((n, s) => n + s.failed.length, 0);
