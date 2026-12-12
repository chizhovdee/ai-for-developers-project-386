import { createRootRoute, createRoute, Link, Outlet } from '@tanstack/react-router';
import './App.css';

function LandingPage() {
  return (
    <main className="landing">
      <section className="intro" aria-labelledby="page-title">
        <p className="eyebrow">Без регистрации и лишних шагов</p>
        <h1 id="page-title">Запись на звонок</h1>
        <p className="description">Выберите тип встречи и удобное свободное время для звонка.</p>
        <Link className="primary-link" to="/book" aria-describedby="booking-notice">
          Записаться на звонок <span aria-hidden="true">→</span>
        </Link>
        <p className="notice" id="booking-notice">
          Запись пока недоступна
        </p>
      </section>

      <section className="steps-card" aria-labelledby="steps-title">
        <p className="eyebrow">Всё просто</p>
        <h2 id="steps-title">Как это работает</h2>
        <ol className="steps">
          <li>Выберите тип встречи</li>
          <li>Выберите свободное время</li>
          <li>Запишитесь на звонок</li>
        </ol>
      </section>
    </main>
  );
}

function BookingPlaceholder() {
  return (
    <main className="placeholder" aria-labelledby="page-title">
      <p className="eyebrow">Скоро</p>
      <h1 id="page-title">Запись на звонок скоро появится</h1>
      <p className="description">
        Мы готовим страницу записи. Пока выбрать время и забронировать звонок нельзя.
      </p>
      <Link className="primary-link" to="/">
        <span aria-hidden="true">←</span> На главную
      </Link>
    </main>
  );
}

function App() {
  return (
    <div className="app-shell">
      <header className="site-header">
        <Link className="brand" to="/">
          <svg
            className="brand-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4M17 3v4M3 11h18M8 16h3" />
          </svg>
          <span>Запись на звонок</span>
        </Link>
      </header>
      <Outlet />
    </div>
  );
}

const rootRoute = createRootRoute({ component: App });
const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: LandingPage,
});
const bookingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/book',
  component: BookingPlaceholder,
});

export const routeTree = rootRoute.addChildren([landingRoute, bookingRoute]);
