// Calendar dates are 'YYYY-MM-DD' strings and times of day are minutes, both in the shop's zone.
const formatters = new Map<string, Intl.DateTimeFormat>();

export function toLocal(ms: number, tz: string): { date: string; minutes: number } {
  let fmt = formatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(tz, fmt);
  }
  const p = Object.fromEntries(fmt.formatToParts(ms).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

const wallClock = (date: string, minutes: number) => Date.parse(`${date}T00:00:00Z`) + minutes * 60_000;

/**
 * UTC instant for a local wall-clock time. Returns null for times skipped when clocks
 * spring forward; for times repeated when they fall back, returns the first occurrence.
 */
export function toUtc(date: string, minutes: number, tz: string): number | null {
  const wall = wallClock(date, minutes);
  const offsetAt = (ms: number) => {
    const local = toLocal(ms, tz);
    return wallClock(local.date, local.minutes) - ms;
  };
  const candidates = [wall - offsetAt(wall - 86_400_000), wall - offsetAt(wall + 86_400_000)];
  const matches = candidates.filter((ms) => {
    const local = toLocal(ms, tz);
    return local.date === date && local.minutes === minutes;
  });
  return matches.length ? Math.min(...matches) : null;
}

export function addDays(date: string, days: number): string {
  return new Date(wallClock(date, days * 1440)).toISOString().slice(0, 10);
}

export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
