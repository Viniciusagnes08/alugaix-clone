import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck2,
  Car,
  CookingPot,
  Laptop,
  MapPin,
  MessagesSquare,
  PawPrint,
  RefreshCw,
  Search,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Star,
  UsersRound,
  Wallet,
  Waves,
} from 'lucide-react';
import '@fontsource-variable/fraunces/opsz.css';
import '@fontsource-variable/fraunces/opsz-italic.css';
import '@fontsource-variable/figtree';
import { Store, useSite, Like } from './Store';
import { Login } from './Account';
import { money } from './data';
import { searchURL } from './booking';
import { todayISO } from './rules';
import { countryName, countryOf, placeName } from './places';
import EnhancedSearchBar from './EnhancedSearchBar';
import EnhancedSearchResults from './EnhancedSearchResults';
import EnhancedDetail from './EnhancedDetail';
import Logo from './Logo';
import { Contact, Privacy } from './Pages';
import { Approx, CurrencyPicker } from './Currency';
import LanguagePicker from './LanguagePicker';
import { crossesInternal } from './i18n';
import { keepCoupon } from './coupon';
import { keepPush, startApp } from './app';
import { startVisit, track } from './visits';
import { publicStays } from './booking';
import { FounderLine, FounderOffer } from './Founders';
import Waitlist from './Waitlist';
import './style.css';
import './upgrade.css';
import './theme.css';
keepCoupon(window.location.search);
startApp();
startVisit();
const AppPage = React.lazy(() => import('./AppPage'));
const Trips = React.lazy(() => import('./Trips'));
const Host = React.lazy(() => import('./Host'));
const ListingEditor = React.lazy(() => import('./ListingEditor'));
const Checkout = React.lazy(() => import('./Checkout'));
const Terms = React.lazy(() => import('./Terms'));
const Receipt = React.lazy(() => import('./Checkout').then((m) => ({ default: m.Receipt })));
const Admin = React.lazy(() => import('./Admin'));

function usePath() {
  const [path, setPath] = useState(window.location.pathname + window.location.search);
  useEffect(() => {
    const fn = () => setPath(window.location.pathname + window.location.search);
    window.addEventListener('popstate', fn);
    return () => window.removeEventListener('popstate', fn);
  }, []);
  const navigate = (to, replace) => {
    // The administration panel is always in Portuguese, so entering or leaving it reloads the page.
    if (crossesInternal(to)) return window.location.assign(to);
    window.history[replace ? 'replaceState' : 'pushState']({}, '', to);
    setPath(to);
    if (!replace) window.scrollTo(0, 0);
  };
  return [path, navigate];
}

function Link({ to, navigate, children, className = '', ...props }) {
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          navigate(to);
        }
      }}
      {...props}
    >
      {children}
    </a>
  );
}

const rating = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
// An upcoming special rate below the base nightly price.
const onOffer = (stay) => {
  const today = todayISO();
  return Object.entries(stay.rates || {}).some(([day, value]) => day >= today && value < stay.price);
};

