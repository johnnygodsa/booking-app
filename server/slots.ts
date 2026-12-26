import type { Hours } from '../shared/types';
import { addDays, toLocal, toUtc, weekday } from './time';

export const RULES = { stepMin: 15, leadMin: 120, maxDaysAhead: 30 };

export interface Busy {
  staffId: number | null; // null blocks everyone
  start: number;
  end: number;
}

export interface Slot {
  start: number;
  end: number;
  minutes: number;
  staffIds: number[];
}

export const isFree = (busy: Busy[], staffId: number, start: number, end: number) =>
  !busy.some((b) => (b.staffId === null || b.staffId === staffId) && b.start < end && start < b.end);

export function computeSlots(input: {
  date: string;
  tz: string;
  now: number;
  hours: Hours[];
  durationMin: number;
  staffIds: number[];
  busy: Busy[];
}): Slot[] {
  const { date, tz, now, durationMin, staffIds, busy } = input;
  const today = toLocal(now, tz).date;
  if (date < today || date > addDays(today, RULES.maxDaysAhead)) return [];

  const day = input.hours.find((h) => h.weekday === weekday(date));
  if (!day) return [];
  const close = toUtc(date, day.closeMin, tz) ?? toUtc(date, day.closeMin + 60, tz)!;

  const slots: Slot[] = [];
  for (let minutes = day.openMin; minutes < day.closeMin; minutes += RULES.stepMin) {
    const start = toUtc(date, minutes, tz);
    if (start === null || start < now + RULES.leadMin * 60_000) continue;
    const end = start + durationMin * 60_000;
    if (end > close) continue;
    const free = staffIds.filter((id) => isFree(busy, id, start, end));
    if (free.length) slots.push({ start, end, minutes, staffIds: free });
  }
  return slots;
}
