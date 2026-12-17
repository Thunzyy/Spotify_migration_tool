import { LIBRARY_TTL } from './library-cache';
import type { LibraryCounts } from '@/lib/transfer/library';
import type { Profile } from '@/lib/transfer/types';

export type AccountError = 'refused' | 'expired' | 'network' | 'login' | 'limited' | 'quota';
export type Account = {
  status: 'empty' | 'loading' | 'ready' | 'error';
  profile?: Profile;
  /** What the account holds, to tell two accounts apart. Arrives after the profile. */
  counts?: LibraryCounts;
  error?: AccountError;
};

/** Last known profile and counts of a logged-in account, shown at once on the next start. */
export type CachedAccount = { profileAt?: number; profile: Profile; counts?: LibraryCounts; countsAt?: number };

export const accountKey = (role: 'source' | 'dest') => `account.${role}`;
export const COUNTS_TTL_MS = LIBRARY_TTL;

/** A login that still works stays on screen; only a dead or refused login empties the card. */
export function afterLoadError(current: Account, error: AccountError): Account {
  if (current.profile && (error === 'limited' || error === 'quota' || error === 'network')) return { ...current, status: 'ready', error };
  return { status: 'error', error };
}

export function countsAreFresh(cached: CachedAccount | null, id: string, now = Date.now()): boolean {
  return !!cached?.counts && cached.profile.id === id && !!cached.countsAt && now - cached.countsAt < COUNTS_TTL_MS;
}
