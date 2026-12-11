import { describe, expect, it } from 'vitest';
import { formatUntil } from './format-until';

describe('formatUntil', () => {
  const now = new Date(2026, 11, 12, 9, 0).getTime();
  it('gives the time alone on the same day', () => {
    expect(formatUntil(new Date(2026, 11, 12, 16, 14).getTime(), 'fr', now)).toBe('16:14');
  });
  it('adds the day otherwise', () => {
    expect(formatUntil(new Date(2026, 11, 13, 8, 5).getTime(), 'fr', now)).toBe('dimanche 08:05');
    expect(formatUntil(new Date(2026, 11, 13, 8, 5).getTime(), 'en', now)).toBe('Sunday 08:05');
  });
});
