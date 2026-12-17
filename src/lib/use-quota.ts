import { useApp } from '@/lib/app-state';
import { formatUntil } from '@/lib/format-until';
import { useI18n } from '@/lib/i18n';

/** "Quota used up until 16:14 ..." while Spotify's quota is spent, else undefined. */
export function useQuotaText(): string | undefined {
  const { quotaUntil } = useApp();
  const { t, lang } = useI18n();
  return quotaUntil && quotaUntil > Date.now() ? t.quotaUntil(formatUntil(quotaUntil, lang)) : undefined;
}
