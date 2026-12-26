import { z } from 'zod';

z.config({ jitless: true }); // the CSP forbids eval, which zod would otherwise probe for

const id = z.number().int().positive();
const minuteOfDay = z.number().int().min(0).max(1439);

export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
  }, 'Not a real date');

export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name').max(80),
  email: z.string().trim().max(120).pipe(z.email('Enter a valid email address')),
  phone: z.string().trim().regex(/^[0-9+()\-. ]{7,20}$/, 'Enter a phone number (7-20 digits)'),
  notes: z.string().trim().max(500).default(''),
});

export const bookingSchema = contactSchema.extend({
  serviceId: id,
  staffId: id.nullable(),
  start: z.iso.datetime(),
});

export const rescheduleSchema = z.object({ start: z.iso.datetime() });

export const loginSchema = z.object({
  username: z.string().min(1).max(60),
  password: z.string().min(1).max(200),
});

export const manualBookingSchema = z.object({
  serviceId: id,
  staffId: id,
  date: dateSchema,
  startMin: minuteOfDay,
  name: z.string().trim().min(2, 'Enter a name').max(80),
  phone: z.string().trim().max(20).default(''),
});

export const statusSchema = z.object({
  status: z.enum(['confirmed', 'completed', 'cancelled', 'no_show']),
});

export const blockSchema = z
  .object({
    staffId: id.nullable(),
    date: dateSchema,
    startMin: minuteOfDay,
    endMin: minuteOfDay,
    reason: z.string().trim().max(100).default(''),
  })
  .refine((b) => b.endMin > b.startMin, { message: 'End must be after start', path: ['endMin'] });

export const serviceSchema = z.object({
  name: z.string().trim().min(2).max(60),
  durationMin: z.number().int().min(5).max(480).multipleOf(5),
  priceCents: z.number().int().min(0).max(1_000_000),
  active: z.boolean(),
});

export const hoursSchema = z
  .array(
    z
      .object({ weekday: z.number().int().min(0).max(6), openMin: minuteOfDay, closeMin: minuteOfDay })
      .refine((h) => h.closeMin > h.openMin, 'Closing time must be after opening time'),
  )
  .max(7)
  .refine((list) => new Set(list.map((h) => h.weekday)).size === list.length, 'Duplicate weekday');
