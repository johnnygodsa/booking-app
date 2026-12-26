import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, setCsrf } from '../api';
import { Calendar } from './Calendar';
import { Outbox } from './Outbox';
import { Settings } from './Settings';

const TABS = ['Calendar', 'Settings', 'Outbox'] as const;

export function Admin() {
  const [state, setState] = useState<'checking' | 'out' | 'in'>('checking');
  const [tab, setTab] = useState<(typeof TABS)[number]>('Calendar');
  const [failure, setFailure] = useState('');

  const signedIn = ({ csrf }: { csrf: string }) => {
    setCsrf(csrf);
    setState('in');
  };

  useEffect(() => {
    api<{ csrf: string }>('/admin/me').then(signedIn, () => setState('out'));
  }, []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailure('');
    try {
      signedIn(await api('/admin/login', 'POST', Object.fromEntries(new FormData(event.currentTarget))));
    } catch (e) {
      setFailure((e as ApiError).message);
    }
  }

  async function logout() {
    await api('/admin/logout', 'POST').catch(() => {});
    setState('out');
  }

  if (state === 'checking') return <p className="muted" role="status">Loading…</p>;
  if (state === 'out') {
    return (
      <form className="narrow" onSubmit={login}>
        <h1>Staff sign-in</h1>
        {failure && <p className="error banner" role="alert">{failure}</p>}
        <label>Username<input name="username" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        <button className="button">Sign in</button>
      </form>
    );
  }
  return (
    <>
      <nav className="tabs" aria-label="Admin sections">
        {TABS.map((t) => (
          <button key={t} aria-current={t === tab ? 'page' : undefined} onClick={() => setTab(t)}>{t}</button>
        ))}
        <button className="link" onClick={logout}>Sign out</button>
      </nav>
      {tab === 'Calendar' ? <Calendar /> : tab === 'Settings' ? <Settings /> : <Outbox />}
    </>
  );
}
