export interface Profile {
  id: string;
  displayName: string;
  email?: string;
  imageUrl?: string;
}

/** A saved track, album, show, episode or followed artist. */
export interface LibraryItem {
  uri: string;
  id: string;
  name: string;
  /** Artist of a track or album, show of an episode: tells apart items with the same name. */
  by?: string;
  /** ISO date the item was saved on the source account (absent for artists). */
  addedAt?: string;
}

export interface PlaylistSummary {
  snapshotId?: string;
  id: string;
  uri: string;
  name: string;
  description: string;
  public: boolean;
  collaborative: boolean;
  ownerId: string;
  imageUrl?: string;
  trackCount?: number;
}

/** A local file met while reading: it cannot be transferred. */
export interface SkippedItem {
  uri: string;
  name?: string;
}

/** Optional collector the readers fill with what they had to leave out. */
export interface ReadStats {
  skippedLocal: number;
  localItems: SkippedItem[];
}

export const newReadStats = (): ReadStats => ({ skippedLocal: 0, localItems: [] });

export type Category = 'liked' | 'playlists' | 'albums' | 'shows' | 'episodes' | 'artists';

export const CATEGORIES: Category[] = ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'];

/**
 * Everything read from the source account. Plain JSON: safe to persist.
 * Categories that were not loaded are left undefined.
 */
export interface SourceSnapshot {
  profile: Profile;
  liked?: LibraryItem[];
  /** Local files found among liked songs (they are not transferable). */
  likedLocal?: SkippedItem[];
  playlists?: PlaylistSummary[];
  albums?: LibraryItem[];
  shows?: LibraryItem[];
  episodes?: LibraryItem[];
  artists?: LibraryItem[];
}
