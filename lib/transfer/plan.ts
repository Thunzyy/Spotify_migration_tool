import { isCopyable } from './library';
import type { Category, LibraryItem, PlaylistSummary, SkippedItem, SourceSnapshot } from './types';

export type { Category, SourceSnapshot } from './types';

export interface Selection {
  categories: Category[];
  /** Playlists to transfer (only used when `categories` contains 'playlists'). */
  playlistIds: string[];
}

export type StepKind = 'liked' | 'playlist-copy' | 'playlist-follow' | 'albums' | 'shows' | 'episodes' | 'artists';

/** Data the UI needs to label a step; the UI translates `kind`, these are raw names/ids. */
export interface StepLabel {
  name?: string;
  playlistId?: string;
}

interface BaseStep {
  /** Stable id: `liked`, `playlist:<id>`, `albums`, `shows`, `episodes`, `artists`. */
  id: string;
  label: StepLabel;
  /** Items to process (tracks for playlist-copy, known once read; `trackCount` until then). */
  total: number;
}

/** Liked songs, albums, shows, episodes, artists: items OLDEST FIRST. */
export interface LibraryStep extends BaseStep {
  kind: 'liked' | 'albums' | 'shows' | 'episodes' | 'artists';
  items: LibraryItem[];
  /** Local files left out while reading the source (liked songs only). */
  skippedLocal?: SkippedItem[];
}

export interface PlaylistCopyStep extends BaseStep {
  kind: 'playlist-copy';
  playlist: PlaylistSummary;
}

/** Following a playlist owned by someone else: a single `spotify:playlist:` save. */
export interface PlaylistFollowStep extends BaseStep {
  kind: 'playlist-follow';
  playlist: PlaylistSummary;
  items: LibraryItem[];
}

export type PlanStep = LibraryStep | PlaylistCopyStep | PlaylistFollowStep;

export interface TransferPlan {
  batchLikes?: boolean;
  version: 1;
  createdAt: string;
  sourceUserId: string;
  steps: PlanStep[];
}

const LIBRARY_CATEGORIES = ['albums', 'shows', 'episodes', 'artists'] as const;

const oldestFirst = (items: LibraryItem[] | undefined): LibraryItem[] => [...(items ?? [])].reverse();

/**
 * Build a plain JSON plan. Order: liked, selected playlists (oldest first), albums, shows,
 * episodes, artists. Items inside a step are oldest first so the destination ends up in the
 * same order as the source.
 */
export function buildPlan(snapshot: SourceSnapshot, selection: Selection, now: Date = new Date()): TransferPlan {
  const want = new Set(selection.categories);
  const steps: PlanStep[] = [];
  const userId = snapshot.profile.id;

  if (want.has('liked')) {
    const items = oldestFirst(snapshot.liked);
    const step: LibraryStep = { id: 'liked', kind: 'liked', label: {}, total: items.length, items };
    if (snapshot.likedLocal?.length) step.skippedLocal = snapshot.likedLocal.map((s) => ({ ...s }));
    steps.push(step);
  }

  if (want.has('playlists')) {
    const selected = new Set(selection.playlistIds);
    const playlists = (snapshot.playlists ?? []).filter((pl) => selected.has(pl.id)).reverse();
    for (const pl of playlists) {
      const playlist = { ...pl };
      const label: StepLabel = { name: pl.name, playlistId: pl.id };
      if (isCopyable(pl, userId)) {
        steps.push({ id: `playlist:${pl.id}`, kind: 'playlist-copy', label, total: pl.trackCount ?? 0, playlist });
      } else {
        steps.push({
          id: `playlist:${pl.id}`,
          kind: 'playlist-follow',
          label,
          total: 1,
          playlist,
          items: [{ uri: pl.uri, id: pl.id, name: pl.name }],
        });
      }
    }
  }

  for (const cat of LIBRARY_CATEGORIES) {
    if (!want.has(cat)) continue;
    const items = oldestFirst(snapshot[cat]);
    steps.push({ id: cat, kind: cat, label: {}, total: items.length, items });
  }

  return { version: 1, createdAt: now.toISOString(), sourceUserId: userId, steps };
}

export interface PlanPreview {
  liked: { toAdd: number; skippedLocal: number };
  playlists: { toCopy: number; toFollow: number; tracksToCopy: number; tracksUnknown: number };
  albums: { toAdd: number };
  shows: { toAdd: number };
  episodes: { toAdd: number };
  artists: { toAdd: number };
  /** Sum of every step `total` (playlist tracks counted from `trackCount` when known). */
  totalItems: number;
}

/** Counts for the confirmation screen. Pure, no network. */
export function previewPlan(plan: TransferPlan): PlanPreview {
  const preview: PlanPreview = {
    liked: { toAdd: 0, skippedLocal: 0 },
    playlists: { toCopy: 0, toFollow: 0, tracksToCopy: 0, tracksUnknown: 0 },
    albums: { toAdd: 0 },
    shows: { toAdd: 0 },
    episodes: { toAdd: 0 },
    artists: { toAdd: 0 },
    totalItems: 0,
  };
  for (const step of plan.steps) {
    preview.totalItems += step.total;
    switch (step.kind) {
      case 'liked':
        preview.liked.toAdd += step.items.length;
        preview.liked.skippedLocal += step.skippedLocal?.length ?? 0;
        break;
      case 'playlist-copy':
        preview.playlists.toCopy++;
        if (step.playlist.trackCount === undefined) preview.playlists.tracksUnknown++;
        else preview.playlists.tracksToCopy += step.playlist.trackCount;
        break;
      case 'playlist-follow':
        preview.playlists.toFollow++;
        break;
      default:
        preview[step.kind].toAdd += step.items.length;
    }
  }
  return preview;
}
