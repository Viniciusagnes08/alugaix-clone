import React, { useEffect, useState } from 'react';
import {
  Bell,
  ChevronRight,
  SlidersHorizontal,
  MessageSquare,
  Star,
  KeyRound,
  Check,
} from 'lucide-react';
import { tr } from './i18n';
import { request, Modal } from './Store';
import './messages.css';
export const stamp = (n) =>
  n
    ? new Date(n).toLocaleString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        dateStyle: 'short',
        timeStyle: 'short',
      })
    : '—';
export function useMessages(admin, version) {
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const route = admin ? 'admin/automation' : 'guest-center';
  const seq = React.useRef(0);
  async function load() {
    const n = ++seq.current;
    try {
      const next = await request(route);
      if (n === seq.current) {
        setData(next);
        setError('');
      }
    } catch (e) {
      if (n === seq.current) {
        setData(null);
        setError(e.message);
      }
    }
  }
  useEffect(() => {
    if (version === null) {
      seq.current++;
      setData(null);
      setError('');
    } else load();
  }, [version]);
  async function save(payload) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await request(route, payload);
      await load();
      return result;
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return { data, error, setError, busy, save, load };
}
export function GuestCenter({ messages, list, mine }) {
  const { data, error, setError, save, load, busy } = messages;
  const [panel, open] = useState(()=>new URLSearchParams(location.search).get('preferencias')==='1'?'options':'');
  const close = () => {
    open('');
    setError('');
  };
  if (!data)
    return error ? (
      <p role="alert">
        {error} <button onClick={load}>Recarregar mensagens</button>
      </p>
    ) : null;
  const unread = data.inbox.filter((j) => !j.seen).length;
  const prefs = data.options;
  const inbox = panel === 'inbox';
  return (
    <section className="guest-center">
      <button onClick={() => open('inbox')}>
        <Bell size={17} />
        Avisos {unread > 0 && <strong>{unread}</strong>}
      </button>
      <button onClick={() => open('options')}>
        <SlidersHorizontal size={16} />
        Preferências
      </button>
      {panel && (
        <Modal title={inbox ? 'Avisos' : 'Preferências de contato'} kind="guest-sheet" close={close}>
          {inbox ? (
            <>
              <div className="inbox-head">
                <span>{unread} por ler</span>
                <button disabled={!unread || busy} onClick={() => save({ action: 'seen' })}>
                  <Check size={16} />
                  Marcar como lidas
                </button>
              </div>
              {data.inbox.map((j) => (
                <section key={j.id} className={j.seen ? 'note' : 'note fresh'}>
                  <b>{tr(j.title)}</b>
                  <small>
                    {stamp(j.updated)} ·{' '}
                    {list.find((s) => s.id === mine.find((r) => r.id === j.booking)?.stayId)?.name}
                  </small>
                  <p>{tr(j.body)}</p>
                  <button
                    onClick={() => {
                      close();
                      requestAnimationFrame(() =>
                        document
                          .getElementById('trip-' + j.booking)
                          ?.scrollIntoView({ block: 'center' }),
                      );
                    }}
                  >
                    Ver viagem
                    <ChevronRight size={14} />
                  </button>
                </section>
              ))}
              {!data.inbox.length && <p>As atualizações das suas viagens aparecerão aqui.</p>}
            </>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                if (
                  await save({
                    action: 'preferences',
                    email: f.has('email'),
                    whatsapp: f.has('whatsapp'),
                    phone: f.get('phone'),
                  })
                )
                  close();
              }}
            >
              <p>
                As mensagens de reserva ficam em Minhas viagens. Você pode autorizar também os canais
                abaixo e mudar de ideia a qualquer momento.
              </p>
              <label>
                <input type="checkbox" name="email" defaultChecked={!!prefs.email} />
                Receber avisos por e-mail
              </label>
              <label>
                <input type="checkbox" name="whatsapp" defaultChecked={!!prefs.whatsapp} />
                Receber avisos por WhatsApp
              </label>
              <label className="field">
                WhatsApp com código do país
                <input
                  type="tel"
                  name="phone"
                  defaultValue={prefs.phone || ''}
                  placeholder="+55 45 99999-9999"
                  maxLength="30"
                />
              </label>
              <small>
                Inclui reservas, pagamentos, orientações e pesquisas. Não inclui ofertas promocionais. Imóveis de exemplo não
                enviam mensagens externas. O envio depende da ativação dos canais.
              </small>
              <button className="black-button" disabled={busy}>
                Salvar preferências
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </section>
  );
}
export function TripExtras({ messages, booking }) {
  const { data, error, save, busy, setError } = messages;
  const [panel, open] = useState(''),
    [score, setScore] = useState(0);
  const info = data?.trips.find((t) => t.id === booking);
  const close = () => {
    open('');
    setError('');
  };
  if (!info) return null;
  return (
    <div className="trip-extras">
      {info.guide && (
        <button onClick={() => open('guide')}>
          <KeyRound size={16} />
          Instruções de check-in
        </button>
      )}
      {info.canRate &&
        (info.response ? (
          <span>Você avaliou com {info.response.score}/5</span>
        ) : (
          <button onClick={() => open('survey')}>
            <MessageSquare size={16} />
            Avaliar estadia
          </button>
        ))}
      {panel && (
        <Modal
          title={panel === 'guide' ? 'Orientações da estadia' : 'Como foi sua estadia?'}
          close={close}
          kind="guest-sheet"
        >
          {panel === 'guide' ? (
            <p className="guide-copy">{info.guide}</p>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const comment = new FormData(e.currentTarget).get('comment');
                if (await save({ action: 'rate', booking, score, comment })) close();
              }}
            >
              <p>De 1 a 5, qual foi sua satisfação com a estadia?</p>
              <div className="score-buttons">
                {[1, 2, 3, 4, 5].map((v) => (
                  <button
                    type="button"
                    key={v}
                    aria-label={'Nota ' + v}
                    aria-pressed={score === v}
                    onClick={() => setScore(v)}
                  >
                    <Star size={28} fill={score >= v ? '#efb970' : 'none'} />
                    {v}
                  </button>
                ))}
              </div>
              <label className="field">
                Comentário para a equipe (opcional)
                <textarea
                  name="comment"
                  rows="4"
                  maxLength="1200"
                  placeholder="Conte o que funcionou bem e o que podemos melhorar."
                />
              </label>
              <small>Sua resposta será enviada à administração e não será publicada no anúncio.</small>
              <button className="black-button" disabled={!score || busy}>
                Enviar avaliação
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </div>
  );
}
