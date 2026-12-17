import type { SavedTransfer } from '@/lib/app-state';
import type { PlanStep, StepKind } from '@/lib/transfer/plan';
import type { StepReport, TransferReport } from '@/lib/transfer/runner';
import type { LibraryCounts } from './transfer/library';

/** Project the original destination snapshot, never the previous render's counters. */
export function destinationCounts(saved: SavedTransfer, cached?: LibraryCounts): LibraryCounts | undefined {
  const base = saved.destCounts;
  const counts = { ...cached };
  const history = new Map<string, { added: number; skipped: number }>();
  for (const report of saved.report ? [saved.report] : saved.earlier ?? []) {
    for (const step of report.steps) {
      const prev = history.get(step.stepId);
      history.set(step.stepId, {
        added: (prev?.added ?? 0) + step.added,
        skipped: (prev?.skipped ?? 0) + step.alreadyThere,
      });
    }
  }
  let playlists = 0;
  for (const step of saved.plan.steps) {
    const entry = saved.progress[step.id];
    if (step.kind === 'playlist-copy') {
      if (entry?.destPlaylistId) playlists++;
      continue;
    }
    if (step.kind === 'shows' || step.kind === 'episodes') continue;
    const prior = history.get(step.id);
    const present = Math.max(0, (entry?.done ?? 0) - (entry?.failed ?? 0));
    const skipped = entry?.alreadyThere ?? prior?.skipped ?? 0;
    const added = Math.max(prior?.added ?? 0, (entry?.beforeRetry ?? 0) + present - skipped);
    if (step.kind === 'playlist-follow') {
      if (added > 0) playlists++;
      continue;
    }
    // Older transfers may have a mid-transfer cache, not a starting count.
    // In that case the number confirmed present is a floor, not a delta.
    const key = step.kind;
    if (present || added || base?.[key] != null) {
      counts[key] = Math.max(cached?.[key] ?? 0, present, (base?.[key] ?? 0) + added);
    }
  }
  if (playlists || base?.playlists != null) {
    counts.playlists = Math.max(cached?.playlists ?? 0, (base?.playlists ?? 0) + playlists);
  }
  return Object.keys(counts).length ? counts : undefined;
}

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
    progress[step.id] = { done: 0, total: items.length, status: 'pending', localCounted: true, beforeRetry: sr!.added };
    return { ...step, items, total: items.length } as PlanStep;
  });

  const history: TransferReport = {
    ...report,
    steps: report.steps.map((s) => ({ ...s, failed: s.failed.filter((f) => !isRetryable(s, f)) })),
  };
  history.totals = { ...report.totals, failed: retryableFailedLeft(history) };

  return {
    ...saved,
    report: undefined,
    plan: { ...saved.plan, steps },
    progress,
    sourceId: saved.sourceId,
    destId: saved.destId,
    earlier: [history],
  };
}

const retryableFailedLeft = (r: TransferReport) => r.steps.reduce((n, s) => n + s.failed.length, 0);
