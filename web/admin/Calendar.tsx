import { useState, type FormEvent } from 'react';
import { blockSchema, manualBookingSchema } from '../../shared/schemas';
import type { BlockView, BookingView, CalendarData, Shop, Status } from '../../shared/types';
import { api, ApiError, formatDate, formatTime, useLoad } from '../api';
import { toMinutes } from './forms';

const PX_PER_MIN = 1.1;
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const mondayOf = (date: string) => shift(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7));

export function Calendar() {
  const shop = useLoad<Shop>('/shop');
  if (shop.error) return <p className="error banner" role="alert">{shop.error.message}</p>;
  if (!shop.data) return <p className="muted" role="status">Loading…</p>;
  return <Week shop={shop.data} />;
}

function Week({ shop }: { shop: Shop }) {
  const [view, setView] = useState<'day' | 'week'>(() => (window.innerWidth < 700 ? 'day' : 'week'));
  const [date, setDate] = useState(shop.today);
  const [selected, setSelected] = useState<{ booking?: BookingView; block?: BlockView }>({});
  const [form, setForm] = useState<'booking' | 'block'>();
  const [failure, setFailure] = useState('');
  const from = view === 'week' ? mondayOf(date) : date;
  const { data, error, reload } = useLoad<CalendarData>(`/admin/calendar?from=${from}&days=${view === 'week' ? 7 : 1}`);
  const step = view === 'week' ? 7 : 1;

  async function change(path: string, method: string, body?: unknown) {
    setFailure('');
    try {
      await api(path, method, body);
      setSelected({});
      setForm(undefined);
      reload();
    } catch (e) {
      setFailure((e as ApiError).message);
    }
  }

  return (
    <section>
      <div className="toolbar">
        <h1>{view === 'week' ? `Week of ${formatDate(from, { month: 'short', day: 'numeric' })}` : formatDate(date)}</h1>
        <div>
          <button aria-label="Previous" onClick={() => setDate(shift(date, -step))}>←</button>
          <button onClick={() => setDate(shop.today)}>Today</button>
          <button aria-label="Next" onClick={() => setDate(shift(date, step))}>→</button>
        </div>
        <div role="group" aria-label="View">
          <button aria-pressed={view === 'day'} onClick={() => setView('day')}>Day</button>
          <button aria-pressed={view === 'week'} onClick={() => setView('week')}>Week</button>
        </div>
        <div>
          <button onClick={() => setForm('booking')}>+ Booking</button>
          <button onClick={() => setForm('block')}>Block time</button>
        </div>
      </div>

      {failure && <p className="error banner" role="alert">{failure}</p>}
      {form && <EntryForm kind={form} shop={shop} date={date} submit={change} close={() => setForm(undefined)} />}

      {selected.booking && (
        <div className="ticket detail" role="region" aria-label="Booking details">
          <p>
            <strong>{selected.booking.name}</strong> · {selected.booking.serviceName} with {selected.booking.staffName}
            <br />
            {formatDate(selected.booking.date)}, {formatTime(selected.booking.startMin)} – {formatTime(selected.booking.endMin)} · {selected.booking.status.replace('_', '-')}
            <br />
            <span className="muted">{[selected.booking.phone, selected.booking.email, selected.booking.notes].filter(Boolean).join(' · ')}</span>
          </p>
          {(['confirmed', 'completed', 'no_show', 'cancelled'] as Status[])
            .filter((s) => s !== selected.booking!.status)
            .map((status) => (
              <button key={status} onClick={() => change(`/admin/bookings/${selected.booking!.id}`, 'PATCH', { status })}>
                Mark {status.replace('_', '-')}
              </button>
            ))}
          <button className="link" onClick={() => setSelected({})}>Close</button>
        </div>
      )}
      {selected.block && (
        <div className="ticket detail" role="region" aria-label="Blocked time">
          <p>Blocked: {selected.block.reason || 'no reason given'}</p>
          <button onClick={() => change(`/admin/blocks/${selected.block!.id}`, 'DELETE')}>Remove block</button>
          <button className="link" onClick={() => setSelected({})}>Close</button>
        </div>
      )}

      {error ? (
        <p className="error banner" role="alert">{error.message} <button className="link" onClick={reload}>Retry</button></p>
      ) : !data ? (
        <p className="muted" role="status">Loading calendar…</p>
      ) : (
        <Grid data={data} view={view} onSelect={setSelected} />
      )}
    </section>
  );
}

