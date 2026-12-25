import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Modal, useSite } from './Store';
import { addDays, available, minStay, rate, quote } from './rules';
import { todayAt, visitorToday } from './places';
import { formatDate } from './booking';
import { money } from './data';
const monthOf = (s) => new Date(s.slice(0, 7) + '-01T12:00:00');
const shift = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1, 12);
export default function BookingCalendar({ start, end, onChange, onClose, stay, guests = 1, checkout = false, inline = false }) {
  const { ranges } = useSite(),
    // A listing follows the date of its own place; the general search follows the visitor's.
    today = stay ? todayAt(stay) : visitorToday(),
    limit = addDays(today, 730);
  const [month, setMonth] = useState(() => monthOf(start >= today && start < limit ? start : today));
  const usable =
    start >= today &&
    start < limit &&
    (!stay || available(stay.id, start, addDays(start, 1), ranges, today));
  const [a, setA] = useState(usable ? start : ''),
    [b, setB] = useState(!usable || checkout || end > limit ? '' : end);
  const [picking, setPicking] = useState(!!a && !b);
  const invalid = !!(a && (!b || (stay && !available(stay.id, a, b, ranges, today))));
  const least = stay ? minStay(stay) : 1;
  const price = stay && quote(stay, a, b, { guests });
  const choose = (s) => {
    if (!picking || s <= a) {
      setA(s);
      setB('');
      setPicking(true);
    } else {
      setB(s);
      setPicking(false);
      // On the listing page the choice goes straight to the booking box.
      if (inline && available(stay.id, a, s, ranges, today)) onChange(a, s);
    }
  };
  function renderMonth(m) {
    const title = m.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    const blanks = (m.getDay() + 6) % 7,
      count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    return (
      <section className="calendar" key={title}>
        <div className="month-name">{title[0].toUpperCase() + title.slice(1)}</div>
        <div className="calendar-grid">
          {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d) => (
            <span className="weekday" key={d}>
              {d}
            </span>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={i} />
          ))}
          {Array.from({ length: count }, (_, i) => {
            const d = new Date(m.getFullYear(), m.getMonth(), i + 1, 12);
            const iso = [
              d.getFullYear(),
              String(d.getMonth() + 1).padStart(2, '0'),
              String(i + 1).padStart(2, '0'),
            ].join('-');
            const out = picking && iso > a;
            const taken = stay && !available(stay.id, iso, addDays(iso, 1), ranges, today);
            const soon = out && iso < addDays(a, least);
            const blocked =
              soon ||
              iso < today ||
              iso > limit ||
              (!out && iso === limit) ||
              (out ? stay && !available(stay.id, a, iso, ranges, today) : taken);
            const selected = iso === a || iso === b;
            const nightly = stay && rate(stay, iso);
            return (
              <button
                data-date={iso}
                key={iso}
                disabled={!!blocked}
                aria-pressed={selected}
                aria-label={d.toLocaleDateString('pt-BR', { dateStyle: 'full' })}
                className={[
                  selected ? 'selected' : '',
                  a && b && iso > a && iso < b ? 'between' : '',
                  blocked ? 'blocked' : '',
                  nightly < stay?.price ? 'deal' : '',
                ].join(' ')}
                onClick={() => choose(iso)}
              >
                {i + 1}
                {stay && (
                  <small>
                    {blocked
                      ? '—'
                      : taken || iso === limit
                        ? 'Saída'
                        : nightly.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}
                  </small>
                )}
              </button>
            );
          })}
        </div>
      </section>
    );
  }
  const clear = () => {
    setA('');
    setB('');
    setPicking(false);
    if (inline) onChange('', '');
  };
  const body = (
    <>
      <div className="cal-body">
        <button
          className="prev"
          aria-label="Mês anterior"
          disabled={month <= monthOf(today)}
          onClick={() => setMonth(shift(month, -1))}
        >
          <ChevronLeft />
        </button>
        <button
          className="next"
          aria-label="Próximo mês"
          disabled={month >= monthOf(limit)}
          onClick={() => setMonth(shift(month, 1))}
        >
          <ChevronRight />
        </button>
        <div className="months">{[month, shift(month, 1)].map(renderMonth)}</div>
      </div>
      {stay && (
        <p className="legend">
          Diárias em R$ · <span>Oferta</span> · <s>Indisponível</s>
        </p>
      )}
      {least > 1 && picking && <p className="least-nights">Escolha a saída a partir de {formatDate(addDays(a, least))}. A estadia mínima é de {least} noites.</p>}
    </>
  );
  if (inline)
    return (
      <div className="inline-dates">
        {body}
        {invalid && b && <p role="alert">O período contém noites indisponíveis. Escolha novas datas.</p>}
        {a && (
          <button className="plain" onClick={clear}>
            Limpar datas
          </button>
        )}
      </div>
    );
  return (
    <Modal title={picking ? 'Escolha o check-out' : 'Datas da estadia'} close={onClose} kind="dates">
      <div className="date-summary">
        {a ? formatDate(a) : 'Check-in'} — {b ? formatDate(b) : 'Check-out'}
        {price && (
          <b>
            {price.nights} noite{price.nights > 1 ? 's' : ''} · {money(price.total)}
          </b>
        )}
      </div>
      {body}
      {invalid && b && <p role="alert">O período contém noites indisponíveis. Escolha novas datas.</p>}
      <div className="sheet-actions">
        <button
          className="plain"
          onClick={clear}
        >
          Limpar datas
        </button>
        <button
          disabled={invalid}
          className="black-button"
          onClick={() => {
            onChange(a, b);
            onClose();
          }}
        >
          Aplicar datas
        </button>
      </div>
    </Modal>
  );
}
