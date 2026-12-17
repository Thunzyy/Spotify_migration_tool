import { createStore, del, get, set } from 'idb-keyval';
import type { SavedTransfer } from '../app-state';
import { loadJSON, remove, saveJSON } from '../storage';

// Library refreshes and account changes must never evict a pending transfer.
const store = createStore('spotify-migration-transfer', 'transfers');
const key = 'transfer';
let large = false;
let writing = Promise.resolve();

export async function loadTransfer(): Promise<SavedTransfer | null> {
  const saved = await loadJSON<SavedTransfer | { indexed: true }>(key);
  if (!saved || !('indexed' in saved)) return saved;
  large = true;
  const transfer = await get<SavedTransfer>(key, store);
  if (!transfer) throw new Error('Transfer record missing');
  return transfer;
}

async function write(next: SavedTransfer | null) {
  if (!next) {
    await remove(key);
    if (large) await del(key, store).catch(() => undefined);
    large = false;
    return;
  }
  // Keep the storage format used by earlier builds.
  if (!large) {
    try {
      await saveJSON(key, next);
      return;
    } catch (error) {
      if (typeof indexedDB === 'undefined') throw error;
    }
  }
  await set(key, next, store);
  if (!large) await saveJSON(key, { indexed: true });
  large = true;
}

export function saveTransfer(next: SavedTransfer | null) {
  const result = writing.then(() => write(next));
  writing = result.catch(() => undefined);
  return result;
}
