import { useState } from 'react';
import type { Shop, SlotView } from '../shared/types';
import { formatDate, formatTime, useLoad } from './api';

export function SlotPicker(props: {
  days: Shop['days'];
  slotsPath: (date: string) => string;
  timezone: string;
  initialDate?: string;
  selected?: string;
  onPick: (slot: SlotView, date: string) => void;
}) {
  const [date, setDate] = useState(props.initialDate ?? props.days.find((d) => d.open)?.date ?? props.days[0].date);
  const { data, error, reload } = useLoad<SlotView[]>(props.slotsPath(date));

  return (
    <div>
      <div className="days" role="group" aria-label="Date">
        {props.days.map((day) => (
          <button key={day.date} type="button" className="day" disabled={!day.open} aria-pressed={day.date === date} onClick={() => setDate(day.date)}>
            <span>{formatDate(day.date, { weekday: 'short' })}</span>
            <strong>{formatDate(day.date, { day: 'numeric' })}</strong>
            <span>{day.open ? formatDate(day.date, { month: 'short' }) : 'closed'}</span>
          </button>
        ))}
      </div>
      <h3>{formatDate(date, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
      {error ? (
        <p className="error" role="alert">
          {error.message} <button type="button" className="link" onClick={reload}>Retry</button>
        </p>
      ) : !data ? (
        <p className="muted" role="status">Loading times…</p>
      ) : data.length === 0 ? (
        <p className="empty">No times left on this day. Try another date.</p>
      ) : (
        <div className="slots" role="group" aria-label="Time">
          {data.map((slot) => (
            <button key={slot.start} type="button" className="slot" aria-pressed={slot.start === props.selected} onClick={() => props.onPick(slot, date)}>
              {formatTime(slot.minutes)}
            </button>
          ))}
        </div>
      )}
      <p className="muted small">Times are shop time ({props.timezone}).</p>
    </div>
  );
}
