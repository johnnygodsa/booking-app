import { useEffect, useRef, useState, type FormEvent } from 'react';
import { contactSchema } from '../shared/schemas';
import type { BookingView, Service, Shop, SlotView, Staff } from '../shared/types';
import { api, ApiError, formatDate, formatPrice, formatTime, useLoad } from './api';
import { SlotPicker } from './SlotPicker';

const STEPS = ['Service', 'Barber', 'Time', 'Your details'];

export function Book() {
  const { data: shop, error, reload } = useLoad<Shop>('/shop');
  const [step, setStep] = useState(0);
  const [service, setService] = useState<Service>();
  const [staff, setStaff] = useState<Staff | null>(); // null means anyone
  const [picked, setPicked] = useState<SlotView & { date: string }>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ token: string; booking: BookingView }>();
  const heading = useRef<HTMLHeadingElement>(null);

  // Move focus to the new step so keyboard and screen reader users follow along.
  useEffect(() => {
    if (step > 0 || done) heading.current?.focus();
  }, [step, done]);

  if (error) {
    return (
      <p className="error" role="alert">
        {error.message} <button className="link" onClick={reload}>Retry</button>
      </p>
    );
  }
  if (!shop) return <p className="muted" role="status">Loading…</p>;

  if (done) {
    const { booking, token } = done;
    return (
      <section className="ticket done">
        <h1 ref={heading} tabIndex={-1}>You're booked</h1>
        <p>
          <strong>{booking.serviceName}</strong> with {booking.staffName}
          <br />
          {formatDate(booking.date)} at {formatTime(booking.startMin)}
        </p>
        <p>Keep this private link to change or cancel:</p>
        <p><a href={`/manage/${token}`}>Manage my appointment</a></p>
        <p className="muted small">This demo records the confirmation email in the shop's outbox instead of sending it.</p>
        <a className="button" href="/">Book another</a>
      </section>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = contactSchema.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    setFailure('');
    setBusy(true);
    try {
      setDone(await api('/bookings', 'POST', { ...parsed.data, serviceId: service!.id, staffId: staff?.id ?? null, start: picked!.start }));
    } catch (e) {
      const problem = e as ApiError;
      setFailure(problem.message);
      if (problem.status === 409) {
        setPicked(undefined);
        setStep(2);
      }
    } finally {
      setBusy(false);
    }
  }

  const reached = [true, !!service, !!service && staff !== undefined, !!picked];
  const field = (name: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => (
    <label>
      {label}
      <input name={name} aria-invalid={!!errors[name]} aria-describedby={errors[name] ? `${name}-error` : undefined} {...props} />
      {errors[name] && <span className="error" id={`${name}-error`}>{errors[name]}</span>}
    </label>
  );

  return (
    <div className="booking">
      <div>
        <ol className="steps">
          {STEPS.map((label, i) => (
            <li key={label}>
              <button type="button" disabled={!reached[i]} aria-current={i === step ? 'step' : undefined} onClick={() => setStep(i)}>
                <b>{i + 1}</b> <span>{label}</span>
              </button>
            </li>
          ))}
        </ol>
        {failure && <p className="error banner" role="alert">{failure}</p>}

        {step === 0 && (
          <section>
            <h1 ref={heading} tabIndex={-1}>What can we do for you?</h1>
            <ul className="menu">
              {shop.services.map((s) => (
                <li key={s.id}>
                  <button type="button" aria-pressed={service?.id === s.id} onClick={() => { setService(s); setPicked(undefined); setStep(1); }}>
                    <span className="name">{s.name}</span>
                    <span className="muted">{s.durationMin} min</span>
                    <span className="price">{formatPrice(s.priceCents)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {step === 1 && (
          <section>
            <h1 ref={heading} tabIndex={-1}>Who would you like?</h1>
            <ul className="menu">
              {[null, ...shop.staff].map((s) => (
                <li key={s?.id ?? 0}>
                  <button type="button" aria-pressed={staff !== undefined && (staff?.id ?? 0) === (s?.id ?? 0)} onClick={() => { setStaff(s); setPicked(undefined); setStep(2); }}>
                    <span className="name">{s?.name ?? 'No preference'}</span>
                    <span className="muted">{s ? 'Barber' : 'Most times to choose from'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        {step === 2 && service && (
          <section>
            <h1 ref={heading} tabIndex={-1}>Pick a time</h1>
            <SlotPicker
              days={shop.days}
              timezone={shop.timezone}
              initialDate={picked?.date}
              selected={picked?.start}
              slotsPath={(date) => `/slots?serviceId=${service.id}&date=${date}${staff ? `&staffId=${staff.id}` : ''}`}
              onPick={(slot, date) => { setPicked({ ...slot, date }); setFailure(''); setStep(3); }}
            />
          </section>
        )}
        {step === 3 && picked && (
          <section>
            <h1 ref={heading} tabIndex={-1}>Your details</h1>
            <form onSubmit={submit} noValidate>
              {field('name', 'Name', { autoComplete: 'name' })}
              {field('email', 'Email', { type: 'email', autoComplete: 'email' })}
              {field('phone', 'Phone', { type: 'tel', autoComplete: 'tel' })}
              <label>
                Notes (optional)
                <textarea name="notes" rows={3} maxLength={500} />
              </label>
              <button className="button" disabled={busy}>{busy ? 'Booking…' : 'Confirm booking'}</button>
            </form>
          </section>
        )}
      </div>

      <aside className="ticket" aria-label="Your appointment">
        <h2>Your appointment</h2>
        <dl>
          <dt>Service</dt>
          <dd>{service?.name ?? '—'}</dd>
          <dt>Barber</dt>
          <dd>{staff === undefined ? '—' : (staff?.name ?? 'No preference')}</dd>
          <dt>When</dt>
          <dd>{picked ? `${formatDate(picked.date)}, ${formatTime(picked.minutes)}` : '—'}</dd>
          <dt>Price</dt>
          <dd>{service ? formatPrice(service.priceCents) : '—'}</dd>
        </dl>
        <p className="muted small">Pay at the shop. Book at least 2 hours ahead.</p>
      </aside>
    </div>
  );
}
