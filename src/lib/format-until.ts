/** "16:14" today, "dimanche 08:05" on another day. */
export function formatUntil(at: number, lang: 'fr' | 'en', now = Date.now()): string {
  const locale = lang === 'fr' ? 'fr-FR' : 'en-GB';
  const date = new Date(at);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  if (date.toDateString() === new Date(now).toDateString()) return time;
  return `${new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(date)} ${time}`;
}
