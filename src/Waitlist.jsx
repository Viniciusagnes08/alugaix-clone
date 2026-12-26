import React, { useMemo, useState } from 'react';
import { BellRing } from 'lucide-react';
import { request } from './Store';
import { lang } from './i18n';
import { countries, countryName } from './places';
import './growth.css';

export default function Waitlist({ city = '', country = '', samples = false }) {
  const [done, setDone] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const options = useMemo(() => countries.map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], lang)), []);
  return (
    <section className="waitlist">
      <div>
        <BellRing size={26} strokeWidth={1.7} aria-hidden="true" />
        <h2>{city ? `Ainda não há anfitrião em ${city}` : 'Não achou o seu destino?'}</h2>
        <p>
          {samples && city && <span>Os anúncios acima são exemplos. </span>}
          <span>Deixe seu e-mail e avisamos uma única vez, quando a primeira estadia da cidade for publicada.</span>
        </p>
      </div>
      {done ? (
        <p className="waitlist-done" role="status">
          Combinado! Avisaremos quando houver uma estadia em {done}.
        </p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const f = Object.fromEntries(new FormData(e.currentTarget));
            setBusy(true);
            setError('');
            try {
              await request('waitlist', { ...f, consent: f.consent === 'on', lang });
              setDone(f.city);
            } catch (err) {
              setError(err.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Cidade
            <input name="city" required minLength={2} maxLength={80} defaultValue={city} autoComplete="off" />
          </label>
          <label>
            <span>País</span>
            <select name="country" required defaultValue={country || (lang === 'pt' ? 'BR' : '')}>
              <option value="" disabled>
                Escolha o país
              </option>
              {options.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="wide">
            E-mail
            <input name="email" type="email" required maxLength={254} autoComplete="email" />
          </label>
          <input className="waitlist-trap" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" />
          <label className="waitlist-agree wide">
            <input name="consent" type="checkbox" required />
            <span>Aceito receber este aviso por e-mail. O endereço é apagado depois do envio ou em um ano.</span>
          </label>
          {error && (
            <p role="alert" className="wide">
              {error}
            </p>
          )}
          <button className="accent-button" disabled={busy}>
            Quero ser avisado
          </button>
        </form>
      )}
    </section>
  );
}
