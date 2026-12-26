import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../server/app';
import { openDb, type Db } from '../server/db';
import { seed } from '../server/seed';

const tz = 'America/New_York';
// Monday 2027-01-11, 07:00 in New York. The shop is open Tuesday to Saturday.
const NOW = Date.parse('2027-01-11T12:00:00Z');
const contact = { name: 'Test Customer', email: 'test@example.com', phone: '555-0199' };
const nine = '2027-01-26T14:00:00.000Z'; // beyond the seeded two weeks

let db: Db;
let now: number;
let app: ReturnType<typeof buildApp>;

beforeEach(async () => {
  now = NOW;
  db = openDb(':memory:');
  seed(db, tz, NOW);
  app = buildApp({ db, tz, now: () => now, adminUser: 'owner', adminPassword: 'correct-password' });
  await app.ready();
});
afterEach(() => app.close());

const book = (body: object = {}) =>
  app.inject({ method: 'POST', url: '/api/bookings', payload: { ...contact, serviceId: 1, staffId: 1, start: nine, ...body } });

async function signIn() {
  const response = await app.inject({ method: 'POST', url: '/api/admin/login', payload: { username: 'owner', password: 'correct-password' } });
  const cookie = response.cookies[0];
  return { response, cookies: { session: cookie.value }, headers: { 'x-csrf-token': response.json().csrf as string } };
}

describe('booking', () => {
  it('lets only one of many concurrent requests take a slot', async () => {
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const statuses = await Promise.all(
      Array.from({ length: 12 }, () =>
        fetch(`${address}/api/bookings`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ ...contact, serviceId: 1, staffId: 1, start: nine }),
        }).then((r) => r.status),
      ),
    );
    expect(statuses.sort()).toEqual([201, ...Array(11).fill(409)]);
  });

  it('assigns another barber for "no preference" until everyone is busy', async () => {
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await book({ staffId: null }));
    expect(results.map((r) => r.statusCode)).toEqual([201, 201, 201, 409]);
    expect(new Set(results.slice(0, 3).map((r) => r.json().booking.staffId)).size).toBe(3);
  });

  it('validates input and refuses times that were never offered', async () => {
    expect((await book({ email: 'nope' })).json()).toEqual({ error: 'Enter a valid email address' });
    expect((await book({ phone: 'abc' })).statusCode).toBe(400);
    expect((await book({ serviceId: 99 })).statusCode).toBe(400);
    expect((await book({ start: '2027-01-26T14:07:00.000Z' })).statusCode).toBe(409);
    expect((await book({ start: '2027-01-25T14:00:00.000Z' })).statusCode).toBe(409); // Monday
    expect((await app.inject('/api/slots?serviceId=1&date=2027-02-30')).statusCode).toBe(400);
  });
});

describe('manage link', () => {
  it('reschedules and cancels, freeing the old time', async () => {
    const { token } = (await book()).json();
    const moved = await app.inject({ method: 'POST', url: `/api/manage/${token}/reschedule`, payload: { start: '2027-01-26T14:15:00.000Z' } });
    expect(moved.json()).toMatchObject({ startMin: 555, status: 'confirmed' });

    const cancelled = await app.inject({ method: 'POST', url: `/api/manage/${token}/cancel` });
    expect(cancelled.json().status).toBe('cancelled');
    expect((await app.inject({ method: 'POST', url: `/api/manage/${token}/cancel` })).statusCode).toBe(409);
    expect((await book()).statusCode).toBe(201);
  });

  it('rejects unknown tokens and past appointments, and stores only a hash', async () => {
    const { token } = (await book()).json();
    expect((await app.inject('/api/manage/not-a-real-token')).statusCode).toBe(404);
    expect(db.prepare('SELECT 1 AS hit FROM bookings WHERE token_hash = ?').get(token)).toBeUndefined();
    now = Date.parse(nine) + 1;
    expect((await app.inject({ method: 'POST', url: `/api/manage/${token}/cancel` })).statusCode).toBe(409);
  });
});

describe('admin access', () => {
  it('requires a session, and a CSRF token for changes', async () => {
    expect((await app.inject('/api/admin/outbox')).statusCode).toBe(401);
    const { response, cookies, headers } = await signIn();
    expect(response.cookies[0]).toMatchObject({ httpOnly: true, sameSite: 'Strict' });
    expect((await app.inject({ url: '/api/admin/outbox', cookies })).statusCode).toBe(200);

    const block = { staffId: null, date: '2027-01-26', startMin: 540, endMin: 600 };
    expect((await app.inject({ method: 'POST', url: '/api/admin/blocks', cookies, payload: block })).statusCode).toBe(403);
    expect((await app.inject({ method: 'POST', url: '/api/admin/blocks', cookies, headers, payload: block })).statusCode).toBe(201);
    expect((await book()).statusCode).toBe(409);

    await app.inject({ method: 'POST', url: '/api/admin/logout', cookies, headers });
    expect((await app.inject({ url: '/api/admin/outbox', cookies })).statusCode).toBe(401);
  });

  it('expires sessions', async () => {
    const { cookies } = await signIn();
    now += 9 * 3_600_000;
    expect((await app.inject({ url: '/api/admin/me', cookies })).statusCode).toBe(401);
  });

  it('limits repeated sign-in attempts', async () => {
    const attempt = (password: string) => app.inject({ method: 'POST', url: '/api/admin/login', payload: { username: 'owner', password } });
    const codes = await Promise.all(Array.from({ length: 6 }, () => attempt('wrong')));
    expect(codes.map((r) => r.statusCode).sort()).toEqual([401, 401, 401, 401, 401, 429]);
    expect((await attempt('correct-password')).statusCode).toBe(429);
    now += 16 * 60_000;
    expect((await attempt('correct-password')).statusCode).toBe(200);
  });

  it('will not revive a cancelled booking over a newer one', async () => {
    const first = (await book()).json();
    await app.inject({ method: 'POST', url: `/api/manage/${first.token}/cancel` });
    await book();
    const { cookies, headers } = await signIn();
    const revive = await app.inject({ method: 'PATCH', url: `/api/admin/bookings/${first.booking.id}`, cookies, headers, payload: { status: 'confirmed' } });
    expect(revive.statusCode).toBe(409);
  });

  it('records confirmation mail with the manage link', async () => {
    const { token } = (await book()).json();
    const { cookies } = await signIn();
    const [mail] = (await app.inject({ url: '/api/admin/outbox', cookies })).json();
    expect(mail.to).toBe(contact.email);
    expect(mail.body).toContain(`/manage/${token}`);
  });
});
