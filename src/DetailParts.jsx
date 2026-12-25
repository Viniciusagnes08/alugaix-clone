import React, { useEffect, useRef, useState } from 'react';
import {
  Accessibility,
  AirVent,
  BedDouble,
  CalendarCheck2,
  CalendarX2,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  CookingPot,
  CreditCard,
  DoorOpen,
  Images,
  Laptop,
  PawPrint,
  Bath,
  Tv,
  UsersRound,
  WashingMachine,
  Waves,
  Wifi,
} from 'lucide-react';
import { Modal } from './Store';
import { tr } from './i18n';
import { amenities as known } from './rules';

const PlaceMap = React.lazy(() => import('./PlaceMap'));

export function Gallery({ stay }) {
  const [index, set] = useState(null),
    [shown, setShown] = useState(1),
    touch = useRef(0),
    strip = useRef();
  const photos = stay.photos,
    n = photos.length;
  const step = (by) => set((i) => (i + by + n) % n);
  useEffect(() => {
    if (index === null) return;
    strip.current?.children[index]?.scrollIntoView({ block: 'nearest', inline: 'center' });
    const key = (e) => {
      if (e.key === 'ArrowLeft') step(-1);
      if (e.key === 'ArrowRight') step(1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [index]);
  return (
    <>
    <section id="fotos" className="shots-wrap">
      <div
        className={'shots shots-' + Math.min(n, 5)}
        onScroll={(e) => setShown(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth) + 1)}
      >
        {photos.map((photo, i) => (
          <button key={i} onClick={() => set(i)} aria-label={'Abrir foto ' + (i + 1)}>
            <img src={photo} alt={stay.name + ' · ' + (i + 1)} loading={i ? 'lazy' : 'eager'} />
          </button>
        ))}
      </div>
      {n > 1 && (
        <span className="shots-count" aria-hidden="true">
          {shown} / {n}
        </span>
      )}
      <button className="show-photos" onClick={() => set(0)}>
        <Images size={17} aria-hidden="true" /> {n === 1 ? 'Ampliar foto' : 'Ver ' + n + ' fotos'}
      </button>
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
          {n > 1 && (
            <div className="viewer-strip" ref={strip}>
              {photos.map((photo, i) => (
                <button key={i} aria-label={'Abrir foto ' + (i + 1)} aria-pressed={i === index} onClick={() => set(i)}>
                  <img src={photo} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}
    </section>
      {photos[0].startsWith('/images/') && (
        <p className="shots-note">Fotos ilustrativas de banco de imagens.</p>
      )}
    </>
  );
}

export function SectionNav({ sections }) {
  const [active, setActive] = useState('');
  useEffect(() => {
    const read = () => {
      const passed = sections.filter(([id]) => document.getElementById(id)?.getBoundingClientRect().top < 200);
      setActive(passed.at(-1)?.[0] || '');
    };
    read();
    window.addEventListener('scroll', read, { passive: true });
    return () => window.removeEventListener('scroll', read);
  }, [sections.length]);
  return (
    <nav className="section-nav" aria-label="Seções do imóvel">
      {sections.map(([id, label]) => (
        <a
          key={id}
          href={'#' + id}
          aria-current={active === id ? 'true' : undefined}
          onClick={(e) => {
            e.preventDefault();
            document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
          }}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}

export function Facts({ stay }) {
  return (
    <ul className="facts">
      <li>
        <UsersRound aria-hidden="true" />
        <span>
          <b>{stay.guests}</b> hóspede{stay.guests > 1 ? 's' : ''}
        </span>
      </li>
      <li>
        <DoorOpen aria-hidden="true" />
        <span>
          <b>{stay.rooms}</b> quarto{stay.rooms > 1 ? 's' : ''}
        </span>
      </li>
      <li>
        <BedDouble aria-hidden="true" />
        <span>
          <b>{stay.beds}</b> cama{stay.beds > 1 ? 's' : ''}
        </span>
      </li>
      <li>
        <Bath aria-hidden="true" />
        <span>
          <b>{stay.baths}</b> banheiro{stay.baths > 1 ? 's' : ''}
        </span>
      </li>
    </ul>
  );
}

// Only what the listing itself declares, plus the rules that hold for every booking.
export function Highlights({ stay }) {
  const has = (x) => stay.features.includes(x);
  const rows = [
    has('Piscina') && [Waves, 'Tem piscina', 'Confira o uso e os horários com o anfitrião.'],
    has('Mesa de trabalho') && has('Wi-Fi') && [Laptop, 'Dá para trabalhar daqui', 'Tem Wi-Fi e mesa de trabalho.'],
    has('Aceita pets') && [PawPrint, 'Seu pet pode vir junto', 'O anúncio aceita animais de estimação.'],
    has('Estacionamento') && [Car, 'Tem onde estacionar', 'O anúncio inclui estacionamento.'],
    has('Cozinha equipada') && [CookingPot, 'Cozinha para usar', 'Equipada para preparar as refeições.'],
  ].filter(Boolean);
  const list = [...rows.slice(0, 2), [CalendarX2, 'Dá para mudar de ideia', 'Cancele até o dia da entrada em Minhas viagens.']];
  return (
    <ul className="highlights">
      {list.map(([Icon, title, text]) => (
        <li key={title}>
          <Icon size={26} strokeWidth={1.6} aria-hidden="true" />
          <div>
            <b>{title}</b>
            <span>{text}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

const icons = [Wifi, CookingPot, AirVent, Tv, Car, Waves, PawPrint, WashingMachine, Laptop, Accessibility];
export const amenityIcon = (name) => icons[known.indexOf(name)] || Check;
export function Amenities({ stay, all }) {
  return (
    <ul className="amenity-list">
      {stay.features.map((x) => {
        const Icon = icons[all.indexOf(x)] || Check;
        return (
          <li key={x}>
            <Icon size={22} strokeWidth={1.6} aria-hidden="true" /> {tr(x)}
          </li>
        );
      })}
    </ul>
  );
}

// The map library only loads when the visitor gets near it.
export function Location({ stay }) {
  const box = useRef(),
    [near, setNear] = useState(false);
  useEffect(() => {
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: '400px' });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  const empty = <div className="place-map" />;
  return (
    <div ref={box}>
      {near ? (
        <React.Suspense fallback={empty}>
          <PlaceMap lat={stay.lat} lng={stay.lng} />
        </React.Suspense>
      ) : (
        empty
      )}
    </div>
  );
}

export function GoodToKnow() {
  return (
    <div className="good-to-know">
      <div>
        <Clock3 size={24} strokeWidth={1.6} aria-hidden="true" />
        <h3>Regras da casa</h3>
        <p>Check-in a partir das 15h</p>
        <p>Check-out até as 10h</p>
        <p>Sem festas ou eventos</p>
      </div>
      <div>
        <CalendarX2 size={24} strokeWidth={1.6} aria-hidden="true" />
        <h3>Cancelamento</h3>
        <p>Você cancela em Minhas viagens até o dia da entrada.</p>
        <p>Se já houver pagamento, a equipe confere a devolução.</p>
      </div>
      <div>
        <CreditCard size={24} strokeWidth={1.6} aria-hidden="true" />
        <h3>Pagamento</h3>
        <p>Confirmar a reserva não cobra nada.</p>
        <p>O pagamento é uma etapa separada, na sua conta.</p>
      </div>
    </div>
  );
}

export function Assurances() {
  return (
    <ul className="assurances">
      <li>
        <CalendarCheck2 size={17} aria-hidden="true" /> Reserva confirmada na hora
      </li>
      <li>
        <CreditCard size={17} aria-hidden="true" /> Nada é cobrado ao confirmar
      </li>
      <li>
        <CalendarX2 size={17} aria-hidden="true" /> Cancele até o dia da entrada
      </li>
    </ul>
  );
}
