import React, { useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { useMessages } from './GuestCenter';
import './preferences.css';

// What each person receives, and where. The same form serves Minha conta and the traveler dashboard.
export function ContactForm({ data, save, busy, error, done }) {
  const { options: o, reach = {} } = data;
  const [email, setEmail] = useState(!!o.email),
    [whatsapp, setWhatsapp] = useState(!!o.whatsapp),
    [offersEmail, setOffersEmail] = useState(!!o.offers_email),
    [offersWhatsapp, setOffersWhatsapp] = useState(!!o.offers_whatsapp),
    [phone, setPhone] = useState(o.phone || ''),
    [saved, setSaved] = useState(false);
  const pick = (set) => (e) => {
    set(e.target.checked);
    setSaved(false);
  };
  return (
    <form
      className="prefs"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await save({ action: 'preferences', email, whatsapp, offersEmail, offersWhatsapp, phone })) {
          setSaved(true);
          done?.();
        }
      }}
    >
      <fieldset>
        <legend>Avisos de reserva</legend>
        <p>Confirmação, pagamento, check-in e mensagens. Chegam no idioma em que você usa o site.</p>
        <label className="prefs-line">
          <input type="checkbox" checked={email} onChange={pick(setEmail)} />
          <span>Por e-mail</span>
        </label>
        <label className="prefs-line">
          <input type="checkbox" checked={whatsapp} onChange={pick(setWhatsapp)} />
          <span>Por WhatsApp</span>
        </label>
        {whatsapp && (
          <label className="prefs-phone">
            WhatsApp com código do país
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => {
                setPhone(e.target.value);
                setSaved(false);
              }}
              autoComplete="tel"
              placeholder="+55 45 99999-9999"
              maxLength={30}
            />
          </label>
        )}
      </fieldset>
      <fieldset>
        <legend>Novidades e ofertas</legend>
        <p>No máximo duas por semana. Você sai quando quiser, por aqui ou pela própria mensagem.</p>
        <label className="prefs-line">
          <input type="checkbox" checked={email && offersEmail} disabled={!email} onChange={pick(setOffersEmail)} />
          <span>Por e-mail</span>
        </label>
        <label className="prefs-line">
          <input type="checkbox" checked={whatsapp && offersWhatsapp} disabled={!whatsapp} onChange={pick(setOffersWhatsapp)} />
          <span>Por WhatsApp</span>
        </label>
      </fieldset>
      <p className="prefs-note">
        E-mails de segurança, como a troca de senha, chegam sempre.
        {!reach.email && !reach.whatsapp ? ' O envio ainda não está ativo. Sua escolha já fica guardada.' : ''}
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="prefs-end">
        <button className="accent-button" disabled={busy}>
          {busy ? 'Salvando…' : 'Salvar preferências'}
        </button>
        {saved && !busy && <span role="status">Preferências salvas</span>}
      </div>
    </form>
  );
}

export function ContactPreferences() {
  const { data, error, save, busy, load } = useMessages(false, 1);
  if (!data)
    return error ? (
      <p role="alert">
        {error} <button onClick={load}>Recarregar</button>
      </p>
    ) : (
      <p className="muted">Carregando…</p>
    );
  return <ContactForm data={data} save={save} busy={busy} error={error} />;
}

// Shown right after booking, which is when people most want to follow what happens.
export function WhatsAppInvite() {
  const { data, error, save, busy } = useMessages(false, 1);
  const [asked, setAsked] = useState(false);
  if (!data?.reach.whatsapp || (data.options.whatsapp && !asked)) return null;
  if (asked)
    return (
      <p className="wa-invite ok" role="status">
        <MessageCircle size={20} aria-hidden="true" /> Combinado. Os avisos desta reserva vão chegar no seu WhatsApp.
      </p>
    );
  const { options: o } = data;
  return (
    <form
      className="wa-invite"
      onSubmit={async (e) => {
        e.preventDefault();
        const phone = new FormData(e.currentTarget).get('phone');
        if (await save({ action: 'preferences', email: !!o.email, whatsapp: true, offersEmail: !!o.offers_email, offersWhatsapp: false, phone })) setAsked(true);
      }}
    >
      <b>
        <MessageCircle size={18} aria-hidden="true" /> Quer acompanhar pelo WhatsApp?
      </b>
      <span>Enviamos a confirmação, o lembrete de pagamento e o check-in. Responda PARAR quando quiser sair.</span>
      <label>
        WhatsApp com código do país
        <input name="phone" type="tel" required defaultValue={o.phone || ''} placeholder="+55 45 99999-9999" maxLength={30} autoComplete="tel" />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy}>{busy ? 'Salvando…' : 'Receber no WhatsApp'}</button>
    </form>
  );
}
