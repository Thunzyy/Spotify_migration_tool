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
