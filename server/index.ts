import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app';
import { openDb } from './db';
import { seed } from './seed';

const env = process.env;
const port = Number(env.PORT ?? 3001);
const tz = env.SHOP_TZ ?? 'America/New_York';
const dbPath = env.DB_PATH ?? 'data/booking.db';
if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });

const db = openDb(dbPath);
seed(db, tz);

const adminUser = env.ADMIN_USER ?? 'owner';
const adminPassword = env.ADMIN_PASSWORD ?? randomBytes(9).toString('base64url');

const app = buildApp({
  db,
  tz,
  adminUser,
  adminPassword,
  publicUrl: env.PUBLIC_URL,
  secureCookie: env.COOKIE_SECURE === '1',
  webRoot: join(dirname(fileURLToPath(import.meta.url)), 'web'),
});

await app.listen({ port, host: '127.0.0.1' });
console.log(`Listening on http://127.0.0.1:${port}`);
if (!env.ADMIN_PASSWORD) console.log(`Admin sign-in: ${adminUser} / ${adminPassword} (new on every start)`);
