import { GuestCenter, TripExtras, useMessages } from './GuestCenter';
import { GuestBill, useFinance } from './Payments';
import React, { useState } from 'react';
import { useSite, request, Modal } from './Store';
import { readRequests, removeRequest, nightsBetween, todayISO } from './booking';
import { money } from './data';
const full = (s) => new Date(s + 'T12:00:00').toLocaleDateString('pt-BR');
export default function Trips({ path, navigate, upcoming = false }) {
  const { user, mine, refresh, list } = useSite();
  const [sim, setSim] = useState(readRequests),
    [selected, setSelected] = useState(null),
    [error, setError] = useState('');
  const { data: finance, error: financeError, load } = useFinance(false, mine);
  const messages = useMessages(false, user ? mine : null);
  const created = new URLSearchParams(path.split('?')[1]).get('nova');
  const rows = upcoming
    ? mine
        .filter((r) => !r.cancelled && !r.departure && r.end >= todayISO())
        .sort((a, b) => a.start.localeCompare(b.start))
    : [...mine, ...sim.map((row) => ({ ...row, local: true }))];
  async function cancel() {
    try {
      if (selected.local) {
        removeRequest(selected.id);
        setSim(readRequests());
      } else {
        await request('bookings/' + selected.id + '/cancel', {});
        await refresh();
      }
      setSelected(null);
      navigate('/viagens');
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <main className="container simple-page trips-page">
      <h1>{upcoming ? 'Área do hóspede' : 'Minhas viagens'}</h1>
      {user && !upcoming && <GuestCenter messages={messages} list={list} mine={mine} />}
      {upcoming && (
        <p>
          Estadias atuais e próximas · <a href="/viagens">Ver histórico e simulações</a>
        </p>
      )}
      {!user && <a href="/entrar?voltar=/viagens">Entre para ver suas reservas</a>}
      {created && rows.some((r) => r.id === created && !r.cancelled) && (
        <p className="trip-success" role="status">
          {sim.some((r) => r.id === created)
            ? 'Simulação salva neste navegador.'
            : 'Reserva confirmada no Nó Stay. Nenhuma cobrança realizada.'}
        </p>
      )}
      {financeError && <button onClick={load}>Recarregar pagamentos</button>}
      <div className="trips-list">
        {rows.map((r) => {
          const stay = list.find((s) => s.id === r.stayId);
          if (!stay) return null;
          const nights = nightsBetween(r.start, r.end);
          return (
            <article id={'trip-' + r.id} key={r.id} className="trip-card">
              <img src={stay.image} alt="" />
              <div>
                <span className="eyebrow">
                  {r.local
                    ? 'Simulação neste navegador'
                    : r.cancelled
                      ? 'Cancelada'
                      : r.departure || r.end <= todayISO()
                        ? 'Concluída'
                        : 'Confirmada'}
                  {stay.demo ? ' · Imóvel de exemplo' : ''}
                </span>
                <h2>{stay.name}</h2>
                <p>
                  {full(r.start)} a {full(r.end)} · {nights} noite{nights > 1 ? 's' : ''} · {r.guests}{' '}
                  hóspede{r.guests > 1 ? 's' : ''}
                </p>
                {upcoming && (
                  <p>
                    Entrada às 15h · Saída até as 10h
                    <br />
                    {stay.area}, {stay.city}
                  </p>
                )}
                <strong>{money(r.total ?? stay.price * nights)}</strong>
                {!r.local && (
                  <GuestBill
                    account={finance?.accounts.find((a) => a.id === r.id)}
                    stay={stay}
                    load={load}
                  />
                )}
                {!r.local && <TripExtras booking={r.id} messages={messages} />}
                <div className="trip-actions">
                  <button
                    onClick={() =>
                      navigate(
                        '/imovel/' +
                          stay.id +
                          (r.cancelled || r.start < todayISO()
                            ? ''
                            : '?entrada=' + r.start + '&saida=' + r.end + '&hospedes=' + r.guests),
                      )
                    }
                  >
                    Ver imóvel
                  </button>
                  {(r.local || (!r.cancelled && !r.arrival && r.start >= todayISO())) && (
                    <button
                      onClick={() => {
                        setSelected(r);
                        setError('');
                      }}
                    >
                      {r.local ? 'Excluir simulação' : 'Cancelar reserva'}
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {!rows.length && (
        <div className="empty-state">
          <h2>Planeje a próxima viagem</h2>
          <a className="black-button" href="/buscar">
            Buscar estadias
          </a>
        </div>
      )}
      {selected && (
        <Modal
          title={selected.local ? 'Excluir esta simulação?' : 'Cancelar esta reserva?'}
          close={() => setSelected(null)}
        >
          <p>
            {full(selected.start)} a {full(selected.end)} ·{' '}
            {selected.local
              ? 'A simulação será removida deste navegador.'
              : 'As noites serão liberadas. Se já houver pagamento, a administração deverá conferir o estorno.'}
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="sheet-actions">
            <button className="plain" onClick={() => setSelected(null)}>
              Manter
            </button>
            <button className="black-button" onClick={cancel}>
              {selected.local ? 'Confirmar exclusão' : 'Confirmar cancelamento'}
            </button>
          </div>
        </Modal>
      )}
    </main>
  );
}
