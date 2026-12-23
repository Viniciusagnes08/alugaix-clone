import React, { useState } from 'react';
import BookingCalendar from './BookingCalendar';
import { available, formatDate, nightsBetween, readFilters, readRequests, saveRequest } from './booking';
import { money, stays } from './data';

export default function EnhancedDetail({ id, path, navigate }) {
  const stay = stays.find(row => row.id === Number(id));
  const initial = readFilters(path);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [guests, setGuests] = useState(Math.min(stay?.guests || 1, Math.max(1, initial.guests || 1)));
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [guestOpen, setGuestOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [error, setError] = useState('');
  if (!stay) return <main className="container simple-page"><h1>Imóvel não encontrado</h1><button className="black-button" onClick={() => navigate('/buscar')}>Voltar à busca</button></main>;

  const photos = [stay.image, ...stays.filter(row => row.id !== stay.id).slice(0, 4).map(row => row.image)];
  const nights = nightsBetween(start, end);
  const isAvailable = nights > 0 && available(stay.id, start, end, readRequests());
  const save = () => {
    if (!isAvailable) { setError('Escolha um período disponível para continuar.'); setCalendarOpen(true); return; }
    try {
      const row = saveRequest({ stayId: stay.id, start, end, guests });
      navigate(`/viagens?nova=${row.id}`);
    } catch (cause) { setError(cause.message); setCalendarOpen(true); }
  };
  return <main className="container detail">
    <h1>{stay.name}</h1><div className="detail-meta">{stay.area}, {stay.city}, Paraná · ★ {stay.rating.toFixed(1)} ({stay.reviews} avaliações)</div>
    <div className="gallery">{photos.map((photo, i) => <button key={photo} className={i === 0 ? 'gallery-main' : ''} onClick={() => setGalleryOpen(true)} aria-label={`Abrir foto ${i + 1}`}><img src={photo} alt={`Ambiente ${i + 1}`}/></button>)}<button className="show-photos" onClick={() => setGalleryOpen(true)}>▦ Mostrar todas as fotos</button></div>
    <div className="detail-columns"><article className="detail-body">
      <div className="features"><span>{stay.guests} hóspedes</span><span>{stay.rooms} quarto{stay.rooms > 1 ? 's' : ''}</span><span>{stay.beds} cama{stay.beds > 1 ? 's' : ''}</span><span>{stay.baths} banheiro</span></div>
      <p>Um espaço confortável e funcional para viver bons dias em {stay.city}. A localização permite explorar a cidade com facilidade e voltar para um ambiente preparado para descansar.</p>
      <hr/><h2>O espaço</h2><p>Ambientes claros, mobiliário prático e o essencial para uma estadia tranquila. Este anúncio demonstra como as informações do imóvel aparecem no protótipo.</p>
      <hr/><h2>O que este lugar oferece</h2><div className="amenities">{['Wi-Fi', 'Cozinha equipada', 'Ar-condicionado', 'TV', 'Roupa de cama', 'Mesa de trabalho', 'Estacionamento', 'Máquina de lavar'].map(item => <span key={item}>✓ {item}</span>)}</div>
      <hr/><h2>A região</h2><p>{stay.area} é uma boa base para explorar {stay.city} e arredores. A localização indicada no mapa é aproximada.</p>
      <hr/><h2>Regras da casa</h2><div className="rules"><span>Check-in a partir das 15:00</span><span>Check-out até as 10:00</span><span>Sem festas ou eventos</span></div>
    </article>
      <aside className="booking" id="estadia"><div className="booking-price"><b>{money(stay.price)}</b><span> noite</span></div><p className="booking-lede">Escolha as datas</p>
        <div className="booking-dates"><button onClick={() => { setCalendarOpen(!calendarOpen); setGuestOpen(false); }} aria-expanded={calendarOpen}><b>CHECK-IN</b><span>{formatDate(start, 'Adicionar')}</span></button><button onClick={() => { setCalendarOpen(!calendarOpen); setGuestOpen(false); }} aria-expanded={calendarOpen}><b>CHECK-OUT</b><span>{formatDate(end, 'Adicionar')}</span></button></div>
        <button className="guest-select" onClick={() => { setGuestOpen(!guestOpen); setCalendarOpen(false); }} aria-expanded={guestOpen}><b>HÓSPEDES</b><span>{guests} hóspede{guests > 1 ? 's' : ''} <i>⌄</i></span></button>
        {calendarOpen && <BookingCalendar className="booking-calendar" start={start} end={end} stayId={stay.id} requests={readRequests()} onChange={(newStart, newEnd) => { setStart(newStart); setEnd(newEnd); setError(''); }} onClose={() => setCalendarOpen(false)}/>}
        {guestOpen && <div className="popover booking-guest-pop" role="dialog" aria-label="Quem vai?"><strong>Hóspedes</strong><div className="guest-row"><span>Adultos e crianças</span><div className="stepper"><button disabled={guests <= 1} onClick={() => setGuests(guests - 1)} aria-label="Menos hóspedes">−</button><span role="status">{guests}</span><button disabled={guests >= stay.guests} onClick={() => setGuests(guests + 1)} aria-label="Mais hóspedes">+</button></div></div><small>Este imóvel acomoda até {stay.guests} pessoas.</small><button className="popover-done" onClick={() => setGuestOpen(false)}>Concluir</button></div>}
        {error && <p role="alert" className="booking-error">{error}</p>}
        <button className="black-button booking-button" disabled={!isAvailable} onClick={save}>{isAvailable ? 'Salvar simulação' : 'Escolha datas disponíveis'}</button>
        {nights > 0 && <><div className="price-total"><span>{money(stay.price)} × {nights} noite{nights > 1 ? 's' : ''}</span><b>{money(stay.price * nights)}</b></div>{!isAvailable && <p className="booking-error">Este período contém datas indisponíveis nesta simulação.</p>}</>}
        <small>Disponibilidade e preços demonstrativos. Nenhuma reserva ou cobrança real será feita.</small>
      </aside>
    </div>
    {galleryOpen && <div className="modal-backdrop" onClick={() => setGalleryOpen(false)}><div className="gallery-modal" role="dialog" aria-label="Galeria de fotos" onClick={event => event.stopPropagation()}><button onClick={() => setGalleryOpen(false)} aria-label="Fechar">×</button>{photos.map((photo, i) => <img key={i} src={photo} alt={`Ambiente ${i + 1}`}/>)}</div></div>}
  </main>;
}
