import { useState } from 'react';
import type { BookingView, Shop, SlotView } from '../shared/types';
import { api, ApiError, formatDate, formatTime, useLoad } from './api';
import { SlotPicker } from './SlotPicker';

export function Manage({ token }: { token: string }) {
  const booking = useLoad<BookingView>(`/manage/${token}`);
  const shop = useLoad<Shop>('/shop');
  const [mode, setMode] = useState<'view' | 'move' | 'cancel'>('view');
  const [message, setMessage] = useState('');
  const [failure, setFailure] = useState('');

  const error = booking.error ?? shop.error;
  if (error) return <p className="error banner" role="alert">{error.message}</p>;
  if (!booking.data || !shop.data) return <p className="muted" role="status">Loading…</p>;
  const b = booking.data;

  async function act(path: string, body: unknown, success: string) {
    setFailure('');
    try {
      await api(`/manage/${token}/${path}`, 'POST', body);
      setMessage(success);
      setMode('view');
      booking.reload();
    } catch (e) {
      setFailure((e as ApiError).message);
    }
  }

  return (
    <section className="narrow">
      <h1>Your appointment</h1>
      {message && <p className="notice" role="status">{message}</p>}
      {failure && <p className="error banner" role="alert">{failure}</p>}
      <div className="ticket">
        <p>
          <strong>{b.serviceName}</strong> with {b.staffName}
          <br />
          {formatDate(b.date)} at {formatTime(b.startMin)}
          <br />
          <span className="muted">{b.name} · {b.status.replace('_', '-')}</span>
        </p>
      </div>
      {b.status === 'confirmed' && mode === 'view' && (
        <p className="actions">
          <button className="button" onClick={() => setMode('move')}>Change time</button>
          <button className="button secondary" onClick={() => setMode('cancel')}>Cancel appointment</button>
        </p>
      )}
      {mode === 'cancel' && (
        <div className="actions">
          <p>Cancel this appointment?</p>
          <button className="button danger" onClick={() => act('cancel', undefined, 'Your appointment is cancelled.')}>Yes, cancel it</button>
          <button className="button secondary" onClick={() => setMode('view')}>Keep it</button>
        </div>
      )}
      {mode === 'move' && (
        <>
          <SlotPicker
            days={shop.data.days}
            timezone={shop.data.timezone}
            slotsPath={(date) => `/manage/${token}/slots?date=${date}`}
            onPick={(slot: SlotView) => act('reschedule', { start: slot.start }, 'Your appointment has been moved.')}
          />
          <button className="button secondary" onClick={() => setMode('view')}>Keep current time</button>
        </>
      )}
      {b.status === 'cancelled' && <a className="button" href="/">Book a new time</a>}
    </section>
  );
}
