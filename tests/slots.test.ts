import { describe, expect, it } from 'vitest';
import { computeSlots } from '../server/slots';
import { toUtc, weekday } from '../server/time';

const tz = 'America/New_York';
const iso = (ms: number) => new Date(ms).toISOString();
const slotsFor = (date: string, extra: Partial<Parameters<typeof computeSlots>[0]> = {}) =>
  computeSlots({
    date,
    tz,
    now: Date.parse(`${date}T00:00:00Z`) - 3 * 86_400_000,
    hours: [{ weekday: weekday(date), openMin: 9 * 60, closeMin: 11 * 60 }],
    durationMin: 60,
    staffIds: [1],
    busy: [],
    ...extra,
  });

describe('slot calculation', () => {
  it('fits the service inside opening hours', () => {
    expect(slotsFor('2027-01-12').map((s) => s.minutes)).toEqual([540, 555, 570, 585, 600]);
  });

  it('excludes times overlapping a booking but allows back-to-back ones', () => {
    const start = toUtc('2027-01-12', 600, tz)!;
    const busy = [{ staffId: 1, start, end: start + 3_600_000 }];
    expect(slotsFor('2027-01-12', { busy }).map((s) => s.minutes)).toEqual([540]);
    expect(slotsFor('2027-01-12', { busy, staffIds: [1, 2] })[4].staffIds).toEqual([2]);
  });

  it('treats a block without a barber as closing the whole shop', () => {
    const start = toUtc('2027-01-12', 0, tz)!;
    expect(slotsFor('2027-01-12', { busy: [{ staffId: null, start, end: start + 86_400_000 }], staffIds: [1, 2] })).toEqual([]);
  });

  it('applies the notice period, the booking horizon and closed days', () => {
    const now = toUtc('2027-01-12', 8 * 60, tz)!;
    expect(slotsFor('2027-01-12', { now })[0].minutes).toBe(600);
    expect(slotsFor('2027-01-11', { now })).toEqual([]);
    expect(slotsFor('2027-02-12', { now })).toEqual([]);
    expect(slotsFor('2027-01-12', { hours: [] })).toEqual([]);
  });
});

describe('daylight saving time', () => {
  it('keeps wall-clock opening time across the spring change', () => {
    expect(iso(slotsFor('2027-03-13')[0].start)).toBe('2027-03-13T14:00:00.000Z');
    expect(iso(slotsFor('2027-03-14')[0].start)).toBe('2027-03-14T13:00:00.000Z');
  });

  it('never offers a skipped time', () => {
    const hours = [{ weekday: weekday('2027-03-14'), openMin: 60, closeMin: 240 }];
    const slots = slotsFor('2027-03-14', { hours, durationMin: 30 });
    expect(slots.map((s) => s.minutes)).toEqual([60, 75, 90, 105, 180, 195, 210]);
    expect(slots.every((s) => s.end - s.start === 30 * 60_000)).toBe(true);
  });

  it('uses the first occurrence of a repeated time', () => {
    expect(iso(toUtc('2027-11-07', 90, tz)!)).toBe('2027-11-07T05:30:00.000Z');
    expect(iso(toUtc('2027-11-07', 9 * 60, tz)!)).toBe('2027-11-07T14:00:00.000Z');
  });
});
