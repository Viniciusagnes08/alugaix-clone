// The price of a stay, line by line: nights, long-stay discount, extra guests, coupon and cleaning.
import React from 'react';
import { money } from './data';

export default function PriceLines({ price, nightly }) {
  const { nights, subtotal, offPercent, off, people, extra, coupon, cleaning } = price;
  const rows = [
    [
      nightly && Math.abs(subtotal - nightly * nights) < 0.005
        ? `${nights === 1 ? '1 noite' : `${nights} noites`} × ${money(nightly)}`
        : nights === 1 ? '1 noite' : `${nights} noites, com os preços de cada dia`,
      money(subtotal),
    ],
    off && [nights >= 28 ? `Desconto de ${offPercent}% por ficar 28 noites ou mais` : `Desconto de ${offPercent}% por ficar 7 noites ou mais`, '−' + money(off), 'less'],
    extra && [people === 1 ? '1 hóspede extra' : `${people} hóspedes extras`, money(extra)],
    coupon && [`Cupom ${coupon.code}`, '−' + money(coupon.value), 'less'],
    cleaning > 0 && ['Limpeza', money(cleaning)],
  ].filter(Boolean);
  return rows.map(([label, value, kind]) => (
    <div key={label} className={kind}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  ));
}

// What the listing offers beyond the nightly price, in short sentences.
export const conditions = (stay) =>
  [
    stay.minNights > 1 && `Estadia mínima de ${stay.minNights} noites`,
    stay.weekly > 0 && `${stay.weekly}% de desconto a partir de 7 noites`,
    stay.monthly > 0 && `${stay.monthly}% de desconto a partir de 28 noites`,
    stay.extra?.fee > 0 && `Acima de ${stay.extra.after === 1 ? '1 hóspede' : `${stay.extra.after} hóspedes`}, ${money(stay.extra.fee)} por pessoa extra a cada noite`,
  ].filter(Boolean);
