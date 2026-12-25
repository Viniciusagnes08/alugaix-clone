import React, { useState, useRef, useEffect } from 'react';
import { useSite, Like, Modal, request } from './Store';
import { loginFor } from './Account';
import BookingCalendar from './BookingCalendar';
import { tr } from './i18n';
import { money } from './data';
import { Approx, CurrencyNote } from './Currency';
import { quote, available, todayISO, addDays } from './rules';
import { readFilters, formatDate, searchURL, saveRequest, readRequests } from './booking';
import {
  ChevronLeft,
  ChevronRight,
  Share2,
  Images,
  Check,
  CalendarDays,
  UsersRound,
  Star,
  MessageCircle,
} from 'lucide-react';
function Gallery({ stay }) {
  const [index, set] = useState(null),
    touch = useRef(0);
  const photos = stay.photos,
    n = photos.length;
  function step(by) {
    set((i) => (i + by + n) % n);
  }
  useEffect(() => {
    if (index === null) return;
    const key = (e) => {
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [index]);
  return (
    <>
      <div className={'gallery count-' + Math.min(n, 5)}>
        {photos.slice(0, 5).map((photo, i) => (
          <button
            key={i}
            className={i === 0 ? 'gallery-main' : ''}
            onClick={() => set(i)}
            aria-label={'Abrir foto ' + (i + 1)}
          >
            <img src={photo} alt={stay.name + ' · ' + (i + 1)} />
          </button>
        ))}
        <button className="show-photos" onClick={() => set(0)}>
          <Images size={17} /> {n === 1 ? 'Ampliar foto' : 'Ver ' + n + ' fotos'}
        </button>
      </div>
      {index !== null && (
        <Modal title={index + 1 + ' / ' + n} close={() => set(null)} kind="viewer">
          <div
            className="frame"
            onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              const dx = e.changedTouches[0].clientX - touch.current;
              if (Math.abs(dx) > 45) step(dx < 0 ? 1 : -1);
            }}
          >
            <img src={photos[index]} alt={stay.name} />
            {n > 1 && (
              <>
                <button aria-label="Anterior" onClick={() => step(-1)}>
                  <ChevronLeft />
                </button>
                <button aria-label="Próxima" onClick={() => step(1)}>
                  <ChevronRight />
                </button>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
function Total({ price, stay }) {
  if (!price) return null;
  return (
    <div className="bill">
      <div>
        <span>
          {price.nights} {price.nights === 1 ? 'noite' : 'noites'}
          {price.subtotal === stay.price * price.nights
            ? ' × ' + money(stay.price)
            : ' · tarifas do período'}
        </span>
        {money(price.subtotal)}
      </div>
      {price.cleaning > 0 && (
        <div>
          Limpeza<span>{money(price.cleaning)}</span>
        </div>
      )}
      <div>
        <b>Total</b>
        <b>{money(price.total)}</b>
      </div>
      <div className="bill-approx">
        <Approx value={price.total} />
      </div>
      <CurrencyNote />
    </div>
  );
}
export default function Detail({ id, path, navigate }) {
  const { user, list, ranges, mine, refresh } = useSite();
  const stay = list.find((s) => s.id === Number(id));
  const initial = readFilters(path);
  const [start, setStart] = useState(initial.start),
    [end, setEnd] = useState(initial.end);
  const [guests, setGuests] = useState(Math.max(1, initial.guests));
  const [panel, setPanel] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [copied, setCopied] = useState(false);
  const book = useRef();
  useEffect(() => {
    if (stay && new URLSearchParams(location.search).has('revisar')) {
      book.current?.scrollIntoView({ block: 'center' });
      if (user && valid && !saved) setPanel('review');
    }
  }, []);
  if (!stay)
    return (
      <main className="container simple-page">
        <h1>Imóvel não encontrado</h1>
        <a href="/buscar">Voltar à busca</a>
      </main>
    );
  const price = quote(stay, start, end);
  const saved = mine.find(
    (r) => r.stayId === stay.id && !r.cancelled && r.start === start && r.end === end,
  );
  const simulated = readRequests().some(
    (r) => r.stayId === stay.id && r.start === start && r.end === end,
  );
  const free =
    !stay.paused && price && end <= addDays(todayISO(), 730) && available(stay.id, start, end, ranges);
  const valid = free && guests <= stay.guests;
  const href = '/imovel/' + stay.id + searchURL({ ...initial, start, end, guests }).slice(7);
  const close = () => setPanel('');
  const open = (mode) => {
    setPanel(mode);
    setError('');
  };
  const cta = saved
    ? 'Ver minha reserva'
    : stay.paused
      ? 'Buscar outras estadias'
      : !free
        ? 'Escolher datas'
        : guests > stay.guests
          ? 'Ajustar hóspedes'
          : 'Revisar reserva';
  const proceed = () =>
    saved
      ? navigate('/viagens')
      : stay.paused
        ? navigate('/buscar')
        : !free
          ? open('in')
          : !valid
            ? open('people')
            : open('review');
  async function reserve() {
    if (!user) return navigate(loginFor(href + '&revisar=1'));
    setBusy(true);
    try {
      const row = await request('bookings', { stayId: stay.id, start, end, guests, total: price.total });
      await refresh();
      navigate('/viagens?nova=' + row.id);
    } catch (e) {
      setError(e.message);
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  function simulate() {
    if (!valid) return setError('Revise as datas e os hóspedes.');
    if (simulated) return navigate('/viagens');
    try {
      const row = saveRequest({ stayId: stay.id, start, end, guests, total: price.total });
      navigate('/viagens?nova=' + row.id);
    } catch (e) {
      setError(e.message);
    }
  }
  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.origin + href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      open('share');
    }
  };
  return (
    <main className="container detail">
      {stay.review ? (
        <p role="status" className="notice-bar">
          <b>Anúncio em análise.</b> Só você e a equipe veem esta página. Assim que for aprovado, ele aparece nas
          buscas e passa a receber reservas.
        </p>
      ) : stay.paused ? (
        <p role="status" className="notice-bar">Anúncio pausado para novas reservas. Reservas existentes continuam válidas.</p>
      ) : null}
      <div className="detail-head">
        <div>
          <h1>{stay.name}</h1>
          <div className="detail-meta">
            {stay.reviews ? (
              <span className="meta-rating">
                <Star size={15} fill="currentColor" aria-hidden="true" />
                {stay.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                <u>{stay.reviews} {stay.reviews === 1 ? 'avaliação' : 'avaliações'}</u>
              </span>
            ) : (
              <span className="meta-new">Novo no Vemora</span>
            )}
            <span>
              {stay.area}, {stay.city}
            </span>
            {stay.demo && <span className="pill">Imóvel de exemplo</span>}
          </div>
        </div>
        <div>
          <button className="share" onClick={share} aria-label="Compartilhar">
            {copied ? <Check /> : <Share2 />}
            <span>{copied ? 'Link copiado' : 'Compartilhar'}</span>
          </button>
          <Like id={stay.id} />
        </div>
      </div>
      {stay.photos.length > 1 && <Gallery stay={stay} />}
      <div className="detail-columns">
        <article className="detail-body">
          {stay.photos.length === 1 && <Gallery stay={stay} />}
          <div className="features">
            {[
              [stay.guests, 'hóspede'],
              [stay.rooms, 'quarto'],
              [stay.beds, 'cama'],
              [stay.baths, 'banheiro'],
            ].map(([n, label]) => (
              <span key={label}>
                {n} {label}
                {n > 1 ? 's' : ''}
              </span>
            ))}
          </div>
          <hr />
          <h2>O espaço</h2>
          <p className="description">
            {stay.description ||
              'Um espaço confortável e funcional para viver bons dias em ' +
                stay.city +
                '. Ambientes claros, mobiliário prático e o essencial para uma estadia tranquila.'}
          </p>
          {!!stay.features.length && (
            <>
              <hr />
              <h2>O que este lugar oferece</h2>
              <div className="amenities">
                {stay.features.map((x) => (
                  <span key={x}>
                    <Check size={17} /> {tr(x)}
                  </span>
                ))}
              </div>
            </>
          )}
          <hr />
          <h2>A região</h2>
          <p>
            {stay.area} · {stay.city}. A localização no mapa é aproximada.
          </p>
          <hr />
          <h2>Avaliações</h2>
          {stay.reviews ? (
            <div className="review-summary">
              <b>
                <Star size={26} fill="currentColor" aria-hidden="true" />
                {stay.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
              </b>
              <p>
                {stay.demo
                  ? 'Nota ilustrativa deste imóvel de exemplo.'
                  : 'Média de ' + stay.reviews + (stay.reviews === 1 ? ' avaliação' : ' avaliações') +
                    ' de hóspedes que concluíram a estadia pelo Vemora Host.'}
              </p>
            </div>
          ) : (
            <p>Ainda sem avaliações. Só quem conclui a estadia pelo Vemora Host pode avaliar.</p>
          )}
          <hr />
          <h2>Regras da casa</h2>
          <div className="rules">
            <span>Check-in a partir das 15h</span>
            <span>Check-out até as 10h</span>
            <span>Sem festas ou eventos</span>
          </div>
        </article>
        <aside ref={book} className="booking" id="estadia">
          <div className="booking-price">
            <b>{money(stay.price)}</b> / noite <Approx value={stay.price} />
          </div>
          <div className="booking-dates">
            {['in', 'out'].map((key, i) => (
              <button key={key} onClick={() => open(key)}>
                <b>CHECK-{i ? 'OUT' : 'IN'}</b>
                <span>{formatDate(i ? end : start, 'Adicionar')}</span>
              </button>
            ))}
          </div>
          <button className="guest-select" onClick={() => open('people')}>
            <b>HÓSPEDES</b>
            <span>
              {guests} hóspede{guests > 1 ? 's' : ''}
              <i>⌄</i>
            </span>
          </button>
          {saved ? (
            <p>Você já reservou este período.</p>
          ) : price && !free ? (
            <p role="alert">Período indisponível. Escolha outras datas.</p>
          ) : guests > stay.guests ? (
            <p role="alert">Máximo de {stay.guests} hóspedes.</p>
          ) : (
            <Total price={price} stay={stay} />
          )}
          <button className="black-button booking-button" onClick={proceed}>
            {cta}
          </button>
          {valid && !saved && (
            <button className="plain" onClick={simulate}>
              {simulated ? 'Ver simulação salva' : 'Salvar simulação'}
            </button>
          )}
          {error && panel !== 'review' && <p role="alert">{error}</p>}
          {stay.canChat && !stay.mine && (
            <button
              className="ghost-button wide chat-host"
              onClick={() => {
                const chat = '/viajante?aba=mensagens&imovel=' + stay.id;
                navigate(user ? chat : loginFor(chat));
              }}
            >
              <MessageCircle size={17} aria-hidden="true" /> Falar com o anfitrião
            </button>
          )}
          <small>
            {stay.demo
              ? 'Anúncio de exemplo. A reserva só vale neste sistema.'
              : 'Confirme para garantir as datas na Vemora Host.'}{' '}
            Pagamento separado da confirmação.
          </small>
        </aside>
      </div>
      <div className="mobile-book">
        <div>
          <b>{money(price?.total ?? stay.price)}</b> <Approx value={price?.total ?? stay.price} />
          <small>
            {price
              ? 'Total · ' + price.nights + (price.nights === 1 ? ' noite' : ' noites')
              : 'Por noite'}
          </small>
        </div>
        <button className="black-button" onClick={proceed}>
          {cta}
        </button>
      </div>
      {['in', 'out'].includes(panel) && (
        <BookingCalendar
          stay={stay}
          checkout={panel === 'out'}
          start={start}
          end={end}
          onChange={(a, b) => {
            setStart(a);
            setEnd(b);
          }}
          onClose={close}
        />
      )}
      {panel === 'people' && (
        <Modal title="Hóspedes" close={close}>
          <div className="guest-row">
            <span>Até {stay.guests} pessoas</span>
            <div className="stepper">
              <button
                disabled={guests <= 1}
                onClick={() => setGuests(guests - 1)}
                aria-label="Menos hóspedes"
              >
                −
              </button>
              {guests}
              <button
                disabled={guests >= stay.guests}
                onClick={() => setGuests(guests + 1)}
                aria-label="Mais hóspedes"
              >
                +
              </button>
            </div>
          </div>
          <button className="popover-done" disabled={guests > stay.guests} onClick={close}>
            Concluir
          </button>
        </Modal>
      )}
      {panel === 'share' && (
        <Modal title="Compartilhar" close={close}>
          <input readOnly value={location.origin + href} onFocus={(e) => e.target.select()} />
        </Modal>
      )}
      {panel === 'review' && (
        <Modal title="Revise sua reserva" close={close} kind="review">
          <div className="mine">
            <img src={stay.image} alt="" />
            <b>{stay.name}</b>
          </div>
          <button className="summary-edit" onClick={() => open('in')}>
            <CalendarDays />
            {formatDate(start)} a {formatDate(end)}
            <u>Editar</u>
          </button>
          <button className="summary-edit" onClick={() => open('people')}>
            <UsersRound />
            {guests} hóspede{guests > 1 ? 's' : ''}
            <u>Editar</u>
          </button>
          <Total stay={stay} price={price} />
          <p>
            {stay.demo ? 'Imóvel fictício. A confirmação bloqueia as datas apenas neste sistema. ' : ''}A
            confirmação não debita nenhum valor. Quando disponível, pague por Pix na próxima etapa. A confirmação depende da conferência do extrato. Você pode
            cancelar em Minhas viagens até o dia da entrada.
          </p>
          {(error || !valid) && (
            <p role="alert">{error || 'Essas datas ficaram indisponíveis. Edite o período.'}</p>
          )}
          <button className="black-button" disabled={busy || !valid} onClick={reserve}>
            {busy ? 'Confirmando…' : user ? 'Confirmar reserva' : 'Entrar para reservar'}
          </button>
          <button disabled={busy || !valid} className="plain" onClick={simulate}>
            {simulated ? 'Ver simulação salva' : 'Salvar simulação'}
          </button>
        </Modal>
      )}
    </main>
  );
}
