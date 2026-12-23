import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { stays, money } from './data';
import EnhancedSearchBar from './EnhancedSearchBar';
import EnhancedSearchResults from './EnhancedSearchResults';
import EnhancedDetail from './EnhancedDetail';
import Trips from './Trips';
import './style.css';

function usePath() {
  const [path, setPath] = useState(window.location.pathname + window.location.search);
  useEffect(() => { const fn = () => setPath(window.location.pathname + window.location.search); window.addEventListener('popstate', fn); return () => window.removeEventListener('popstate', fn); }, []);
  const navigate = (to) => { window.history.pushState({}, '', to); setPath(to); window.scrollTo(0, 0); };
  return [path, navigate];
}

function Link({ to, navigate, children, className = '', ...props }) {
  return <a href={to} className={className} onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) { e.preventDefault(); navigate(to); } }} {...props}>{children}</a>;
}

function Card({ stay, navigate, query = '' }) {
  return <Link to={`/imovel/${stay.id}${query}`} navigate={navigate} className="stay-card">
    <img src={stay.image} alt={stay.name} loading="lazy"/>
    <div className="card-line"><strong>{stay.name}</strong><span>★ {stay.rating.toFixed(1)}</span></div>
    <p>{stay.area}, {stay.city} · {stay.guests} hóspedes · {stay.rooms} quarto{stay.rooms > 1 ? 's' : ''}</p>
    <p><b>{money(stay.price)}</b> noite</p>
  </Link>;
}
function Footer({ navigate }) { return <footer className="footer"><div className="footer-main"><div className="foot-brand"><Link to="/" navigate={navigate} className="logo">N<span className="logo-dot">ó</span>.stay</Link><p>Estadias selecionadas para aproveitar cada destino com tranquilidade.</p></div><nav><strong>Estadias</strong><Link to="/buscar" navigate={navigate}>Buscar imóveis</Link><Link to="/assinatura" navigate={navigate}>Moradia por assinatura</Link><Link to="/viagens" navigate={navigate}>Minhas viagens</Link><Link to="/estadia" navigate={navigate}>Área do hóspede</Link></nav><nav><strong>Proprietários</strong><Link to="/proprietarios" navigate={navigate}>Conheça a gestão</Link><Link to="/contato" navigate={navigate}>Fale com a equipe</Link></nav><nav><strong>Nó Stay</strong><Link to="/sobre" navigate={navigate}>Sobre o projeto</Link><Link to="/privacidade" navigate={navigate}>Privacidade</Link></nav></div><div className="footer-bottom">Nó Stay · protótipo demonstrativo de hospedagem.</div></footer>; }

function Home({ navigate }) { return <main className="container home"><section className="hero"><h1>Estadias bem pensadas, do <br/>check-in ao check-out.</h1><p>Encontre um lugar acolhedor, com acesso simples e todo o cuidado para aproveitar sua viagem.</p><div className="city-chips"><Link to="/buscar?cidade=Itaipulândia" navigate={navigate}>Itaipulândia</Link><Link to="/buscar?cidade=Toledo" navigate={navigate}>Toledo</Link></div></section><div className="section-heading"><h2>Imóveis em destaque</h2><Link to="/buscar" navigate={navigate}>Ver todos</Link></div><div className="cards-grid">{stays.map(stay=><Card key={stay.id} stay={stay} navigate={navigate}/>)}</div><section className="owner-cta"><div><h2>Tem um imóvel? A gente cuida dele.</h2><p>Do anúncio à limpeza, com uma gestão clara para você acompanhar cada resultado.</p></div><Link to="/proprietarios" navigate={navigate} className="black-button">Conhecer a gestão</Link></section></main>; }

function MapPanel({ items }) { const mapRef = React.useRef(null), elRef = React.useRef(null); useEffect(() => { if (!elRef.current || mapRef.current) return; const map = L.map(elRef.current, { scrollWheelZoom:false }).setView([-24.73,-53.75], items.some(s=>s.city==='Itaipulândia') ? 8 : 12); L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:18,attribution:'© OpenStreetMap'}).addTo(map); mapRef.current=map; return()=>{map.remove(); mapRef.current=null;}; },[]); useEffect(()=>{ if (!mapRef.current) return; const layer=L.layerGroup().addTo(mapRef.current); items.forEach(s=>L.marker([s.lat,s.lng],{icon:L.divIcon({className:'price-pin',html:`<span>${money(s.price)}</span>`,iconSize:[84,32]})}).addTo(layer).bindPopup(s.name)); if(items.length) mapRef.current.setView([items[0].lat,items[0].lng],items.some(s=>s.city==='Itaipulândia') ? 9 : 12); return()=>layer.remove(); },[items]); return <aside className="map-panel"><div ref={elRef} className="map" role="region" aria-label="Mapa aproximado dos imóveis"/><div className="map-note">Localização aproximada · endereço após a reserva</div></aside>; }

