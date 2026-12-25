import React from 'react';
import { Coins } from 'lucide-react';
import { useSite } from './Store';
import { br } from './reports';

const names = { BRL: 'Real (R$)', USD: 'Dólar (US$)', EUR: 'Euro (€)' };
const euro = /^(AD|AT|BE|CY|DE|EE|ES|FI|FR|GR|HR|IE|IT|LT|LU|LV|MC|MT|NL|PT|SI|SK|SM|VA)$/;
export function preferredCurrency() {
  try {
    const saved = localStorage.getItem('vemora-currency');
    if (names[saved]) return saved;
  } catch {}
  const [language, region] = (navigator.language || '').split('-');
  if (region === 'BR' || (language === 'pt' && !region)) return 'BRL';
  return euro.test(region || (language === 'es' ? '' : language.toUpperCase())) ? 'EUR' : 'USD';
}

const format = (value, currency) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency, maximumFractionDigits: 0 }).format(value);

// The price in the visitor's currency, always marked as approximate.
export function Approx({ value }) {
  const { exchange, currency } = useSite();
  if (!exchange?.[currency]) return null;
  return <span className="approx">≈ {format(value * exchange[currency], currency)}</span>;
}

export function CurrencyNote() {
  const { exchange, currency } = useSite();
  if (!exchange?.[currency]) return null;
  return <p className="currency-note">A cobrança é em reais. O valor com ≈ é aproximado, pela cotação de {br(exchange.date)}.</p>;
}

export function CurrencyPicker() {
  const { exchange, currency, setCurrency } = useSite();
  if (!exchange) return null;
  return (
    <label className="lang-picker">
      <Coins size={17} aria-hidden="true" />
      <select aria-label="Moeda de referência" value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {Object.entries(names).map(([code, name]) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
