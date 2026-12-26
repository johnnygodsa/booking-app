import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Admin } from './admin/Admin';
import { Book } from './Book';
import { Manage } from './Manage';
import './styles.css';

function App() {
  const path = location.pathname;
  const token = /^\/manage\/([\w-]+)$/.exec(path)?.[1];
  const isAdmin = path === '/admin';
  return (
    <div className={isAdmin ? 'page wide' : 'page'}>
      <header className="masthead">
        <a href="/" className="brand">
          Alder <em>&amp;</em> Comb
        </a>
        <span className="tagline">{isAdmin ? 'Shop desk' : 'Barbershop · Demo'}</span>
      </header>
      <main>{isAdmin ? <Admin /> : token ? <Manage token={token} /> : <Book />}</main>
      <footer>
        Demo project with fictional data. {isAdmin ? <a href="/">Booking page</a> : <a href="/admin">Staff sign-in</a>}
      </footer>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