function Grid({ data, view, onSelect }: {
  data: CalendarData;
  view: 'day' | 'week';
  onSelect: (s: { booking?: BookingView; block?: BlockView }) => void;
}) {
  const visible = data.bookings.filter((b) => b.status !== 'cancelled');
  const items = [...visible, ...data.blocks];
  const start = Math.floor(Math.min(9 * 60, ...data.hours.map((h) => h.openMin), ...items.map((i) => i.startMin)) / 60) * 60;
  const end = Math.ceil(Math.max(18 * 60, ...data.hours.map((h) => h.closeMin), ...items.map((i) => i.endMin)) / 60) * 60;
  const hours = Array.from({ length: (end - start) / 60 }, (_, i) => start + i * 60);
  // A day view has one column per barber; a week view splits each day into one lane per barber.
  const columns =
    view === 'day'
      ? data.staff.map((s) => ({ key: String(s.id), title: s.name, date: data.dates[0], lanes: [s] }))
      : data.dates.map((d) => ({ key: d, title: formatDate(d), date: d, lanes: data.staff }));
  const place = (item: { startMin: number; endMin: number }, lane: number, lanes: number) => ({
    top: (item.startMin - start) * PX_PER_MIN,
    height: (item.endMin - item.startMin) * PX_PER_MIN - 2,
    left: `${(lane / lanes) * 100}%`,
    width: `${100 / lanes}%`,
  });

  return (
    <>
      <p className="legend">
        {data.staff.map((s, i) => <span key={s.id} className={`staff${i % 4}`}>{s.name}</span>)}
        <span className="muted">{visible.length === 0 ? 'No bookings in this period.' : `${visible.length} bookings`}</span>
      </p>
      <div className="calendar-scroll">
        <div className={`calendar view-${view}`} style={{ gridTemplateColumns: `4rem repeat(${columns.length}, minmax(0, 1fr))` }}>
          <div />
          {columns.map((c) => <div key={c.key} className="column-title">{c.title}</div>)}
          <div className="hours">
            {hours.map((h) => <div key={h} style={{ height: 60 * PX_PER_MIN }}>{formatTime(h).replace(':00', '')}</div>)}
          </div>
          {columns.map((column) => (
            <div key={column.key} className="column" style={{ height: (end - start) * PX_PER_MIN }}>
              {column.lanes.map((s, lane) => (
                <div key={s.id}>
                  {data.blocks
                    .filter((b) => b.date === column.date && (b.staffId === null || b.staffId === s.id))
                    .map((b) => (
                      <button key={b.id} className="event blocked" style={place(b, lane, column.lanes.length)} onClick={() => onSelect({ block: b })} aria-label={`Blocked, ${s.name}, ${formatDate(b.date)} ${formatTime(b.startMin)}`}>
                        {view === 'day' ? b.reason || 'Blocked' : ''}
                      </button>
                    ))}
                  {visible
                    .filter((b) => b.date === column.date && b.staffId === s.id)
                    .map((b) => (
                      <button
                        key={b.id}
                        className={`event staff${data.staff.indexOf(s) % 4} ${b.status}`}
                        style={place(b, lane, column.lanes.length)}
                        onClick={() => onSelect({ booking: b })}
                        aria-label={`${b.name}, ${b.serviceName} with ${b.staffName}, ${formatDate(b.date)} ${formatTime(b.startMin)}`}
                        title={`${formatTime(b.startMin)} ${b.name} (${b.serviceName})`}
                      >
                        <strong>{view === 'day' ? b.name : b.name.split(' ')[0]}</strong>
                        {view === 'day' && <span>{formatTime(b.startMin)} · {b.serviceName}</span>}
                      </button>
                    ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function EntryForm({ kind, shop, date, submit, close }: {
  kind: 'booking' | 'block';
  shop: Shop;
  date: string;
  submit: (path: string, method: string, body: unknown) => void;
  close: () => void;
}) {
  const [failure, setFailure] = useState('');

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    const common = { date: f.date, startMin: toMinutes(f.start), staffId: Number(f.staffId) || null };
    const parsed =
      kind === 'booking'
        ? manualBookingSchema.safeParse({ ...common, serviceId: Number(f.serviceId), name: f.name, phone: f.phone })
        : blockSchema.safeParse({ ...common, endMin: toMinutes(f.end), reason: f.reason });
    if (!parsed.success) setFailure(parsed.error.issues[0].message);
    else submit(kind === 'booking' ? '/admin/bookings' : '/admin/blocks', 'POST', parsed.data);
  }

  return (
    <form className="ticket entry" onSubmit={onSubmit}>
      <h2>{kind === 'booking' ? 'New booking' : 'Block time'}</h2>
      {failure && <p className="error" role="alert">{failure}</p>}
      <div className="row">
        {kind === 'booking' && (
          <>
            <label>Name<input name="name" required /></label>
            <label>Phone<input name="phone" type="tel" /></label>
            <label>Service<select name="serviceId">{shop.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          </>
        )}
        <label>
          Barber
          <select name="staffId">
            {kind === 'block' && <option value="">Everyone</option>}
            {shop.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Date<input name="date" type="date" defaultValue={date} required /></label>
        <label>Start<input name="start" type="time" defaultValue="12:00" required /></label>
        {kind === 'block' && (
          <>
            <label>End<input name="end" type="time" defaultValue="13:00" required /></label>
            <label>Reason<input name="reason" /></label>
          </>
        )}
      </div>
      <button className="button">Save</button>
      <button type="button" className="button secondary" onClick={close}>Cancel</button>
    </form>
  );
}
