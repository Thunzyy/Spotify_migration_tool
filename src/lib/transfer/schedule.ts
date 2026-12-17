// Days use ISO order, Monday = 1.
export type ScheduleOptions = { time: string; days: number[] };
export const defaultSchedule: ScheduleOptions = { time: '04:00', days: [1, 2, 3, 4, 5, 6, 7] };

export function validSchedule(value: ScheduleOptions): boolean {
  return (
    typeof value?.time === 'string' &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(value.time) &&
    Array.isArray(value.days) &&
    value.days.length > 0 &&
    value.days.length <= 7 &&
    value.days.every(
      (day, i) =>
        Number.isInteger(day) && day >= 1 && day <= 7 && (i === 0 || day > value.days[i - 1])
    )
  );
}

const paris = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parisClock(at: number) {
  const fields = Object.fromEntries(
    paris.formatToParts(at).map(({ type, value }) => [type, Number(value)])
  );
  return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour, fields.minute);
}

export function nextDaily(now: number, options = defaultSchedule) {
  if (!validSchedule(options)) throw new Error('Invalid schedule');
  const [hours, minutes] = options.time.split(':').map(Number);
  const today = Math.floor(parisClock(now) / 86400000) * 86400000;
  for (let i = 0; i <= 7; i++) {
    const day = today + i * 86400000;
    if (!options.days.includes(new Date(day).getUTCDay() || 7)) continue;
    const target = day + (hours * 60 + minutes) * 60000;
    // Paris is UTC+2 or UTC+1. Pick the first occurrence in autumn.
    const early = target - 7200000;
    let at = early;
    if (parisClock(early) !== target) {
      at = target - 3600000;
      // A missing spring hour runs at the first valid minute after the jump.
      if (parisClock(at) > target) at -= minutes * 60000;
    }
    if (at > now) return at;
  }
  throw new Error('No scheduled day');
}
