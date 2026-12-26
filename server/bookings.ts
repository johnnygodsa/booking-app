import { createHash, randomBytes } from 'node:crypto';
import type { z } from 'zod';
import type { bookingSchema, manualBookingSchema } from '../shared/schemas';
import type { BookingView, Hours, Service, Staff, Status } from '../shared/types';
import { all, transaction, type Db } from './db';
import { HttpError } from './errors';
import type { Mailer } from './mailer';
import { computeSlots, isFree, type Busy } from './slots';
import { toLocal, toUtc } from './time';

export interface Context {
  db: Db;
  tz: string;
  now: () => number;
  mailer: Mailer;
  shopName: string;
  publicUrl: string;
}

export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');

export const getServices = (db: Db): Service[] =>
  all<Omit<Service, 'active'> & { active: number }>(
    db,
    'SELECT id, name, duration_min AS durationMin, price_cents AS priceCents, active FROM services ORDER BY id',
  ).map((s) => ({ ...s, active: Boolean(s.active) }));

export const getStaff = (db: Db) => all<Staff>(db, 'SELECT id, name FROM staff ORDER BY id');

export const getHours = (db: Db) =>
  all<Hours>(db, 'SELECT weekday, open_min AS openMin, close_min AS closeMin FROM hours ORDER BY weekday');

/** Time already taken within a window, from bookings and blocked periods. */
function getBusy(db: Db, from: number, to: number, ignoreBooking = 0): Busy[] {
  return all<Busy>(
    db,
    `SELECT staff_id AS staffId, start_ms AS start, end_ms AS "end" FROM bookings
       WHERE status IN ('confirmed','completed') AND id <> ? AND start_ms < ? AND end_ms > ?
     UNION ALL
     SELECT staff_id, start_ms, end_ms FROM blocks WHERE start_ms < ? AND end_ms > ?`,
    ignoreBooking, to, from, to, from,
  );
}

export function availability(
  ctx: Context,
  query: { date: string; durationMin: number; staffId: number | null; ignoreBooking?: number },
) {
  const staffIds = getStaff(ctx.db)
    .map((s) => s.id)
    .filter((id) => query.staffId === null || id === query.staffId);
  const midnight = Date.parse(`${query.date}T00:00:00Z`);
  return computeSlots({
    date: query.date,
    tz: ctx.tz,
    now: ctx.now(),
    hours: getHours(ctx.db),
    durationMin: query.durationMin,
    staffIds,
    busy: getBusy(ctx.db, midnight - 2 * 86_400_000, midnight + 3 * 86_400_000, query.ignoreBooking),
  });
}

interface Row {
  id: number;
  serviceId: number;
  serviceName: string;
  staffId: number;
  staffName: string;
  startMs: number;
  endMs: number;
  status: Status;
  name: string;
  email: string;
  phone: string;
  notes: string;
}

function select(ctx: Context, where: string, ...params: (string | number)[]): BookingView[] {
  const rows = all<Row>(
    ctx.db,
    `SELECT b.id, b.service_id AS serviceId, s.name AS serviceName, b.staff_id AS staffId, t.name AS staffName,
            b.start_ms AS startMs, b.end_ms AS endMs, b.status, b.name, b.email, b.phone, b.notes
     FROM bookings b JOIN services s ON s.id = b.service_id JOIN staff t ON t.id = b.staff_id
     WHERE ${where} ORDER BY b.start_ms, b.staff_id`,
    ...params,
  );
  return rows.map(({ startMs, endMs, ...row }) => {
    const { date, minutes } = toLocal(startMs, ctx.tz);
    return {
      ...row,
      start: new Date(startMs).toISOString(),
      date,
      startMin: minutes,
      endMin: minutes + Math.round((endMs - startMs) / 60_000),
    };
  });
}

export const bookingsBetween = (ctx: Context, from: number, to: number) =>
  select(ctx, 'b.start_ms >= ? AND b.start_ms < ?', from, to);

export function findByToken(ctx: Context, token: string): BookingView {
  const [booking] = select(ctx, 'b.token_hash = ?', sha256(token));
  if (!booking) throw new HttpError(404, 'This booking link is not valid.');
  return booking;
}

const TAKEN = 'That time is no longer available. Please pick another one.';

function notify(ctx: Context, booking: BookingView, subject: string, token?: string) {
  const lines = [
    `Hi ${booking.name},`,
    '',
    `${booking.serviceName} with ${booking.staffName}`,
    `${booking.date} at ${String(Math.floor(booking.startMin / 60)).padStart(2, '0')}:${String(booking.startMin % 60).padStart(2, '0')} (${ctx.tz})`,
  ];
  if (token) lines.push('', 'Change or cancel your appointment:', `${ctx.publicUrl}/manage/${token}`);
  ctx.mailer.send({ to: booking.email, subject: `${ctx.shopName}: ${subject}`, body: lines.join('\n') });
}