function Card({ stay, navigate, query = '', price, active, onHover }) {
  const badge = stay.review
    ? 'Em análise'
    : stay.demo
      ? 'Exemplo'
      : onOffer(stay)
        ? 'Oferta'
        : !stay.reviews
          ? 'Novo'
          : '';
  return (
    <div
      className={'tile ' + (active ? 'active' : '')}
      onMouseEnter={() => onHover?.(stay.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      <Like id={stay.id} />
      <Link to={`/imovel/${stay.id}${query}`} navigate={navigate} className="stay-card">
        <div className="card-media">
          <img src={stay.image} alt="" loading="lazy" />
          {badge && <span className={'card-badge ' + (!stay.review && !stay.demo && onOffer(stay) ? 'deal' : '')}>{badge}</span>}
        </div>
        <div className="card-line">
          <strong>{stay.name}</strong>
          {stay.reviews ? (
            <span className="card-rating">
              <Star size={13} fill="currentColor" aria-hidden="true" />
              {rating(stay.rating)}
            </span>
          ) : null}
        </div>
        <p className="card-meta">{placeName(stay)}</p>
        <p className="card-meta">
          {stay.guests} hóspedes · {stay.rooms} quarto{stay.rooms > 1 ? 's' : ''} · {stay.beds} cama
          {stay.beds > 1 ? 's' : ''}
        </p>
        <p className="card-price">
          <b>{money(price?.total ?? stay.price)}</b>{' '}
          {price ? 'total · ' + price.nights + (price.nights === 1 ? ' noite' : ' noites') : '/ noite'}
          <Approx value={price?.total ?? stay.price} />
        </p>
      </Link>
    </div>
  );
}

function Footer({ navigate }) {
  const { site } = useSite();
  const columns = [
    [
      'Viajar',
      [
        ['/buscar', 'Buscar estadias'],
        ['/favoritos', 'Favoritos'],
        ['/viajante', 'Painel do viajante'],
        ['/estadia', 'Área do hóspede'],
      ],
    ],
    [
      'Anunciar',
      [
        ['/proprietarios', 'Como anunciar'],
        ['/anfitriao', 'Painel do anfitrião'],
        ['/anunciar/novo', 'Cadastrar imóvel'],
      ],
    ],
    [
      'Vemora Host',
      [
        ['/contato', 'Fale com a equipe'],
        ['/termos', 'Termos de uso'],
        ['/privacidade', 'Privacidade e dados'],
        ['/aplicativo', 'Instalar o aplicativo'],
        ['/sobre', 'Sobre'],
      ],
    ],
  ];
  return (
    <footer className="footer">
      <div className="footer-main">
        <div className="foot-brand">
          <Link to="/" navigate={navigate} className="logo" aria-label="Vemora Host, página inicial">
            <Logo height={34} />
          </Link>
          <p>Aluguel por temporada com conversa direta com o anfitrião, reserva confirmada na hora e tudo organizado na sua conta.</p>
        </div>
        {columns.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <strong>{title}</strong>
            {links.map(([to, label]) => (
              <Link key={to} to={to} navigate={navigate}>
                {label}
              </Link>
            ))}
            {title === 'Vemora Host' && site.instagram && (
              <a href={'https://www.instagram.com/' + site.instagram + '/'} target="_blank" rel="noreferrer">
                Instagram
              </a>
            )}
          </nav>
        ))}
      </div>
      <div className="footer-bottom">
        <span>© {new Date().getFullYear()} Vemora Host</span>
        <span>Preços em reais (R$)</span>
        <span className="foot-pickers">
          <CurrencyPicker />
          <LanguagePicker />
        </span>
      </div>
    </footer>
  );
}

const categories = [
  ['Trabalho remoto', Laptop, { features: ['Mesa de trabalho'] }],
  ['Para famílias', UsersRound, { rooms: 2 }],
  ['Com piscina', Waves, { features: ['Piscina'] }],
  ['Aceita pets', PawPrint, { features: ['Aceita pets'] }],
  ['Cozinha completa', CookingPot, { features: ['Cozinha equipada'] }],
  ['Com garagem', Car, { features: ['Estacionamento'] }],
  ['Ar-condicionado', Snowflake, { features: ['Ar-condicionado'] }],
];

