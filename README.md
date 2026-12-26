# Booking app

Online appointment booking for a small service business, shown as a fictional barbershop: customers book, move and cancel on their phone; staff run the day from a calendar.

This is a demo project, not client work. The shop, barbers, customers and prices are made up.

![Cover: staff week calendar and the booking page on a phone](docs/cover.png)

| Staff week view | Booking on a phone |
| --- | --- |
| ![Staff week calendar](docs/admin-week.png) | <img src="docs/booking-mobile.png" alt="Time selection on a phone" width="260"> |

## Features

**Customers**
- Service, barber (or no preference), date and time, contact details, confirm
- Private link to change or cancel the appointment

**Staff**
- Day and week calendar with one lane per barber
- Add walk-in or phone bookings, block time, mark completed, no-show or cancelled
- Edit services and opening hours
- Outbox showing every message the app would have emailed

## Quick start

Requires Node 22.13 or newer.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173. Staff pages are at `/admin`; the username is `owner` and the password is printed in the terminal on start.

Production build, with the server also serving the frontend on http://127.0.0.1:3001:

```bash
npm run build
npm start
```

Settings are environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `ADMIN_USER` | `owner` | Staff username |
| `ADMIN_PASSWORD` | random on each start | Staff password |
| `SHOP_TZ` | `America/New_York` | Shop time zone (IANA name) |
| `PORT` | `3001` | Server port (`npm run dev` expects 3001) |
| `DB_PATH` | `data/booking.db` | SQLite file, seeded with sample data when empty |
| `PUBLIC_URL` | empty | Prefix for links in messages |
| `COOKIE_SECURE` | off | Set to `1` behind HTTPS |

## How it works

- **Stack:** React and Vite in `web/`, Fastify in `server/`, SQLite through Node's built-in `node:sqlite` (no native build step), zod schemas in `shared/` used by both sides.
- **Time zones:** instants are stored in UTC. Opening hours are wall-clock times in the shop's zone, converted per date, so 9:00 stays 9:00 across daylight saving changes. Skipped times are never offered; a repeated time resolves to its first occurrence.
- **Availability:** 15-minute grid, the whole service must fit before closing, at least 2 hours' notice, up to 30 days ahead.
- **No double booking:** availability is rechecked and the row inserted inside one `BEGIN IMMEDIATE` transaction.
- **Security:** scrypt password hash, HttpOnly SameSite=Strict session cookie, CSRF token on every staff change, sign-in rate limit, parameterised SQL, random manage-link tokens stored only as SHA-256 hashes, CSP and no-referrer headers. The server listens on 127.0.0.1 only.
- **Mail:** sending goes through a small `Mailer` interface (`server/mailer.ts`). The demo implementation writes to an outbox table.

## Limitations

- No real email or SMS provider is connected. The outbox keeps message text, including manage links, in the database.
- No payments.
- One staff account; no roles or password reset.
- Opening hours are shop-wide: no per-barber shifts or holiday calendar (use Block time).
- Changing a booking's status from the staff side sends no message.
- The public booking endpoint has no rate limit or bot protection, and the sign-in limit is kept in memory per IP. Add both at a reverse proxy before exposing it.
- Built for one server process on one SQLite file. No schema migrations.

## Tests

```bash
npm run typecheck
npm run lint
npm test          # slot calculation incl. DST, concurrent booking, auth, manage links, validation

npx playwright install chromium
npm run build
npm run e2e       # customer books, staff sees it, customer cancels
```

CI runs all of the above on Node 22.

## License

MIT, johnnygodsa.

Built with AI coding tools (Claude Code), reviewed and tested before release.
