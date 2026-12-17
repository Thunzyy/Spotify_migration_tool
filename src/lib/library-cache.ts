import { clear, createStore, get, set } from 'idb-keyval';
import type { Category } from './transfer/types';
import type { LibraryPage, PageCache, PageProgress } from './transfer/library';

const store = createStore('spotify-migration-library', 'pages');
export const LIBRARY_TTL = 7 * 24 * 60 * 60_000;
type Snapshot = { owner: string; created: number };

export function fresh(created?: number, now = Date.now()) {
  return created != null && created <= now && now - created < LIBRARY_TTL;
}

export async function clearLibrary() {
  if (typeof indexedDB !== 'undefined') await clear(store).catch(() => undefined);
}

// A single snapshot per browser. A new source or manual refresh starts an empty generation.
export async function openLibrary(owner: string, force: boolean, active: () => boolean) {
  if (typeof indexedDB === 'undefined') return undefined;
  try {
    const old = await get<Snapshot>('snapshot', store);
    if (!force && old?.owner === owner && fresh(old.created)) return old;
    if (!active()) return;
    await clear(store);
    const snapshot = { owner, created: Date.now() };
    if (active()) await set('snapshot', snapshot, store);
    return snapshot;
  } catch {
    return undefined;
  }
}

export function pageCache(
  snapshot: Snapshot | undefined,
  category: Category,
  active: () => boolean,
  progress: (value: PageProgress) => void
): PageCache {
  const key = (i: number) => [snapshot!.owner, snapshot!.created, category, i];
  return {
    active,
    progress,
    async read(i) {
      if (!snapshot) return;
      return get<LibraryPage>(key(i), store).catch(() => undefined);
    },
    async write(i, page) {
      if (snapshot && active()) await set(key(i), page, store).catch(() => undefined);
    },
  };
}

export function preparationPercent(
  selected: Category[],
  complete: Partial<Record<Category, unknown>>,
  progress: Partial<Record<Category, PageProgress>> = {}
) {
  let read = 0;
  let total = 0;
  let pending = false;
  for (const key of selected) {
    const page = progress[key];
    const done = complete[key] !== undefined;
    if (!done && page?.total == null) return null;
    pending ||= !done;
    const size = page?.total ?? page?.read ?? 0;
    total += size;
    read += done ? size : Math.min(size, page?.read ?? 0);
  }
  if (!pending) return 100;
  return total ? Math.min(99, Math.floor((100 * read) / total)) : null;
}
