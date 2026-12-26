import type { Mail } from '../../shared/types';
import { useLoad } from '../api';

export function Outbox() {
  const { data, error } = useLoad<Mail[]>('/admin/outbox');
  if (error) return <p className="error banner" role="alert">{error.message}</p>;
  if (!data) return <p className="muted" role="status">Loading…</p>;
  return (
    <section>
      <h1>Outbox</h1>
      <p className="muted">Demo mode: messages are recorded here and never sent.</p>
      {data.length === 0 && <p className="empty">No messages yet. Make a booking to see one.</p>}
      {data.map((mail) => (
        <article key={mail.id} className="ticket">
          <h2>{mail.subject}</h2>
          <p className="muted small">To {mail.to} · {new Date(mail.createdAt).toLocaleString()}</p>
          <pre>{mail.body}</pre>
        </article>
      ))}
    </section>
  );
}
