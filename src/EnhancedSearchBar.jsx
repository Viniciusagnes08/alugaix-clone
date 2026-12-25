import { installed, turnOff } from './app';
import React, { useEffect, useState } from 'react';
import { useSite, request } from './Store';
import { searchURL } from './booking';
import { normalize } from './rules';
import { countryName, countryOf } from './places';
import { CircleUserRound, LayoutDashboard, Menu, Search } from 'lucide-react';
import BookingCalendar from './BookingCalendar';
import Logo from './Logo';
import LanguagePicker from './LanguagePicker';
import { formatDate, readFilters } from './booking';

export default function EnhancedSearchBar({ path, navigate, Link, work }) {
  const { user, refresh, list: all } = useSite();
  const list = all.filter((s) => !s.paused);
  const [checkout, setCheckout] = useState(false);
  const [filters, setFilters] = useState(() => readFilters(path));
  const [open, setOpen] = useState('');
  const [menu, setMenu] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setMenu(false);
    setFilters(readFilters(path));
    setOpen('');
    setMobileSearch(false);
    setError('');
  }, [path]);
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') {
        setOpen('');
        setMenu(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const set = (key, value) => setFilters((previous) => ({ ...previous, [key]: value }));
  const submit = () => {
    if (filters.start && !filters.end) {
      setError('Escolha também a data de saída.');
      setOpen('date');
      return;
    }
    setOpen('');
    setMobileSearch(false);
    navigate(searchURL(filters));
  };
  const unique = (items) => items.filter((x, i) => items.findIndex((y) => y.city === x.city && y.country === x.country) === i);
  const cities = unique(list.map((s) => ({ city: s.city, country: countryOf(s) })));
  const lands = [...new Set(cities.map((c) => c.country))];
  const chosen = filters.query || filters.city || (filters.country && countryName(filters.country));
  const suggestions = [
    ...(lands.length > 1 ? lands.map((country) => ({ city: '', country, title: countryName(country), label: 'País' })) : []),
    ...cities.map(({ city, country }) => ({ city, country, title: city, label: 'Cidade · ' + countryName(country) })),
    ...list.map((s) => ({ city: s.city, country: countryOf(s), title: s.area, label: 'Bairro · ' + s.city })),
    ...list.map((s) => ({ city: s.city, country: countryOf(s), title: s.name, label: 'Imóvel · ' + s.city })),
  ]
    .filter(
      (x, i, l) =>
        l.findIndex((y) => y.title === x.title && y.city === x.city && y.country === x.country) === i &&
        normalize(x.title + ' ' + x.city).includes(normalize(filters.query)),
    )
    .slice(0, 8);
  useEffect(() => {
    const outside = (e) => {
      if (!e.target.closest('.account-actions')) setMenu(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, []);
  const toggle = (name) => {
    setOpen(open === name ? '' : name);
    setError('');
    setMenu(false);
  };
  const summary = [
    chosen || 'Para onde você vai?',
    filters.start
      ? `${formatDate(filters.start)}${filters.end ? ` – ${formatDate(filters.end)}` : ''}`
      : 'Qualquer data',
    filters.guests ? `${filters.guests} hóspede${filters.guests > 1 ? 's' : ''}` : 'Hóspedes',
  ];
  return (
    <>
      <header className={'site-header' + (work ? ' work' : '')}>
        <div className="header-inner">
          <Link to="/" navigate={navigate} className="logo" aria-label="Vemora Host, página inicial">
            <Logo />
          </Link>
          <button
            className="mobile-search-trigger"
            onClick={() => {
              setOpen('');
              setMobileSearch(!mobileSearch);
            }}
            aria-expanded={mobileSearch}
          >
            <span className="mobile-search-icon">
              <Search size={18} />
            </span>
            <span className="mobile-search-copy">
              <strong>{summary[0]}</strong>
              <small>
                {summary[1]} · {summary[2]}
              </small>
            </span>
          </button>
          <div className={`search-wrap ${mobileSearch ? 'mobile-open' : ''}`}>
            <button
              type="button"
              className="mobile-close"
              aria-label="Fechar busca"
              onClick={() => {
                setOpen('');
                setMobileSearch(false);
              }}
            >
              ×
            </button>
            <div className="search-shell" role="search" aria-label="Buscar estadias">
              <button
                className="search-field place"
                onClick={() => toggle('city')}
                aria-expanded={open === 'city'}
              >
                <b>Onde</b>
                <span>{chosen || 'Cidade ou imóvel'}</span>
              </button>
              <button
                className="search-field"
                onClick={() => {
                  setCheckout(false);
                  toggle('date');
                }}
                aria-expanded={open === 'date'}
              >
                <b>Check-in</b>
                <span>{formatDate(filters.start)}</span>
              </button>
              <button
                className="search-field"
                onClick={() => {
                  setCheckout(true);
                  toggle('date');
                }}
                aria-expanded={open === 'date'}
              >
                <b>Check-out</b>
                <span>{formatDate(filters.end)}</span>
              </button>
              <button
                className="search-field guests"
                onClick={() => toggle('guests')}
                aria-expanded={open === 'guests'}
              >
                <b>Hóspedes</b>
                <span>
                  {filters.guests
                    ? `${filters.guests} hóspede${filters.guests > 1 ? 's' : ''}`
                    : 'Quantos?'}
                </span>
              </button>
              <button className="search-go" aria-label="Buscar" onClick={submit}>
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                >
                  <circle cx="10.7" cy="10.7" r="6.7" />
                  <path d="m16 16 5 5" />
                </svg>
              </button>
            </div>
            {open === 'city' && (
              <div className="popover city-pop" role="dialog" aria-label="Para onde?">
                <strong>Para onde?</strong>
                <input
                  autoFocus
                  type="search"
                  value={filters.query}
                  onChange={(event) => setFilters({ ...filters, city: '', country: '', query: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') submit();
                  }}
                  placeholder="Cidade, bairro ou imóvel"
                  aria-label="Cidade, bairro ou imóvel"
                />
                <div className="city-options">
                  <button
                    onClick={() => {
                      setFilters({ ...filters, city: '', country: '', query: '' });
                      setOpen('');
                    }}
                  >
                    Todos os destinos
                  </button>
                  {suggestions.map((x) => (
                    <button
                      key={x.title + x.city + x.country}
                      onClick={() => {
                        setFilters({
                          ...filters,
                          city: x.city,
                          country: x.country,
                          query: !x.city || x.title === x.city ? '' : x.title,
                        });
                        setOpen('');
                      }}
                    >
                      {x.title}
                      <small>{x.label}</small>
                    </button>
                  ))}
                </div>
                {filters.query && (
                  <button className="popover-done" onClick={submit}>
                    Buscar por nome
                  </button>
                )}
              </div>
            )}
            {open === 'date' && (
              <BookingCalendar
                checkout={checkout}
                start={filters.start}
                end={filters.end}
                onChange={(start, end) => {
                  setFilters((previous) => ({ ...previous, start, end }));
                  setError('');
                }}
                onClose={() => setOpen('')}
              />
            )}
            {open === 'guests' && (
              <div className="popover guest-pop" role="dialog" aria-label="Quem vai?">
                <strong>Quem vai?</strong>
                <div className="guest-row">
                  <div>
                    Hóspedes<small>Adultos e crianças</small>
                  </div>
                  <div className="stepper">
                    <button
                      disabled={!filters.guests}
                      onClick={() => set('guests', Math.max(0, filters.guests - 1))}
                      aria-label="Menos hóspedes"
                    >
                      −
                    </button>
                    <span role="status">{filters.guests}</span>
                    <button
                      disabled={filters.guests >= 16}
                      onClick={() => set('guests', Math.min(16, filters.guests + 1))}
                      aria-label="Mais hóspedes"
                    >
                      +
                    </button>
                  </div>
                </div>
                <button className="popover-done" onClick={() => setOpen('')}>
                  Concluir
                </button>
              </div>
            )}
            {error && (
              <div className="search-error" role="alert">
                {error}
              </div>
            )}
          </div>
          <div className="account-actions">
            <Link to={user ? '/anfitriao' : '/proprietarios'} navigate={navigate} className="host-link">
              {user?.marketMode === 'host' ? 'Painel do anfitrião' : 'Anuncie seu imóvel'}
            </Link>
            <LanguagePicker compact />
            <div className="menu-area">
              <button
                className="account-pill"
                onClick={() => {
                  if (!menu && user) void refresh();
                  setMenu(!menu);
                  setOpen('');
                }}
                aria-label="Menu"
                aria-expanded={menu}
              >
                <Menu size={18} />
                {user ? (
                  <span className="initial">{user.name[0].toUpperCase()}</span>
                ) : (
                  <CircleUserRound size={32} />
                )}
              </button>
              {menu && (
                <nav className="menu-pop" onClick={() => setMenu(false)}>
                  {user ? (
                    <Link to="/entrar" navigate={navigate} className="menu-account">
                      <span className="initial">{user.name[0].toUpperCase()}</span>
                      <span>
                        <strong>{user.name}</strong>
                        <small>Minha conta e segurança</small>
                      </span>
                    </Link>
                  ) : (
                    <>
                      <Link to="/entrar" navigate={navigate} className="menu-strong">
                        Entrar
                      </Link>
                      <Link to="/entrar?criar=1" navigate={navigate}>
                        Criar conta
                      </Link>
                      <hr />
                    </>
                  )}
                  {user?.admin === 1 && !!user.modules?.length && (
                    <Link className="admin-shortcut" to={'/admin?aba=' + (user.modules.includes('hoje') ? 'hoje' : user.modules[0])} navigate={navigate}>
                      <LayoutDashboard size={17} aria-hidden="true" />
                      Painel administrativo
                    </Link>
                  )}
                  {[
                    ['buscar', 'Buscar estadias'],
                    ...(user ? [['viajante','Painel do viajante']] : []),
                    ['favoritos', 'Favoritos'],
                    ['viagens', 'Minhas viagens'],
                    ['proprietarios', 'Como anunciar'],
                    ['anfitriao', user ? 'Painel do anfitrião' : 'Anunciar meu imóvel'],
                    ...(user ? [['entrar?modo=escolher', 'Alternar entre viajar e anunciar']] : []),
                    ...(installed() ? [] : [['aplicativo', 'Instalar o aplicativo']]),
                    ['contato', 'Ajuda e contato'],
                  ].map(([to, label]) => (
                    <Link key={to} to={'/' + to} navigate={navigate}>
                      {label}
                    </Link>
                  ))}
                  {user && (
                    <button
                      className="plain"
                      onClick={async () => {
                        try {
                          await turnOff().catch(() => {});
                          await request('logout', {});
                          await refresh();
                          navigate('/');
                        } catch {
                          setError('Falha ao sair. Tente novamente.');
                        }
                      }}
                    >
                      Sair
                    </button>
                  )}
                </nav>
              )}
            </div>
          </div>
        </div>
      </header>
      {open && (
        <button className="dismiss-layer" aria-label="Fechar filtros" onClick={() => setOpen('')} />
      )}
    </>
  );
}
