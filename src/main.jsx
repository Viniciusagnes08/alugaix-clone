import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Store, useSite, Like } from './Store';
import { Listing, Login } from './Account';
import 'leaflet/dist/leaflet.css';
import { money } from './data';
import EnhancedSearchBar from './EnhancedSearchBar';
import EnhancedSearchResults from './EnhancedSearchResults';
import EnhancedDetail from './EnhancedDetail';
import Trips from './Trips';
import './style.css';
import './upgrade.css';

function usePath() {
  const [path, setPath] = useState(window.location.pathname + window.location.search);
  useEffect(() => {
    const fn = () => setPath(window.location.pathname + window.location.search);
    window.addEventListener('popstate', fn);
    return () => window.removeEventListener('popstate', fn);
  }, []);
  const navigate = (to) => {
    window.history.pushState({}, '', to);
    setPath(to);
    window.scrollTo(0, 0);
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

function Card({ stay, navigate, query = '', price, active, onHover }) {
  return (
    <div
      className={'tile ' + (active ? 'active' : '')}
      onMouseEnter={() => onHover?.(stay.id)}
      onMouseLeave={() => onHover?.(null)}
    >
      <Like id={stay.id} />
      <Link to={`/imovel/${stay.id}${query}`} navigate={navigate} className="stay-card">
        <img src={stay.image} alt={stay.name} loading="lazy" />
        <div className="card-line">
          <strong>{stay.name}</strong>
          <span>{stay.reviews ? '★ ' + stay.rating.toFixed(1) : 'Novo'}</span>
        </div>
        <p>
          {stay.area}, {stay.city} · {stay.guests} hóspedes · {stay.rooms} quarto
          {stay.rooms > 1 ? 's' : ''}
        </p>
        <p>
          <b>{money(price?.total ?? stay.price)}</b>{' '}
          {price ? 'por ' + price.nights + (price.nights === 1 ? ' noite' : ' noites') : 'noite'}
        </p>
      </Link>
    </div>
  );
}
function Footer({ navigate }) {
  return (
    <footer className="footer">
      <div className="footer-main">
        <div className="foot-brand">
          <Link to="/" navigate={navigate} className="logo">
            N<span className="logo-dot">ó</span>.stay
          </Link>
          <p>Estadias selecionadas para aproveitar cada destino com tranquilidade.</p>
        </div>
        <nav>
          <strong>Estadias</strong>
          <Link to="/buscar" navigate={navigate}>
            Buscar imóveis
          </Link>
          <Link to="/assinatura" navigate={navigate}>
            Moradia por assinatura
          </Link>
          <Link to="/viagens" navigate={navigate}>
            Minhas viagens
          </Link>
          <Link to="/estadia" navigate={navigate}>
            Área do hóspede
          </Link>
        </nav>
        <nav>
          <strong>Proprietários</strong>
          <Link to="/proprietarios" navigate={navigate}>
            Conheça a gestão
          </Link>
          <Link to="/anunciar" navigate={navigate}>
            Meus imóveis
          </Link>
        </nav>
        <nav>
          <strong>Nó Stay</strong>
          <Link to="/sobre" navigate={navigate}>
            Sobre o projeto
          </Link>
          <Link to="/privacidade" navigate={navigate}>
            Privacidade
          </Link>
        </nav>
      </div>
      <div className="footer-bottom">Nó Stay · estadias e reservas.</div>
    </footer>
  );
}

function Home({ navigate }) {
  const { list: stays } = useSite();
  return (
    <main className="container home">
      <section className="hero">
        <h1>
          Estadias bem pensadas, do <br />
          check-in ao check-out.
        </h1>
        <p>
          Encontre um lugar acolhedor, com acesso simples e todo o cuidado para aproveitar sua viagem.
        </p>
        <div className="city-chips">
          <Link to="/buscar?cidade=Itaipulândia" navigate={navigate}>
            Itaipulândia
          </Link>
          <Link to="/buscar?cidade=Toledo" navigate={navigate}>
            Toledo
          </Link>
        </div>
      </section>
      <div className="section-heading">
        <h2>Imóveis em destaque</h2>
        <Link to="/buscar" navigate={navigate}>
          Ver todos
        </Link>
      </div>
      <div className="cards-grid">
        {stays
          .filter((s) => !s.paused)
          .map((stay) => (
            <Card key={stay.id} stay={stay} navigate={navigate} />
          ))}
      </div>
      <section className="owner-cta">
        <div>
          <h2>Tem um imóvel? A gente cuida dele.</h2>
          <p>Do anúncio à limpeza, com uma gestão clara para você acompanhar cada resultado.</p>
        </div>
        <Link to="/proprietarios" navigate={navigate} className="black-button">
          Conhecer a gestão
        </Link>
      </section>
    </main>
  );
}

function Owners({ navigate }) {
  return (
    <main className="container simple-page owners">
      <h1>
        Seu imóvel bem cuidado,
        <br /> e rendendo.
      </h1>
      <p className="intro">
        Acompanhamos o anúncio, os hóspedes, a limpeza e a manutenção para você ter mais tranquilidade.
      </p>
      <div className="service-grid">
        {[
          ['Anúncio e preço', 'Apresentação do imóvel e valores alinhados à demanda.'],
          ['Hóspedes do começo ao fim', 'Orientações de acesso e apoio durante a estadia.'],
          ['Limpeza e manutenção', 'Rotina de cuidados entre uma estadia e outra.'],
          ['Transparência', 'Informações organizadas para acompanhar o desempenho.'],
        ].map(([title, text]) => (
          <div key={title}>
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <div className="owner-actions">
        <Link to="/anunciar" navigate={navigate} className="black-button">
          Anunciar imóvel
        </Link>
        <Link to="/contato" navigate={navigate}>
          Falar com a equipe
        </Link>
      </div>
    </main>
  );
}

function Subscription({ navigate }) {
  const { list: stays } = useSite();
  return (
    <main className="container simple-page subscription">
      <span className="eyebrow">Novo</span>
      <h1>Moradia por assinatura</h1>
      <p className="intro">
        Apartamentos prontos para morar por mais tempo. Escolha seu espaço, as datas e revise o valor da
        estadia.
      </p>
      <div className="steps">
        <span>
          <b>1.</b> Escolha o imóvel
        </span>
        <span>
          <b>2.</b> Veja as datas livres
        </span>
        <span>
          <b>3.</b> Revise sua reserva
        </span>
      </div>
      <div className="section-heading">
        <h2>Encontre seu próximo lugar</h2>
      </div>
      <div className="cards-grid">
        {stays
          .filter((s) => !s.paused)
          .map((s) => (
            <Card stay={s} key={s.id} navigate={navigate} />
          ))}
      </div>
    </main>
  );
}

function Simple({ title, navigate, children }) {
  return (
    <main className="container simple-page utility">
      <h1>{title}</h1>
      {children || (
        <>
          <p className="intro">
            Esta área faz parte da demonstração visual. Acesse as estadias para explorar os fluxos
            disponíveis.
          </p>
          <Link to="/buscar" navigate={navigate} className="black-button">
            Buscar estadias
          </Link>
        </>
      )}
    </main>
  );
}

function Contact({ navigate }) {
  return (
    <Simple title="Fale com a equipe" navigate={navigate}>
      <div className="login-card">
        <h2>Contato demonstrativo</h2>
        <p>Este projeto ainda não possui uma equipe ou canal de atendimento conectado.</p>
        <Link to="/proprietarios" navigate={navigate} className="black-button">
          Voltar para gestão
        </Link>
      </div>
    </Simple>
  );
}

const Admin = React.lazy(() => import('./Admin'));
function App() {
  const { list, likes, user } = useSite();
  const [path, navigate] = usePath();
  const pathname = path.split('?')[0];
  useEffect(() => {
    document.title = `${pathname === '/' ? 'Estadias para se sentir em casa' : pathname === '/buscar' ? 'Buscar estadias' : pathname === '/proprietarios' ? 'Para proprietários' : pathname === '/assinatura' ? 'Moradia por assinatura' : list.find((s) => pathname === '/imovel/' + s.id)?.name || { '/admin': 'Administração', '/anunciar': 'Meus imóveis', '/entrar': 'Minha conta', '/viagens': 'Minhas viagens', '/estadia': 'Área do hóspede', '/favoritos': 'Favoritos' }[pathname] || 'Estadias'} · Nó Stay`;
  }, [pathname]);
  if (pathname === '/admin')
    return (
      <React.Suspense fallback={<p className="status-bar">Abrindo administração…</p>}>
        <Admin path={path} navigate={navigate} />
      </React.Suspense>
    );
  let page;
  if (pathname === '/') page = <Home navigate={navigate} />;
  else if (pathname === '/buscar')
    page = <EnhancedSearchResults path={path} navigate={navigate} Card={Card} Link={Link} />;
  else if (pathname.startsWith('/imovel/'))
    page = <EnhancedDetail key={path} id={pathname.split('/')[2]} path={path} navigate={navigate} />;
  else if (pathname === '/proprietarios') page = <Owners navigate={navigate} />;
  else if (pathname === '/assinatura') page = <Subscription navigate={navigate} />;
  else if (pathname === '/entrar') page = <Login navigate={navigate} path={path} />;
  else if (pathname === '/anunciar') page = <Listing navigate={navigate} />;
  else if (pathname === '/favoritos')
    page = (
      <Simple title="Favoritos" navigate={navigate}>
        <div className="cards-grid">
          {list
            .filter((s) => likes.includes(s.id))
            .map((stay) => (
              <Card key={stay.id} stay={stay} navigate={navigate} />
            ))}
        </div>
        {!likes.length && <a href="/buscar">Explore os imóveis para salvar seus favoritos.</a>}
      </Simple>
    );
  else if (pathname === '/contato') page = <Contact navigate={navigate} />;
  else if (pathname === '/viagens') page = <Trips key={user?.id} path={path} navigate={navigate} />;
  else if (pathname === '/estadia')
    page = <Trips key={'estadia-' + user?.id} path={path} navigate={navigate} upcoming />;
  else if (pathname === '/privacidade')
    page = (
      <Simple title="Privacidade" navigate={navigate}>
        <p className="intro">
          O servidor armazena dados de cadastro, senha protegida, histórico de atividades e reservas. A
          administração pode consultar e atualizar esses dados. Fotos e informações dos anúncios são
          públicas. As simulações e os favoritos ficam neste navegador. O mapa usa OpenStreetMap.
        </p>
        <p className="intro">
          Guardamos também suas preferências de contato, avisos e avaliações privadas. Em Minhas viagens,
          você pode autorizar ou desativar avisos por e-mail e WhatsApp. Quando configurados, os serviços
          de envio recebem o endereço ou número e a mensagem. O sistema de atendimento integrado pode
          receber nome, e-mail, dados da reserva e saldo. Calendários compartilhados mostram apenas
          períodos indisponíveis.
        </p>
      </Simple>
    );
  else
    page = (
      <Simple title="Sobre o projeto" navigate={navigate}>
        <p className="intro">Demonstração independente de uma experiência de hospedagem.</p>
      </Simple>
    );
  return (
    <>
      <EnhancedSearchBar path={path} navigate={navigate} Link={Link} />
      {page}
      <Footer navigate={navigate} />
    </>
  );
}
createRoot(document.getElementById('root')).render(
  <Store>
    <App />
  </Store>,
);