function Owners({ navigate }) { return <main className="container simple-page owners"><h1>Seu imóvel bem cuidado,<br/> e rendendo.</h1><p className="intro">Acompanhamos o anúncio, os hóspedes, a limpeza e a manutenção para você ter mais tranquilidade.</p><div className="service-grid">{[['Anúncio e preço','Apresentação do imóvel e valores alinhados à demanda.'],['Hóspedes do começo ao fim','Orientações de acesso e apoio durante a estadia.'],['Limpeza e manutenção','Rotina de cuidados entre uma estadia e outra.'],['Transparência','Informações organizadas para acompanhar o desempenho.']].map(([title,text])=><div key={title}><h2>{title}</h2><p>{text}</p></div>)}</div><div className="owner-actions"><Link to="/contato" navigate={navigate} className="black-button">Falar com a equipe</Link><Link to="/entrar" navigate={navigate}>Já sou proprietário: entrar no portal</Link></div></main>; }

function Subscription({ navigate }) { return <main className="container simple-page subscription"><span className="eyebrow">Novo</span><h1>Moradia por assinatura</h1><p className="intro">Apartamentos prontos para morar por mais tempo. Escolha seu espaço, as datas e envie uma consulta para a equipe.</p><div className="steps"><span><b>1.</b> Escolha o imóvel</span><span><b>2.</b> Veja as datas livres</span><span><b>3.</b> Envie sua consulta</span></div><div className="section-heading"><h2>Encontre seu próximo lugar</h2></div><div className="cards-grid">{stays.slice(0,4).map(s=><Card stay={s} key={s.id} navigate={navigate}/>)}</div></main>; }

function Simple({ title, navigate, children }) { return <main className="container simple-page utility"><h1>{title}</h1>{children||<><p className="intro">Esta área faz parte da demonstração visual. Acesse as estadias para explorar os fluxos disponíveis.</p><Link to="/buscar" navigate={navigate} className="black-button">Buscar estadias</Link></>}</main>; }

function Login({ navigate }) { const [email,setEmail]=useState(''),[submitted,setSubmitted]=useState(false); return <Simple title="Entrar" navigate={navigate}><div className="login-card"><h2>Bem-vindo de volta</h2><p>A autenticação não está conectada nesta demonstração.</p><form onSubmit={e=>{e.preventDefault();setSubmitted(true)}}><label>E-mail<input type="email" required placeholder="seu@email.com" value={email} onChange={e=>setEmail(e.target.value)}/></label><button className="black-button">Continuar</button></form>{submitted&&<p className="form-msg">Demonstração: nenhum link foi enviado.</p>}</div></Simple>; }

function Contact({ navigate }) { return <Simple title="Fale com a equipe" navigate={navigate}><div className="login-card"><h2>Contato demonstrativo</h2><p>Este projeto ainda não possui uma equipe ou canal de atendimento conectado.</p><Link to="/proprietarios" navigate={navigate} className="black-button">Voltar para gestão</Link></div></Simple>; }

function App() {
  const [path, navigate] = usePath();
  const pathname = path.split('?')[0];
  useEffect(() => { document.title = `${pathname === '/' ? 'Estadias para se sentir em casa' : pathname === '/buscar' ? 'Buscar estadias' : pathname === '/proprietarios' ? 'Para proprietários' : pathname === '/assinatura' ? 'Moradia por assinatura' : 'Nó Stay'} · Nó Stay`; }, [pathname]);
  let page;
  if (pathname === '/') page = <Home navigate={navigate}/>;
  else if (pathname === '/buscar') page = <EnhancedSearchResults path={path} navigate={navigate} Card={Card} MapPanel={MapPanel} Link={Link}/>;
  else if (pathname.startsWith('/imovel/')) page = <EnhancedDetail key={pathname} id={pathname.split('/')[2]} path={path} navigate={navigate}/>;
  else if (pathname === '/proprietarios') page = <Owners navigate={navigate}/>;
  else if (pathname === '/assinatura') page = <Subscription navigate={navigate}/>;
  else if (pathname === '/entrar') page = <Login navigate={navigate}/>;
  else if (pathname === '/contato') page = <Contact navigate={navigate}/>;
  else if (pathname === '/viagens') page = <Trips path={path} navigate={navigate}/>;
  else if (pathname === '/estadia') page = <Simple title="Área do hóspede" navigate={navigate}/>;
  else if (pathname === '/privacidade') page = <Simple title="Privacidade" navigate={navigate}><p className="intro">Este protótipo não coleta nem envia dados de reservas.</p></Simple>;
  else page = <Simple title="Sobre o projeto" navigate={navigate}><p className="intro">Demonstração independente de uma experiência de hospedagem.</p></Simple>;
  return <><EnhancedSearchBar path={path} navigate={navigate} Link={Link}/>{page}<Footer navigate={navigate}/></>;
}
createRoot(document.getElementById('root')).render(<App/>);

