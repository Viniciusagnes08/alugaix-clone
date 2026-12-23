import React, { useState } from 'react';
import { formatDate, nightsBetween, readRequests, removeRequest } from './booking';
import { money, stays } from './data';

export default function Trips({ path, navigate }) {
  const [rows, setRows] = useState(readRequests);
  const created = new URLSearchParams(path.split('?')[1] || '').get('nova');
  const remove = id => { removeRequest(id); setRows(readRequests()); };
  return <main className="container simple-page trips-page">
    <h1>Minhas viagens</h1>
    <p className="intro">Suas simulações ficam salvas neste navegador. Elas não são reservas reais.</p>
    {created && rows.some(row => row.id === created) && <p className="trip-success" role="status">Simulação salva. Você pode voltar para consultá-la aqui.</p>}
    {rows.length ? <div className="trips-list">{rows.map(row => { const stay = stays.find(item => item.id === row.stayId); if (!stay) return null; const nights = nightsBetween(row.start, row.end); return <article className="trip-card" key={row.id}><img src={stay.image} alt=""/><div><span className="eyebrow">Simulação</span><h2>{stay.name}</h2><p>{formatDate(row.start)} a {formatDate(row.end)} · {nights} noite{nights > 1 ? 's' : ''} · {row.guests} hóspede{row.guests > 1 ? 's' : ''}</p><strong>{money(stay.price * nights)}</strong><div className="trip-actions"><button onClick={() => navigate(`/imovel/${stay.id}?entrada=${row.start}&saida=${row.end}&hospedes=${row.guests}`)}>Ver imóvel</button><button onClick={() => remove(row.id)}>Excluir simulação</button></div></div></article>; })}</div> : <div className="empty-state"><h2>Ainda não há viagens simuladas</h2><p>Escolha um imóvel e datas para salvar sua primeira simulação.</p><button className="black-button" onClick={() => navigate('/buscar')}>Buscar estadias</button></div>}
  </main>;
}
