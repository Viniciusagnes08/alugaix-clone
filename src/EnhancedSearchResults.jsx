import React from 'react';
import { filterStays, formatDate, readFilters, readRequests } from './booking';
import { stays } from './data';

export default function EnhancedSearchResults({ path, navigate, Card, MapPanel, Link }) {
  const filters = readFilters(path);
  const filtered = filterStays(stays, filters, readRequests());
  const query = path.includes('?') ? path.slice(path.indexOf('?')) : '';
  const hasFilters = Boolean(filters.city || filters.query || filters.start || filters.guests);
  return <main className="results"><div className="result-content">
    <div className="results-topline"><h1>Encontre sua estadia</h1>{hasFilters && <Link to="/buscar" navigate={navigate}>Limpar filtros</Link>}</div>
    <p className="result-count">{filtered.length} {filtered.length === 1 ? 'imóvel disponível' : 'imóveis disponíveis'}{filters.city && ` em ${filters.city}`}</p>
    {hasFilters && <div className="filter-summary">{filters.city && <span>{filters.city}</span>}{filters.query && <span>“{filters.query}”</span>}{filters.start && <span>{formatDate(filters.start)} – {formatDate(filters.end)}</span>}{filters.guests > 0 && <span>{filters.guests} hóspede{filters.guests > 1 ? 's' : ''}</span>}</div>}
    {filters.start && <p className="demo-note">Disponibilidade demonstrativa para o período selecionado.</p>}
    {filtered.length ? <div className="cards-grid results-grid">{filtered.map(stay => <Card key={stay.id} stay={stay} navigate={navigate} query={query}/>)}</div> : <div className="empty-state"><h2>Nenhum imóvel encontrado</h2><p>Tente outra cidade, período, termo ou número de hóspedes.</p><Link to="/buscar" navigate={navigate} className="black-button">Limpar filtros</Link></div>}
  </div><MapPanel items={filtered}/></main>;
}