function insert(
  db: Db,
  b: { tokenHash: string | null; serviceId: number; staffId: number; start: number; end: number; name: string; email: string; phone: string; notes: string },
) {
  const result = db
    .prepare(
      `INSERT INTO bookings (token_hash, service_id, staff_id, start_ms, end_ms, name, email, phone, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed')`,
    )
    .run(b.tokenHash, b.serviceId, b.staffId, b.start, b.end, b.name, b.email, b.phone, b.notes);
  return Number(result.lastInsertRowid);
}

function activeService(db: Db, id: number) {
  const service = getServices(db).find((s) => s.id === id && s.active);
  if (!service) throw new HttpError(400, 'Unknown service.');
  return service;
}

export function createBooking(ctx: Context, input: z.infer<typeof bookingSchema>) {
  const token = newToken();
  const start = Date.parse(input.start);
  const id = transaction(ctx.db, () => {
    const service = activeService(ctx.db, input.serviceId);
    const { date } = toLocal(start, ctx.tz);
    const slot = availability(ctx, { date, durationMin: service.durationMin, staffId: input.staffId }).find(
      (s) => s.start === start,
    );
    if (!slot) throw new HttpError(409, TAKEN);
    return insert(ctx.db, { ...input, tokenHash: sha256(token), staffId: slot.staffIds[0], start, end: slot.end });
  });
  const [booking] = select(ctx, 'b.id = ?', id);
  notify(ctx, booking, 'your appointment is confirmed', token);
  return { token, booking };
}

function changeable(ctx: Context, token: string) {
  const booking = findByToken(ctx, token);
  if (booking.status !== 'confirmed' || Date.parse(booking.start) <= ctx.now()) {
    throw new HttpError(409, 'This appointment can no longer be changed.');
  }
  return booking;
}

export function cancelBooking(ctx: Context, token: string) {
  const booking = transaction(ctx.db, () => {
    const current = changeable(ctx, token);
    ctx.db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(current.id);
    return current;
  });
  notify(ctx, booking, 'your appointment was cancelled');
  return findByToken(ctx, token);
}

export function rescheduleSlots(ctx: Context, token: string, date: string) {
  const booking = changeable(ctx, token);
  return availability(ctx, {
    date,
    durationMin: booking.endMin - booking.startMin,
    staffId: booking.staffId,
    ignoreBooking: booking.id,
  });
}

export function rescheduleBooking(ctx: Context, token: string, startIso: string) {
  const start = Date.parse(startIso);
  transaction(ctx.db, () => {
    const booking = changeable(ctx, token);
    const slot = rescheduleSlots(ctx, token, toLocal(start, ctx.tz).date).find((s) => s.start === start);
    if (!slot) throw new HttpError(409, TAKEN);
    ctx.db.prepare('UPDATE bookings SET start_ms = ?, end_ms = ? WHERE id = ?').run(start, slot.end, booking.id);
  });
  const booking = findByToken(ctx, token);
  notify(ctx, booking, 'your appointment was moved', token);
  return booking;
}

export function localToUtc(ctx: Context, date: string, minutes: number) {
  const ms = toUtc(date, minutes, ctx.tz);
  if (ms === null) throw new HttpError(400, 'That time does not exist: the clocks skip it that day.');
  return ms;
}

function assertFree(db: Db, staffId: number, start: number, end: number, ignoreBooking = 0) {
  if (!isFree(getBusy(db, start, end, ignoreBooking), staffId, start, end)) {
    throw new HttpError(409, 'That overlaps another booking or blocked time.');
  }
}

/** Walk-ins and phone bookings: opening hours and notice period do not apply, overlaps still do. */
export function createManualBooking(ctx: Context, input: z.infer<typeof manualBookingSchema>) {
  return transaction(ctx.db, () => {
    const service = activeService(ctx.db, input.serviceId);
    if (!getStaff(ctx.db).some((s) => s.id === input.staffId)) throw new HttpError(400, 'Unknown barber.');
    const start = localToUtc(ctx, input.date, input.startMin);
    const end = start + service.durationMin * 60_000;
    assertFree(ctx.db, input.staffId, start, end);
    return insert(ctx.db, { ...input, tokenHash: null, start, end, email: '', notes: '' });
  });
}

export function setStatus(ctx: Context, id: number, status: Status) {
  transaction(ctx.db, () => {
    const [booking] = select(ctx, 'b.id = ?', id);
    if (!booking) throw new HttpError(404, 'Booking not found.');
    const occupies = (s: Status) => s === 'confirmed' || s === 'completed';
    if (occupies(status) && !occupies(booking.status)) {
      const start = Date.parse(booking.start);
      assertFree(ctx.db, booking.staffId, start, start + (booking.endMin - booking.startMin) * 60_000, id);
    }
    ctx.db.prepare('UPDATE bookings SET status = ? WHERE id = ?').run(status, id);
  });
}
