import React, { useState, useRef, useEffect } from 'react';
import { useSite, Like, Modal, request } from './Store';
import { loginFor } from './Account';
import BookingCalendar from './BookingCalendar';
import { money } from './data';
import { Approx, CurrencyNote } from './Currency';
import { amenities, quote, available, addDays, minStay } from './rules';
import PriceLines, { conditions } from './PriceLines';
import { placeName, todayAt } from './places';
import { readFilters, formatDate, searchURL, saveRequest, readRequests } from './booking';
import { ArrowLeft, Share2, Check, CalendarDays, UsersRound, Star, MessageCircle } from 'lucide-react';
import { Gallery, SectionNav, Facts, Highlights, Amenities, Location, Assurances } from './DetailParts';
import { GoodToKnow, policyNames, policyOf } from './HouseRules';
import { forgetCoupon, saveCoupon, savedCoupon } from './coupon';
function Total({ price, stay }) {
  if (!price) return null;
  return (
    <div className="bill">
      <PriceLines price={price} nightly={stay.price} />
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
function Coupon({ stay, start, end, guests, coupon, setCoupon }) {
  const [open, setOpen] = useState(false),
    [error, setError] = useState('');
  const code = coupon?.code,
    key = [stay.id, start, end, guests, code].join();
  useEffect(() => {
    if (!code || coupon.key === key) return;
    let live = true;
    const query = new URLSearchParams({ code, stay: stay.id, start, end, guests });
    request('coupons/check?' + query)
      .then(({ price }) => {
        if (!live) return;
        setError('');
        setCoupon({ code: price.coupon.code, key: [stay.id, start, end, guests, price.coupon.code].join(), price });
      })
      .catch((e) => {
        if (!live) return;
        setError(e.message);
        setCoupon({ code, key, price: null });
      });
    return () => {
      live = false;
    };
  }, [key]);
  const drop = () => {
    forgetCoupon();
    setCoupon(null);
    setError('');
    setOpen(false);
  };
  if (coupon?.price && coupon.key === key)
    return (
      <button type="button" className="coupon-link" onClick={drop}>
        Remover cupom {code}
      </button>
    );
  if (!open && !error)
    return (
      <button type="button" className="coupon-link" onClick={() => setOpen(true)}>
        Tenho um cupom
      </button>
    );
  return (
    <form
      className="coupon-form"
      onSubmit={(e) => {
        e.preventDefault();
        const next = String(new FormData(e.currentTarget).get('code')).trim().toUpperCase();
        if (!next) return drop();
        saveCoupon(next);
        setError('');
        setCoupon({ code: next });
      }}
    >
      <label>
        <span>Código do cupom</span>
        <input key={code} name="code" maxLength={20} autoComplete="off" autoCapitalize="characters" spellCheck="false" defaultValue={code} autoFocus={open} />
      </label>
      <button>Aplicar</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
export default function Detail({ id, path, navigate, Card }) {
  const { user, list, ranges, mine, refresh, rules, terms } = useSite();
  const stay = list.find((s) => s.id === Number(id));
  const initial = readFilters(path);
  const [start, setStart] = useState(initial.start),
    [end, setEnd] = useState(initial.end);
  const [guests, setGuests] = useState(Math.max(1, initial.guests));
  const [panel, setPanel] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [copied, setCopied] = useState(false);
  const [coupon, setCoupon] = useState(() => (savedCoupon() ? { code: savedCoupon() } : null));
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
  const plain = quote(stay, start, end, { guests }),
    price = coupon?.price && coupon.key === [stay.id, start, end, guests, coupon.code].join() ? coupon.price : plain,
    short = !!plain && plain.nights < minStay(stay),
    today = todayAt(stay);
  const saved = mine.find(
    (r) => r.stayId === stay.id && !r.cancelled && r.start === start && r.end === end,
  );
  const simulated = readRequests().some(
    (r) => r.stayId === stay.id && r.start === start && r.end === end,
  );
  const free =
    !stay.paused && price && end <= addDays(today, 730) && available(stay.id, start, end, ranges, today);
  const valid = free && !short && guests <= stay.guests;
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
        : short
          ? 'Mudar datas'
        : guests > stay.guests
          ? 'Ajustar hóspedes'
          : 'Revisar reserva';
  const proceed = () =>
    saved
      ? navigate('/viagens')
      : stay.paused
        ? navigate('/buscar')
        : !free || short
          ? open('in')
          : !valid
            ? open('people')
            : open('review');
  async function reserve() {
    if (!user) return navigate(loginFor(href + '&revisar=1'));
    setBusy(true);
    try {
      const row = await request('bookings', { stayId: stay.id, start, end, guests, total: price.total, terms, coupon: price.coupon?.code });
      forgetCoupon();
      await refresh();
      navigate('/pagar/' + row.id + '?nova=1');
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
  const sections = [
    ['fotos', 'Fotos'],
    ['espaco', 'O espaço'],
    ...(stay.features.length ? [['comodidades', 'Comodidades']] : []),
    ...(stay.paused ? [] : [['datas', 'Datas']]),
    ['local', 'Localização'],
    ['avaliacoes', 'Avaliações'],
    ['saber', 'Regras'],
  ];
  const others = list
    .filter((s) => s.id !== stay.id && !s.paused && !s.review)
    .sort((x, y) => (y.city === stay.city) - (x.city === stay.city) || Math.abs(x.price - stay.price) - Math.abs(y.price - stay.price))
    .slice(0, 4);
  const sameCity = others.length > 0 && others.every((s) => s.city === stay.city);
  const chat = '/viajante?aba=mensagens&imovel=' + stay.id;
  const talk = () => navigate(user ? chat : loginFor(chat));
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
      <button className="back-link" onClick={() => navigate(searchURL({ ...initial, city: stay.city, start, end }))}>
        <ArrowLeft size={16} aria-hidden="true" /> Estadias em {stay.city}
      </button>
      <div className="detail-head">
        <div>
          <h1>{stay.name}</h1>
          <div className="detail-meta">
            {stay.reviews ? (
              <span className="meta-rating">
                <Star size={15} fill="currentColor" aria-hidden="true" />
                {stay.rating.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                <a href="#avaliacoes">{stay.reviews} {stay.reviews === 1 ? 'avaliação' : 'avaliações'}</a>
              </span>
            ) : (
              <span className="meta-new">Novo no Vemora</span>
            )}
            <span>{placeName(stay)}</span>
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
      <div className={'detail-columns ' + (stay.photos.length === 1 ? 'one-photo' : '')}>
        <article className="detail-body">
          {stay.photos.length === 1 && <Gallery stay={stay} />}
          <Facts stay={stay} />
          <SectionNav sections={sections} />
          <section id="espaco">
            <h2>O espaço</h2>
            <p className="description">
              {stay.description ||
                'Um espaço confortável e funcional para viver bons dias em ' +
                  stay.city +
                  '. Ambientes claros, mobiliário prático e o essencial para uma estadia tranquila.'}
            </p>
            <Highlights stay={stay} />
            {stay.canChat && !stay.mine && (
              <div className="ask-host">
                <div>
                  <b>Ficou com alguma dúvida?</b>
                  <span>Converse com o anfitrião antes de reservar.</span>
                </div>
                <button className="ghost-button" onClick={talk}>
                  <MessageCircle size={17} aria-hidden="true" /> Falar com o anfitrião
                </button>
              </div>
            )}
          </section>
          {!!stay.features.length && (
            <section id="comodidades">
              <h2>O que este lugar oferece</h2>
              <Amenities stay={stay} all={amenities} />
            </section>
          )}
          {!stay.paused && (
            <section id="datas">
              <h2>{!price ? 'Escolha suas datas' : price.nights === 1 ? `Uma noite em ${stay.city}` : `${price.nights} noites em ${stay.city}`}</h2>
              <p className="section-lead">
                {price ? formatDate(start) + ' a ' + formatDate(end) : 'O valor de cada noite aparece no próprio dia.'}
              </p>
              {conditions(stay).length > 0 && (
                <ul className="price-terms">
                  {conditions(stay).map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              )}
              <BookingCalendar
                inline
                key={start + end}
                stay={stay}
                guests={guests}
                start={start}
                end={end}
                onChange={(a, b) => {
                  setStart(a);
                  setEnd(b);
                }}
              />
            </section>
          )}
          <section id="local">
            <h2>Onde você vai ficar</h2>
            <p className="section-lead">{placeName(stay)}</p>
            <Location stay={stay} />
            <p className="map-hint">O círculo mostra a área aproximada, para proteger o endereço do anfitrião.</p>
          </section>
          <section id="avaliacoes">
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
          </section>
          <section id="saber">
            <h2>Antes de reservar</h2>
            <GoodToKnow stay={stay} start={price ? start : ''} today={today} withdrawal={rules.withdrawal} />
          </section>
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
          ) : short ? (
            <p role="alert">A estadia mínima aqui é de {minStay(stay)} noites.</p>
          ) : (
            <>
              <Total price={price} stay={stay} />
              {price && <Coupon {...{ stay, start, end, guests, coupon, setCoupon }} />}
            </>
          )}
          <button className="black-button booking-button" onClick={proceed}>
            {cta}
          </button>
          {error && panel !== 'review' && <p role="alert">{error}</p>}
          {!stay.paused && <Assurances stay={stay} />}
          {stay.demo && <small>Anúncio de exemplo. A reserva só vale neste sistema.</small>}
        </aside>
      </div>
      {Card && others.length > 0 && (
        <section className="more-stays">
          <h2>{sameCity ? 'Mais estadias em ' + stay.city : 'Outras estadias para comparar'}</h2>
          <div className="cards-grid">
            {others.map((s) => (
              <Card
                key={s.id}
                stay={s}
                navigate={navigate}
                query={searchURL({ features: [], start, end, guests }).slice(7)}
                price={quote(s, start, end, { guests })}
              />
            ))}
          </div>
        </section>
      )}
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
          guests={guests}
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
            confirmação não debita nenhum valor. O pagamento fica para a próxima etapa.
          </p>
          <p className="agree">
            Ao confirmar, você aceita os{' '}
            <a href="/termos" target="_blank">
              Termos de uso
            </a>
            , as regras da casa e a política de cancelamento {policyNames[policyOf(stay)]}.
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
