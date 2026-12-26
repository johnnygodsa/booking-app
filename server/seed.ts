import { all, transaction, type Db } from './db';
import { addDays, toLocal, toUtc, weekday } from './time';

// Everything here is fictional sample data.
const SERVICES: [string, number, number][] = [
  ['Haircut', 45, 3200],
  ['Haircut and beard', 60, 4600],
  ['Beard trim', 30, 1800],
  ['Hot towel shave', 45, 3000],
];
const STAFF = ['Marco', 'June', 'Theo'];
const NAMES = [
  'Sam Porter', 'Alex Rivera', 'Priya Nair', 'Jonah Weiss', 'Dana Okafor', 'Chris Lund',
  'Mateo Silva', 'Robin Hale', 'Lee Tran', 'Noor Haddad', 'Eli Brooks', 'Kit Moreau',
];
const OPEN_DAYS = [2, 3, 4, 5, 6]; // Tuesday to Saturday

export function seed(db: Db, tz: string, now = Date.now()) {
  if (all(db, 'SELECT 1 FROM services LIMIT 1').length) return;
  transaction(db, () => {
    const service = db.prepare('INSERT INTO services (name, duration_min, price_cents) VALUES (?, ?, ?)');
    for (const s of SERVICES) service.run(...s);
    for (const name of STAFF) db.prepare('INSERT INTO staff (name) VALUES (?)').run(name);
    for (const d of OPEN_DAYS) db.prepare('INSERT INTO hours VALUES (?, ?, ?)').run(d, 9 * 60, 18 * 60);

    const booking = db.prepare(
      `INSERT INTO bookings (service_id, staff_id, start_ms, end_ms, name, email, phone, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, '', ?)`,
    );
    let n = 0;
    const today = toLocal(now, tz).date;
    for (let offset = -7; offset <= 14; offset++) {
      const date = addDays(today, offset);
      if (!OPEN_DAYS.includes(weekday(date))) continue;
      STAFF.forEach((_, staff) => {
        let minutes = 9 * 60 + ((staff + offset + 14) % 3) * 30;
        while (minutes < 17 * 60) {
          n++;
          const s = (n * 7 + staff) % SERVICES.length;
          const start = toUtc(date, minutes, tz)!;
          const name = NAMES[(n * 5) % NAMES.length];
          booking.run(
            s + 1, staff + 1, start, start + SERVICES[s][1] * 60_000,
            name, `${name.split(' ')[0].toLowerCase()}@example.com`, '555-0100',
            start < now ? 'completed' : 'confirmed',
          );
          minutes += SERVICES[s][1] + 30 * (1 + ((n * 3) % 4));
        }
      });
    }
  });
}
