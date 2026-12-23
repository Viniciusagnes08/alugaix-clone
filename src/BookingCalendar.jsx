import React, { useState } from 'react';
import { addDays, available, formatDate, todayISO } from './booking';

const currentMonth = () => new Date(new Date().getFullYear(), new Date().getMonth(), 1);
const monthIndex = date => date.getFullYear() * 12 + date.getMonth();

export default function BookingCalendar({ start, end, onChange, onClose, stayId, requests = [], className = '' }) {
  const [month, setMonth] = useState(() => start ? new Date(`${start.slice(0, 7)}-01T12:00:00`) : currentMonth());
  const [message, setMessage] = useState('');
  const today = todayISO();
  const choose = iso => {
    setMessage('');
    if (!start || end || iso <= start) {
      onChange(iso, '');
      return;
    }
    if (stayId && !available(stayId, start, iso, requests, today)) {
      setMessage('Escolha um período de até 30 noites sem datas ocupadas.');
      return;
    }
    onChange(start, iso);
    onClose?.();
  };
  const months = [month, new Date(month.getFullYear(), month.getMonth() + 1, 1)];
  return <div className={`popover date-pop ${className}`} role="dialog" aria-label="Quando?">
    <div className="pop-title"><strong>Quando?</strong><div><button onClick={() => { onChange('', ''); setMessage(''); }}>Limpar</button><button onClick={onClose}>OK</button></div></div>
    <p className="date-hint">{start ? end ? `${formatDate(start)} a ${formatDate(end)}` : 'Agora escolha a data de saída' : 'Escolha a data de entrada'}{stayId ? ' · disponibilidade demonstrativa' : ''}</p>
    <div className="calendar-nav"><button disabled={monthIndex(month) <= monthIndex(currentMonth())} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mês anterior">‹</button><button disabled={monthIndex(month) >= monthIndex(currentMonth()) + 11} onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Próximo mês">›</button></div>
    <div className="months">{months.map((m, index) => <Month key={index} month={m} start={start} end={end} stayId={stayId} requests={requests} today={today} choose={choose}/>)}</div>
    {message && <p role="alert" className="calendar-error">{message}</p>}
  </div>;
}

function Month({ month, start, end, stayId, requests, today, choose }) {
  const y = month.getFullYear(), m = month.getMonth();
  const count = new Date(y, m + 1, 0).getDate();
  const blanks = (new Date(y, m, 1).getDay() + 6) % 7;
  const title = month.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return <div className="calendar"><div className="month-name">{title.charAt(0).toUpperCase() + title.slice(1)}</div><div className="calendar-grid">
    {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((day, i) => <span className="weekday" key={i}>{day}</span>)}
    {Array.from({ length: blanks }, (_, i) => <span key={`blank-${i}`}/>)}
    {Array.from({ length: count }, (_, i) => {
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
      const pickingEnd = start && !end && iso > start;
      const blocked = stayId && (pickingEnd ? !available(stayId, start, iso, requests, today) : !available(stayId, iso, addDays(iso, 1), requests, today));
      const disabled = iso < today || blocked;
      return <button key={iso} disabled={disabled} title={disabled && iso >= today ? 'Data indisponível nesta simulação' : undefined} aria-label={new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { dateStyle: 'full' })} className={`${iso === start || iso === end ? 'selected' : ''} ${start && end && iso > start && iso < end ? 'between' : ''} ${blocked ? 'blocked' : ''}`} onClick={() => choose(iso)}>{i + 1}</button>;
    })}
  </div></div>;
}
