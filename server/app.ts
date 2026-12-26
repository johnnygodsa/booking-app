import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyRequest } from 'fastify';
import { existsSync } from 'node:fs';
import { z, ZodError } from 'zod';
import {
  blockSchema, bookingSchema, dateSchema, hoursSchema, loginSchema, manualBookingSchema,
  rescheduleSchema, serviceSchema, statusSchema,
} from '../shared/schemas';
import type { BlockView, CalendarData, Mail, Shop, SlotView } from '../shared/types';
import { hashPassword, loginLimiter, verify } from './auth';
import * as bookings from './bookings';
import { all, transaction, type Db } from './db';
import { HttpError } from './errors';
import { outboxMailer, type Mailer } from './mailer';
import { RULES, type Slot } from './slots';
import { addDays, toLocal, toUtc, weekday } from './time';

export interface AppOptions {
  db: Db;
  adminUser: string;
  adminPassword: string;
  tz?: string;
  now?: () => number;
  mailer?: Mailer;
  publicUrl?: string;
  secureCookie?: boolean;
  webRoot?: string;
}

const COOKIE = 'session';
const SESSION_MS = 8 * 3_600_000;
const idParam = z.object({ id: z.coerce.number().int().positive() });
const tokenParam = z.object({ token: z.string().min(1).max(100) });
const slotView = (s: Slot): SlotView => ({ start: new Date(s.start).toISOString(), minutes: s.minutes });

