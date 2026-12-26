import { useState, type FormEvent } from 'react';
import { hoursSchema, serviceSchema } from '../../shared/schemas';
import type { Hours, Service } from '../../shared/types';
import { api, ApiError, useLoad } from '../api';
import { toMinutes, toTimeInput } from './forms';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function Settings() {
  const { data, error, reload } = useLoad<{ services: Service[]; hours: Hours[] }>('/admin/settings');
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();

  async function save(path: string, method: string, parsed: ReturnType<typeof serviceSchema.safeParse> | ReturnType<typeof hoursSchema.safeParse>) {
    if (!parsed.success) return setMessage({ ok: false, text: parsed.error.issues[0].message });
    try {
      await api(path, method, parsed.data);
      setMessage({ ok: true, text: 'Saved.' });
      reload();
    } catch (e) {
      setMessage({ ok: false, text: (e as ApiError).message });
    }
  }

  if (error) return <p className="error banner" role="alert">{error.message}</p>;
  if (!data) return <p className="muted" role="status">Loading…</p>;

  const saveService = (id?: number) => (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    void save(
      id ? `/admin/services/${id}` : '/admin/services',
      id ? 'PUT' : 'POST',
      serviceSchema.safeParse({
        name: f.get('name'),
        durationMin: Number(f.get('duration')),
        priceCents: Math.round(Number(f.get('price')) * 100),
        active: f.has('active'),
      }),
    );
  };

  function saveHours(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    const hours = WEEKDAYS.flatMap((_, weekday) =>
      f.has(`open${weekday}`)
        ? [{ weekday, openMin: toMinutes(String(f.get(`from${weekday}`))), closeMin: toMinutes(String(f.get(`to${weekday}`))) }]
        : [],
    );
    void save('/admin/hours', 'PUT', hoursSchema.safeParse(hours));
  }

  return (
    <section>
      {message && <p className={message.ok ? 'notice' : 'error banner'} role="status">{message.text}</p>}
      <h1>Services</h1>
      {[...data.services, undefined].map((s) => (
        <form key={s?.id ?? `new-${data.services.length}`} className="row setting" onSubmit={saveService(s?.id)}>
          <label>{s ? 'Name' : 'New service'}<input name="name" defaultValue={s?.name} required /></label>
          <label>Minutes<input name="duration" type="number" min={5} max={480} step={5} defaultValue={s?.durationMin ?? 30} /></label>
          <label>Price ($)<input name="price" type="number" min={0} step={0.5} defaultValue={(s?.priceCents ?? 2000) / 100} /></label>
          <label className="check"><input name="active" type="checkbox" defaultChecked={s?.active ?? true} /> Bookable</label>
          <button className="button secondary">{s ? 'Save' : 'Add'}</button>
        </form>
      ))}
      <h1>Opening hours</h1>
      <form onSubmit={saveHours}>
        {WEEKDAYS.map((name, weekday) => {
          const h = data.hours.find((x) => x.weekday === weekday);
          return (
            <fieldset key={name} className="row setting">
              <legend className="sr-only">{name}</legend>
              <label className="check day-name"><input name={`open${weekday}`} type="checkbox" defaultChecked={!!h} /> {name}</label>
              <label>Opens<input name={`from${weekday}`} type="time" defaultValue={toTimeInput(h?.openMin ?? 540)} /></label>
              <label>Closes<input name={`to${weekday}`} type="time" defaultValue={toTimeInput(h?.closeMin ?? 1080)} /></label>
            </fieldset>
          );
        })}
        <button className="button">Save hours</button>
      </form>
      <p className="muted small">Changes apply to new bookings. Existing appointments are not moved.</p>
    </section>
  );
}
