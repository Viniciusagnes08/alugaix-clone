// House rules and cancellation policy, as travelers read them on the listing, the trip and the terms.
import React from 'react';
import { CalendarX2, Clock3, CreditCard } from 'lucide-react';
import { freeDays, hourText, houseOf, refundSteps } from './policies';
import { addDays } from './rules';
import { br } from './reports';
import './rules.css';

export const policyNames = { flexible: 'Flexível', moderate: 'Moderada', strict: 'Rígida' };
export const policyOf = (stay) => stay.cancellation || 'flexible';
export const freeLine = (policy) =>
  freeDays(policy) === 1 ? 'Devolução total até 1 dia antes da entrada' : `Devolução total até ${freeDays(policy)} dias antes da entrada`;
export const afterLine = {
  flexible: 'No dia da entrada, fica retida só a primeira noite.',
  moderate: 'Depois disso, voltam 50% do valor das noites.',
  strict: 'De 29 a 7 dias antes, voltam 50% do valor das noites. Depois disso, as noites não são devolvidas.',
};
const kept = (keep) =>
  keep === 0 ? 'devolução total' : keep === 'night' ? 'fica retida a primeira noite' : keep === 100 ? 'as noites não são devolvidas' : `voltam ${100 - keep}% do valor das noites`;

// With the dates chosen, each deadline is shown as a day of the calendar.
export function Deadlines({ policy, start, today }) {
  const steps = refundSteps(policy, start).filter((s) => s.until >= today);
  return (
    <ul className="deadlines">
      {steps.map((s, i) => (
        <li key={s.until} className={s.keep === 0 ? 'free' : ''}>
          <b>{i === 0 ? `Até ${br(s.until)}` : `De ${br(addDays(steps[i - 1].until, 1))} a ${br(s.until)}`}</b>
          <span>{kept(s.keep)}</span>
        </li>
      ))}
    </ul>
  );
}

export function arrival(house) {
  return house.until ? `Entrada das ${hourText(house.checkin)} às ${hourText(house.until)}` : `Entrada a partir das ${hourText(house.checkin)}`;
}
export const leaving = (house) => `Saída até as ${hourText(house.checkout)}`;
export function HouseList({ house: source, pets }) {
  const house = houseOf(source);
  const lines = [
    arrival(house),
    leaving(house),
    pets ? 'Aceita pets' : 'Não aceita pets',
    house.smoking ? 'É permitido fumar' : 'Não é permitido fumar',
    house.parties ? 'Festas e eventos são permitidos' : 'Sem festas ou eventos',
    !house.children && 'Não é indicado para crianças',
    house.quiet && `Silêncio a partir das ${hourText(house.quiet)}`,
  ].filter(Boolean);
  return (
    <>
      {lines.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {house.note && <p className="house-note">{house.note}</p>}
    </>
  );
}

export function GoodToKnow({ stay, start, today, withdrawal }) {
  const policy = policyOf(stay);
  return (
    <div className="good-to-know">
      <div>
        <Clock3 size={24} strokeWidth={1.6} aria-hidden="true" />
        <h3>Regras da casa</h3>
        <HouseList house={stay.house} pets={stay.features.includes('Aceita pets')} />
      </div>
      <div>
        <CalendarX2 size={24} strokeWidth={1.6} aria-hidden="true" />
        <h3>Cancelamento: {policyNames[policy]}</h3>
        {start ? (
          <Deadlines policy={policy} start={start} today={today} />
        ) : (
          <>
            <p>{freeLine(policy)}.</p>
            <p>{afterLine[policy]}</p>
          </>
        )}
        <p>A taxa de limpeza sempre volta se você cancelar antes da entrada.</p>
        {withdrawal > 0 && (
          <p>{withdrawal === 1 ? 'Mudou de ideia em até 1 dia depois de reservar? A devolução é total.' : `Mudou de ideia em até ${withdrawal} dias depois de reservar? A devolução é total.`}</p>
        )}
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