export function buildApp(options: AppOptions) {
  const { db, now = Date.now } = options;
  const ctx: bookings.Context = {
    db,
    now,
    tz: options.tz ?? 'America/New_York',
    mailer: options.mailer ?? outboxMailer(db, now),
    shopName: 'Alder & Comb Barbershop',
    publicUrl: options.publicUrl ?? '',
  };
  const credentials = hashPassword(options.adminUser, options.adminPassword);
  const limiter = loginLimiter(now);
  const app = Fastify({ bodyLimit: 16_384 });
  app.register(cookie);

  app.addHook('onSend', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer'); // manage links carry a secret in the URL
    reply.header('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  });

  app.setErrorHandler((error: Error & { statusCode?: number }, _request, reply) => {
    if (error instanceof ZodError) return reply.code(400).send({ error: error.issues[0].message });
    const status = error.statusCode ?? 500;
    if (status >= 500) console.error(error);
    return reply.code(status).send({ error: status >= 500 ? 'Something went wrong.' : error.message });
  });

  app.get('/api/shop', async (): Promise<Shop> => {
    const today = toLocal(now(), ctx.tz).date;
    const open = new Set(bookings.getHours(db).map((h) => h.weekday));
    return {
      name: ctx.shopName,
      timezone: ctx.tz,
      today,
      services: bookings.getServices(db).filter((s) => s.active),
      staff: bookings.getStaff(db),
      days: Array.from({ length: RULES.maxDaysAhead + 1 }, (_, i) => {
        const date = addDays(today, i);
        return { date, open: open.has(weekday(date)) };
      }),
    };
  });

  app.get('/api/slots', async (request) => {
    const query = z
      .object({
        serviceId: z.coerce.number().int().positive(),
        staffId: z.coerce.number().int().positive().optional(),
        date: dateSchema,
      })
      .parse(request.query);
    const service = bookings.getServices(db).find((s) => s.id === query.serviceId && s.active);
    if (!service) throw new HttpError(400, 'Unknown service.');
    const slots = bookings.availability(ctx, {
      date: query.date,
      durationMin: service.durationMin,
      staffId: query.staffId ?? null,
    });
    return slots.map(slotView);
  });

  app.post('/api/bookings', async (request, reply) => {
    const result = bookings.createBooking(ctx, bookingSchema.parse(request.body));
    return reply.code(201).send(result);
  });

  app.get('/api/manage/:token', async (request) => bookings.findByToken(ctx, tokenParam.parse(request.params).token));

  app.get('/api/manage/:token/slots', async (request) => {
    const { token } = tokenParam.parse(request.params);
    const { date } = z.object({ date: dateSchema }).parse(request.query);
    return bookings.rescheduleSlots(ctx, token, date).map(slotView);
  });

  app.post('/api/manage/:token/cancel', async (request) =>
    bookings.cancelBooking(ctx, tokenParam.parse(request.params).token),
  );

  app.post('/api/manage/:token/reschedule', async (request) => {
    const { token } = tokenParam.parse(request.params);
    return bookings.rescheduleBooking(ctx, token, rescheduleSchema.parse(request.body).start);
  });

  app.post('/api/admin/login', async (request, reply) => {
    if (!limiter.take(request.ip)) throw new HttpError(429, 'Too many attempts. Try again in 15 minutes.');
    const { username, password } = loginSchema.parse(request.body);
    if (!(await verify(credentials, username, password))) throw new HttpError(401, 'Wrong username or password.');
    limiter.reset(request.ip);

    const id = bookings.newToken();
    const csrf = bookings.newToken();
    db.prepare('DELETE FROM sessions WHERE expires_ms <= ?').run(now());
    db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(bookings.sha256(id), csrf, now() + SESSION_MS);
    reply.setCookie(COOKIE, id, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: options.secureCookie ?? false,
      maxAge: SESSION_MS / 1000,
    });
    return { csrf };
  });

  function session(request: FastifyRequest) {
    const id = request.cookies[COOKIE];
    const [row] = id
      ? all<{ idHash: string; csrf: string }>(
          db,
          'SELECT id_hash AS idHash, csrf FROM sessions WHERE id_hash = ? AND expires_ms > ?',
          bookings.sha256(id),
          now(),
        )
      : [];
    if (!row) throw new HttpError(401, 'Please sign in.');
    return row;
  }

  app.register(
    async (admin) => {
      admin.addHook('preHandler', async (request) => {
        const { csrf } = session(request);
        if (request.method !== 'GET' && request.headers['x-csrf-token'] !== csrf) {
          throw new HttpError(403, 'Invalid CSRF token.');
        }
      });

      admin.get('/me', async (request) => ({ csrf: session(request).csrf }));

      admin.post('/logout', async (request, reply) => {
        db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(session(request).idHash);
        reply.clearCookie(COOKIE, { path: '/' });
        return { ok: true };
      });

      admin.get('/calendar', async (request): Promise<CalendarData> => {
        const query = z.object({ from: dateSchema, days: z.enum(['1', '7']) }).parse(request.query);
        const dates = Array.from({ length: Number(query.days) }, (_, i) => addDays(query.from, i));
        const dayStart = (date: string) => toUtc(date, 0, ctx.tz) ?? toUtc(date, 60, ctx.tz)!;
        const from = dayStart(dates[0]);
        const to = dayStart(addDays(query.from, dates.length));
        const blocks = all<{ id: number; staffId: number | null; start: number; end: number; reason: string }>(
          db,
          'SELECT id, staff_id AS staffId, start_ms AS start, end_ms AS "end", reason FROM blocks WHERE start_ms >= ? AND start_ms < ?',
          from,
          to,
        ).map(({ start, end, ...block }): BlockView => {
          const { date, minutes } = toLocal(start, ctx.tz);
          return { ...block, date, startMin: minutes, endMin: minutes + Math.round((end - start) / 60_000) };
        });
        return {
          dates,
          hours: bookings.getHours(db),
          staff: bookings.getStaff(db),
          bookings: bookings.bookingsBetween(ctx, from, to),
          blocks,
        };
      });

      admin.post('/bookings', async (request, reply) => {
        const id = bookings.createManualBooking(ctx, manualBookingSchema.parse(request.body));
        return reply.code(201).send({ id });
      });

      admin.patch('/bookings/:id', async (request) => {
        const { id } = idParam.parse(request.params);
        bookings.setStatus(ctx, id, statusSchema.parse(request.body).status);
        return { ok: true };
      });

      admin.post('/blocks', async (request, reply) => {
        const block = blockSchema.parse(request.body);
        transaction(db, () => {
          const start = bookings.localToUtc(ctx, block.date, block.startMin);
          const end = bookings.localToUtc(ctx, block.date, block.endMin);
          const clash = all(
            db,
            `SELECT 1 FROM bookings WHERE status = 'confirmed' AND start_ms < ? AND end_ms > ?
               AND (? IS NULL OR staff_id = ?)`,
            end, start, block.staffId, block.staffId,
          );
          if (clash.length) throw new HttpError(409, 'There are confirmed bookings in that period.');
          db.prepare('INSERT INTO blocks (staff_id, start_ms, end_ms, reason) VALUES (?, ?, ?, ?)').run(
            block.staffId, start, end, block.reason,
          );
        });
        return reply.code(201).send({ ok: true });
      });

      admin.delete('/blocks/:id', async (request) => {
        db.prepare('DELETE FROM blocks WHERE id = ?').run(idParam.parse(request.params).id);
        return { ok: true };
      });

      admin.get('/settings', async () => ({ services: bookings.getServices(db), hours: bookings.getHours(db) }));

      admin.post('/services', async (request, reply) => {
        const s = serviceSchema.parse(request.body);
        db.prepare('INSERT INTO services (name, duration_min, price_cents, active) VALUES (?, ?, ?, ?)').run(
          s.name, s.durationMin, s.priceCents, Number(s.active),
        );
        return reply.code(201).send({ ok: true });
      });

      admin.put('/services/:id', async (request) => {
        const s = serviceSchema.parse(request.body);
        const result = db
          .prepare('UPDATE services SET name = ?, duration_min = ?, price_cents = ?, active = ? WHERE id = ?')
          .run(s.name, s.durationMin, s.priceCents, Number(s.active), idParam.parse(request.params).id);
        if (!result.changes) throw new HttpError(404, 'Service not found.');
        return { ok: true };
      });

      admin.put('/hours', async (request) => {
        const hours = hoursSchema.parse(request.body);
        transaction(db, () => {
          db.exec('DELETE FROM hours');
          const insert = db.prepare('INSERT INTO hours VALUES (?, ?, ?)');
          for (const h of hours) insert.run(h.weekday, h.openMin, h.closeMin);
        });
        return { ok: true };
      });

      admin.get('/outbox', async () =>
        all<Omit<Mail, 'createdAt'> & { createdMs: number }>(
          db,
          'SELECT id, recipient AS "to", subject, body, created_ms AS createdMs FROM outbox ORDER BY id DESC LIMIT 50',
        ).map(({ createdMs, ...mail }): Mail => ({ ...mail, createdAt: new Date(createdMs).toISOString() })),
      );
    },
    { prefix: '/api/admin' },
  );

  const { webRoot } = options;
  if (webRoot && existsSync(webRoot)) {
    app.register(fastifyStatic, { root: webRoot });
    app.setNotFoundHandler((request, reply) =>
      request.method === 'GET' && !request.url.startsWith('/api/')
        ? reply.sendFile('index.html')
        : reply.code(404).send({ error: 'Not found.' }),
    );
  }

  return app;
}
