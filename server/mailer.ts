import type { Db } from './db';

export interface Mailer {
  send(message: { to: string; subject: string; body: string }): void;
}

/** Demo mailer: records messages in the database instead of sending them. */
export const outboxMailer = (db: Db, now: () => number): Mailer => ({
  send({ to, subject, body }) {
    db.prepare('INSERT INTO outbox (recipient, subject, body, created_ms) VALUES (?, ?, ?, ?)').run(to, subject, body, now());
  },
});