function QuickSearch({ cities, navigate }) {
  const [place, setPlace] = useState('');
  const [guests, setGuests] = useState(2);
  return (
    <form
      className="quick-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const [country, city] = place.split('|');
        navigate(searchURL({ city, country, guests, features: [] }));
      }}
    >
      <label>
        <span>Destino</span>
        <select value={place} onChange={(e) => setPlace(e.target.value)}>
          <option value="">Todos os destinos</option>
          {cities.map(({ key, city, country }) => (
            <option key={key} value={key}>
              {city}, {countryName(country)}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Hóspedes</span>
        <select value={guests} onChange={(e) => setGuests(Number(e.target.value))}>
          {Array.from({ length: 16 }, (_, i) => (
            <option key={i + 1} value={i + 1}>
              {i + 1} {i ? 'pessoas' : 'pessoa'}
            </option>
          ))}
        </select>
      </label>
      <button className="accent-button">
        <Search size={18} aria-hidden="true" /> Buscar estadias
      </button>
    </form>
  );
}

function Home({ navigate }) {
  const { list, site } = useSite();
  const stays = useMemo(() => publicStays(list), [list]);
  const cities = useMemo(() => {
    const map = new Map();
    for (const s of stays) {
      const key = countryOf(s) + '|' + s.city;
      if (!map.has(key)) map.set(key, { key, city: s.city, country: countryOf(s), items: [] });
      map.get(key).items.push(s);
    }
    return [...map.values()].sort((a, b) => b.items.length - a.items.length);
  }, [list]);
  const art = stays.slice(0, 3);
  const spotlight = [...stays].sort((a, b) => b.rating - a.rating)[0];
  return (
    <main className="home">
      <section className="hero-x container">
        <div className="hero-copy">
          <span className="kicker">
            <Sparkles size={15} aria-hidden="true" /> Estadias por temporada, em qualquer lugar do mundo
          </span>
          <h1>
            Chegue e sinta-se <em>em casa</em>, do check‑in ao check‑out.
          </h1>
          <p>
            Casas e apartamentos escolhidos com cuidado, conversa direta com quem anuncia e a reserva
            organizada na sua conta.
          </p>
          <QuickSearch cities={cities} navigate={navigate} />
          <ul className="hero-proof">
            <li>
              <CalendarCheck2 size={18} aria-hidden="true" /> Reserva confirmada na hora
            </li>
            <li>
              <MessagesSquare size={18} aria-hidden="true" /> Fale com o anfitrião antes
            </li>
            <li>
              <ShieldCheck size={18} aria-hidden="true" /> Regra de cancelamento clara em cada anúncio
            </li>
          </ul>
        </div>
        <div className="hero-art" aria-hidden="true">
          {art.map((s, i) => (
            <img key={s.id} className={'art-' + i} src={s.image} alt="" />
          ))}
          {spotlight && (
            <div className="hero-float">
              <img src={spotlight.image} alt="" />
              <div>
                <b>{spotlight.name}</b>
                <span>
                  {spotlight.city} · {money(spotlight.price)} / noite
                </span>
              </div>
              {spotlight.reviews ? (
                <span className="card-rating">
                  <Star size={13} fill="currentColor" />
                  {rating(spotlight.rating)}
                </span>
              ) : null}
            </div>
          )}
        </div>
      </section>

      <nav className="category-rail container" aria-label="Explorar por estilo">
        {categories.map(([label, Icon, filter]) => (
          <Link
            key={label}
            to={searchURL({ features: [], ...filter })}
            navigate={navigate}
            className="category"
          >
            <Icon size={22} strokeWidth={1.6} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>

      <section className="container home-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow-text">Selecionados para você</span>
            <h2>Estadias em destaque</h2>
          </div>
          <Link to="/buscar" navigate={navigate} className="text-link">
            Ver todas <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <div className="cards-grid">
          {stays.slice(0, 8).map((stay) => (
            <Card key={stay.id} stay={stay} navigate={navigate} />
          ))}
        </div>
      </section>

      {cities.length > 0 && (
        <section className="container home-section">
          <div className="section-heading">
            <div>
              <span className="eyebrow-text">Destinos</span>
              <h2>Para onde você vai?</h2>
            </div>
          </div>
          <div className="destinations">
            {cities.map(({ key, city, country, items }) => (
              <Link
                key={key}
                to={searchURL({ city, country, features: [] })}
                navigate={navigate}
                className="destination"
              >
                <img src={items[0].image} alt="" loading="lazy" />
                <span>
                  <MapPin size={16} aria-hidden="true" />
                  <b>
                    {city}, {countryName(country)}
                  </b>
                  {items.length} {items.length === 1 ? 'estadia' : 'estadias'} · a partir de{' '}
                  {money(Math.min(...items.map((s) => s.price)))}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="container home-section">
        <Waitlist />
      </section>

      <section className="container home-section how">
        <div className="section-heading">
          <div>
            <span className="eyebrow-text">Como funciona</span>
            <h2>Reservar leva poucos minutos</h2>
          </div>
        </div>
        <ol>
          {[
            ['Escolha datas e hóspedes', 'O calendário mostra só as noites livres e o valor total já com a limpeza.'],
            ['Converse e confirme', 'Tire dúvidas com o anfitrião e confirme a reserva sem cobrança imediata.'],
            ['Acompanhe tudo na conta', 'Pagamentos, mensagens, orientações de chegada e avaliação ficam no seu painel.'],
          ].map(([title, text], i) => (
            <li key={title}>
              <span className="step-number">{i + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="host-band">
        <div className="container host-band-inner">
          <div>
            <span className="eyebrow-text">Para anfitriões</span>
            <h2>
              Seu imóvel bem anunciado, <em>sem planilha.</em>
            </h2>
            <p>
              Publique fotos, defina diárias por período, sincronize com Airbnb e Booking pelo calendário
              iCal e acompanhe reservas, mensagens e repasses em um só painel.
            </p>
            {site.founders && <FounderLine offer={site.founders} />}
            <div className="band-actions">
              <Link to="/anunciar/novo" navigate={navigate} className="accent-button">
                Anunciar meu imóvel
              </Link>
              <Link to="/proprietarios" navigate={navigate} className="ghost-button">
                Como funciona
              </Link>
            </div>
          </div>
          <ul className="band-list">
            {[
              [RefreshCw, 'Calendário sincronizado', 'Importe e exporte datas via iCal.'],
              [Wallet, 'Ganhos e repasses', 'Veja o que entrou e quanto será repassado.'],
              [MessagesSquare, 'Mensagens com hóspedes', 'Conversas ligadas a cada imóvel.'],
              [BadgeCheck, 'Anúncio revisado', 'A equipe confere antes de publicar.'],
            ].map(([Icon, title, text]) => (
              <li key={title}>
                <Icon size={20} aria-hidden="true" />
                <div>
                  <b>{title}</b>
                  <span>{text}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </main>
  );
}

function Owners({ navigate }) {
  const { site } = useSite();
  useEffect(() => track('host'), []);
  return (
    <main className="container simple-page owners">
      <span className="eyebrow-text">Para anfitriões</span>
      <h1>
        Anuncie seu imóvel <em>por temporada.</em>
      </h1>
      <p className="intro">
        Cadastre seu espaço no Vemora Host e receba reservas de viajantes. Você define preço, regras e
        agenda; a plataforma organiza reservas, mensagens e pagamentos.
      </p>
      {site.founders && <FounderOffer offer={site.founders} navigate={navigate} Link={Link} />}
      <div className="service-grid">
        {[
          ['Crie sua conta', 'Entre com o Google ou use seu e-mail. Uma só conta serve para viajar e anunciar.'],
          ['Apresente o espaço', 'Fotos, localização aproximada, comodidades e capacidade. A equipe revisa antes de publicar.'],
          ['Defina seus preços', 'Diária base, taxa de limpeza e tarifas especiais por período.'],
          ['Organize a agenda', 'Bloqueie datas e sincronize com Airbnb e Booking pelo iCal.'],
        ].map(([title, text], i) => (
          <div key={title}>
            <span className="step-number">{i + 1}</span>
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <div className="owner-actions">
        <Link to="/anunciar/novo" navigate={navigate} className="accent-button">
          Anunciar imóvel
        </Link>
        <Link to="/contato" navigate={navigate} className="text-link">
          Falar com a equipe <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </main>
  );
}

function Subscription({ navigate }) {
  const { list: stays } = useSite();
  return (
    <main className="container simple-page subscription">
      <span className="eyebrow-text">Temporada</span>
      <h1>
        Aluguel de <em>curta temporada</em>
      </h1>
      <p className="intro">
        Escolha um imóvel, informe as datas e confira o valor total da estadia antes de confirmar.
      </p>
      <div className="cards-grid">
        {publicStays(stays).map((s) => (
          <Card stay={s} key={s.id} navigate={navigate} />
        ))}
      </div>
    </main>
  );
}

function Simple({ title, children }) {
  return (
    <main className="container simple-page utility">
      <h1>{title}</h1>
      {children}
    </main>
  );
}

function NotFound({ navigate }) {
  return (
    <main className="container simple-page utility not-found">
      <span className="eyebrow-text">Erro 404</span>
      <h1>
        Esta página <em>saiu para viajar.</em>
      </h1>
      <p className="intro">O endereço pode ter mudado ou não existe mais.</p>
      <Link to="/buscar" navigate={navigate} className="accent-button">
        Buscar estadias
      </Link>
    </main>
  );
}

const titles = {
  '/': 'Estadias para se sentir em casa',
  '/buscar': 'Buscar estadias',
  '/proprietarios': 'Para anfitriões',
  '/assinatura': 'Aluguel de curta temporada',
  '/admin': 'Administração',
  '/anunciar': 'Área do anfitrião',
  '/viajante': 'Painel do viajante',
  '/anfitriao': 'Painel do anfitrião',
  '/anunciar/novo': 'Novo anúncio',
  '/entrar': 'Minha conta',
  '/viagens': 'Minhas viagens',
  '/estadia': 'Área do hóspede',
  '/favoritos': 'Favoritos',
  '/contato': 'Fale com a equipe',
  '/privacidade': 'Privacidade',
  '/termos': 'Termos de uso',
  '/sobre': 'Sobre',
  '/aplicativo': 'Aplicativo',
};

function App() {
  const { list, likes, user } = useSite();
  const [path, navigate] = usePath();
  const pathname = path.split('?')[0];
  useEffect(() => {
    if (user) keepPush();
  }, [user?.id]);
  // The team's own visits are left out by the server.
  useEffect(() => {
    track('visit');
    const id = pathname.match(/^\/imovel\/(\d+)$/)?.[1];
    if (id && list.some((s) => s.id === Number(id))) track('stay', Number(id));
    if (pathname === '/buscar') track('search');
    if (pathname === '/anunciar/novo') track('start');
  }, [pathname]);
  useEffect(() => {
    const stay = list.find((s) => pathname === '/imovel/' + s.id);
    document.title = ((stay && `${stay.name}, ${stay.city}`) || titles[pathname] || (pathname.startsWith('/anunciar/editar/') && 'Editar anúncio') || (pathname.startsWith('/pagar/') && 'Pagamento') || (pathname.startsWith('/recibo/') && 'Recibo') || 'Estadias') + ' · Vemora Host';
  }, [pathname]);
  if (pathname === '/admin')
    return (
      <React.Suspense fallback={<p className="status-bar">Abrindo administração…</p>}>
        <Admin path={path} navigate={navigate} />
      </React.Suspense>
    );
  const working = /^\/(anfitriao|anunciar|pagar|recibo)(\/|$)/.test(pathname);
  let page;
  if (pathname === '/') page = <Home navigate={navigate} />;
  else if (pathname === '/buscar')
    page = <EnhancedSearchResults path={path} navigate={navigate} Card={Card} Link={Link} />;
  else if (pathname.startsWith('/imovel/'))
    page = <EnhancedDetail key={path} id={pathname.split('/')[2]} path={path} navigate={navigate} Card={Card} />;
  else if (pathname === '/proprietarios') page = <Owners navigate={navigate} />;
  else if (pathname === '/assinatura') page = <Subscription navigate={navigate} />;
  else if (pathname === '/entrar') page = <Login navigate={navigate} path={path} />;
  else if (pathname === '/anfitriao' || pathname === '/anunciar')
    page = user ? (
      <Host key={user.id} path={path} navigate={navigate} />
    ) : (
      <ListingEditor path="/anunciar/novo" navigate={navigate} />
    );
  else if (pathname === '/anunciar/novo' || pathname.startsWith('/anunciar/editar/'))
    page = <ListingEditor key={path} path={path} navigate={navigate} />;
  else if (pathname.startsWith('/pagar/')) page = <Checkout key={pathname} path={path} navigate={navigate} />;
  else if (pathname.startsWith('/recibo/')) page = <Receipt key={pathname} path={path} navigate={navigate} />;
  else if (pathname === '/viajante' || (user && ['/viagens', '/estadia', '/favoritos'].includes(pathname)))
    page = user ? (
      <Trips
        key={user.id + path}
        path={path}
        navigate={navigate}
        Card={Card}
        upcoming={pathname === '/estadia'}
      />
    ) : (
      <Login navigate={navigate} path={'/entrar?voltar=' + encodeURIComponent(path)} />
    );
  else if (pathname === '/favoritos')
    page = (
      <Simple title="Favoritos">
        <div className="cards-grid">
          {list
            .filter((s) => likes.includes(s.id))
            .map((stay) => (
              <Card key={stay.id} stay={stay} navigate={navigate} />
            ))}
        </div>
        {!likes.length && (
          <div className="empty-state">
            <h2>Nenhum favorito ainda</h2>
            <p>Toque no coração de um imóvel para guardá-lo aqui.</p>
            <Link to="/buscar" navigate={navigate} className="accent-button">
              Explorar estadias
            </Link>
          </div>
        )}
      </Simple>
    );
  else if (pathname === '/termos') page = <Terms navigate={navigate} Link={Link} />;
  else if (pathname === '/aplicativo') page = <AppPage />;
  else if (pathname === '/contato') page = <Contact navigate={navigate} Link={Link} />;
  else if (pathname === '/viagens') page = <Trips key={user?.id} path={path} navigate={navigate} />;
  else if (pathname === '/estadia')
    page = <Trips key={'estadia-' + user?.id} path={path} navigate={navigate} upcoming />;
  else if (pathname === '/privacidade') page = <Privacy navigate={navigate} Link={Link} />;
  else if (pathname === '/sobre')
    page = (
      <Simple title="Sobre o Vemora Host">
        <p className="intro">
          O Vemora Host conecta viajantes e anfitriões para aluguéis de curta temporada, com reservas,
          mensagens, pagamentos e calendário no mesmo lugar.
        </p>
      </Simple>
    );
  else page = <NotFound navigate={navigate} />;
  return (
    <>
      <a className="skip-link" href="#conteudo">
        Pular para o conteúdo
      </a>
      <EnhancedSearchBar work={working} path={path} navigate={navigate} Link={Link} />
      <div id="conteudo">
        <React.Suspense fallback={<p className="status-bar">Carregando…</p>}>{page}</React.Suspense>
      </div>
      {!pathname.startsWith('/anunciar/') && <Footer navigate={navigate} />}
    </>
  );
}
createRoot(document.getElementById('root')).render(
  <Store>
    <App />
  </Store>,
);
