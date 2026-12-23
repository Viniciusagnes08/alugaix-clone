import React, { useEffect, useState } from 'react';
import BookingCalendar from './BookingCalendar';
import { formatDate, readFilters } from './booking';

export default function EnhancedSearchBar({ path, navigate, Link }) {
  const [filters, setFilters] = useState(() => readFilters(path));
  const [open, setOpen] = useState('');
  const [menu, setMenu] = useState(false);
  const [mobileSearch, setMobileSearch] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setFilters(readFilters(path)); setOpen(''); setMobileSearch(false); setError(''); }, [path]);
  useEffect(() => {
    const onKey = event => { if (event.key === 'Escape') { setOpen(''); setMenu(false); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const set = (key, value) => setFilters(previous => ({ ...previous, [key]: value }));
  const submit = () => {
    if (filters.start && !filters.end) { setError('Escolha também a data de saída.'); setOpen('date'); return; }
    const params = new URLSearchParams();
    if (filters.city) params.set('cidade', filters.city);
    if (filters.query.trim()) params.set('q', filters.query.trim());
    if (filters.start) params.set('entrada', filters.start);
    if (filters.end) params.set('saida', filters.end);
    if (filters.guests) params.set('hospedes', String(filters.guests));
    setOpen('');
    setMobileSearch(false);
    navigate(`/buscar${params.size ? `?${params}` : ''}`);
  };
  const toggle = name => { setOpen(open === name ? '' : name); setError(''); setMenu(false); };
  const summary = [filters.city || filters.query || 'Para onde você vai?', filters.start ? `${formatDate(filters.start)}${filters.end ? ` – ${formatDate(filters.end)}` : ''}` : 'Qualquer data', filters.guests ? `${filters.guests} hóspede${filters.guests > 1 ? 's' : ''}` : 'Hóspedes'];
  return <>
    <header className="site-header">
      <div className="header-inner">
        <Link to="/" navigate={navigate} className="logo" aria-label="Nó Stay, página inicial"><span className="logo-mark">N<span>◢</span></span>ó<span className="logo-dot">.</span>stay</Link>
        <button className="mobile-search-trigger" onClick={() => setMobileSearch(!mobileSearch)} aria-expanded={mobileSearch}><span className="mobile-search-icon">⌕</span><span className="mobile-search-copy"><strong>{summary[0]}</strong><small>{summary[1]} · {summary[2]}</small></span></button>
        <div className={`search-wrap ${mobileSearch ? 'mobile-open' : ''}`}>
          <div className="search-shell" role="search" aria-label="Buscar estadias">
            <button className="search-field place" onClick={() => toggle('city')} aria-expanded={open === 'city'}><b>Onde</b><span>{filters.city || filters.query || 'Cidade ou imóvel'}</span></button>
            <button className="search-field" onClick={() => toggle('date')} aria-expanded={open === 'date'}><b>Check-in</b><span>{formatDate(filters.start)}</span></button>
            <button className="search-field" onClick={() => toggle('date')} aria-expanded={open === 'date'}><b>Check-out</b><span>{formatDate(filters.end)}</span></button>
            <button className="search-field guests" onClick={() => toggle('guests')} aria-expanded={open === 'guests'}><b>Hóspedes</b><span>{filters.guests ? `${filters.guests} hóspede${filters.guests > 1 ? 's' : ''}` : 'Quantos?'}</span></button>
            <button className="search-go" aria-label="Buscar" onClick={submit}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="10.7" cy="10.7" r="6.7"/><path d="m16 16 5 5"/></svg></button>
          </div>
          {open === 'city' && <div className="popover city-pop" role="dialog" aria-label="Para onde?"><strong>Para onde?</strong><input autoFocus value={filters.query} onChange={event => set('query', event.target.value)} onKeyDown={event => { if (event.key === 'Enter') submit(); }} placeholder="Cidade, bairro ou imóvel" aria-label="Cidade, bairro ou imóvel"/><div className="city-options">{['Todas as cidades', 'Toledo', 'Itaipulândia'].map(value => <button key={value} onClick={() => { set('city', value === 'Todas as cidades' ? '' : value); setOpen(''); }}>{value}<small>{value === 'Todas as cidades' ? 'Ver todos os imóveis' : 'Paraná'}</small></button>)}</div>{filters.query && <button className="text-clear" onClick={() => set('query', '')}>Limpar texto</button>}</div>}
          {open === 'date' && <BookingCalendar start={filters.start} end={filters.end} onChange={(start, end) => { setFilters(previous => ({ ...previous, start, end })); setError(''); }} onClose={() => setOpen('')}/>}
          {open === 'guests' && <div className="popover guest-pop" role="dialog" aria-label="Quem vai?"><strong>Quem vai?</strong><div className="guest-row"><div>Hóspedes<small>Adultos e crianças</small></div><div className="stepper"><button disabled={!filters.guests} onClick={() => set('guests', Math.max(0, filters.guests - 1))} aria-label="Menos hóspedes">−</button><span role="status">{filters.guests}</span><button disabled={filters.guests >= 16} onClick={() => set('guests', Math.min(16, filters.guests + 1))} aria-label="Mais hóspedes">+</button></div></div><button className="popover-done" onClick={() => setOpen('')}>Concluir</button></div>}
          {error && <div className="search-error" role="alert">{error}</div>}
        </div>
        <div className="account-actions"><div className="menu-area"><button className="account-pill" onClick={() => { setMenu(!menu); setOpen(''); }} aria-label="Menu" aria-expanded={menu}><span>≡</span><span className="avatar">●</span></button>{menu && <nav className="menu-pop"><Link to="/buscar" navigate={navigate}>Buscar estadias</Link><Link to="/viagens" navigate={navigate}>Minhas viagens</Link><Link to="/assinatura" navigate={navigate}>Moradia por assinatura</Link><Link to="/proprietarios" navigate={navigate}>Para proprietários</Link></nav>}</div><Link to="/entrar" navigate={navigate} className="login-link">Entrar</Link></div>
      </div>
    </header>
    {open && <button className="dismiss-layer" aria-label="Fechar filtros" onClick={() => setOpen('')}/>}
  </>;
}
