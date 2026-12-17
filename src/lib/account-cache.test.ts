import { describe, expect, it } from 'vitest';
import { afterLoadError, countsAreFresh, COUNTS_TTL_MS } from './account-cache';

const profile = { id: 'u1', displayName: 'Lucas' };

describe('afterLoadError', () => {
  it('keeps a known account on screen when Spotify limits or does not answer', () => {
    const shown = { status: 'ready' as const, profile, counts: { liked: 3 } };
    expect(afterLoadError(shown, 'limited')).toEqual({ ...shown, error: 'limited' });
    expect(afterLoadError(shown, 'network')).toEqual({ ...shown, error: 'network' });
    expect(afterLoadError(shown, 'quota')).toEqual({ ...shown, error: 'quota' });
  });

  it('drops the account when the login no longer works', () => {
    const shown = { status: 'ready' as const, profile };
    expect(afterLoadError(shown, 'expired')).toEqual({ status: 'error', error: 'expired' });
    expect(afterLoadError(shown, 'refused')).toEqual({ status: 'error', error: 'refused' });
  });

  it('reports the error when nothing is known yet', () => {
    expect(afterLoadError({ status: 'loading' }, 'limited')).toEqual({ status: 'error', error: 'limited' });
  });
});

describe('countsAreFresh', () => {
  it('reuses counts of the same account for a while', () => {
    const now = 1_000_000_000;
    const cached = { profile, counts: { liked: 3 }, countsAt: now - 1000 };
    expect(countsAreFresh(cached, 'u1', now)).toBe(true);
    expect(countsAreFresh(cached, 'u2', now)).toBe(false);
    expect(countsAreFresh({ ...cached, countsAt: now - COUNTS_TTL_MS - 1 }, 'u1', now)).toBe(false);
    expect(countsAreFresh(null, 'u1', now)).toBe(false);
  });
});
