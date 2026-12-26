import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';

export interface Credentials {
  username: string;
  salt: Buffer;
  hash: Buffer;
}

export function hashPassword(username: string, password: string): Credentials {
  const salt = randomBytes(16);
  return { username, salt, hash: scryptSync(password, salt, 64) };
}

export function verify(credentials: Credentials, username: string, password: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    scrypt(password, credentials.salt, 64, (error, hash) => {
      if (error) reject(error);
      else resolve(timingSafeEqual(hash, credentials.hash) && username === credentials.username);
    });
  });
}

/** Fixed-window limiter. Attempts are counted before the password check so parallel guesses count too. */
export function loginLimiter(now: () => number, max = 5, windowMs = 15 * 60_000) {
  const attempts = new Map<string, { count: number; resetAt: number }>();
  return {
    take(key: string) {
      let entry = attempts.get(key);
      if (!entry || entry.resetAt <= now()) {
        entry = { count: 0, resetAt: now() + windowMs };
        attempts.set(key, entry);
      }
      return ++entry.count <= max;
    },
    reset: (key: string) => attempts.delete(key),
  };
}
