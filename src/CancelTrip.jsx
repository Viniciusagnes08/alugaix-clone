// Before cancelling, the traveler sees exactly how much comes back and why.
import React, { useEffect, useState } from 'react';
import { Modal, request } from './Store';
import { cash } from './Payments';
import { policyNames } from './HouseRules';
import { br } from './reports';

const why = (look) => {
  const policy = policyNames[look.policy];
  return {
    withdrawal: 'Você ainda está no prazo para mudar de ideia, então a devolução é total.',
    free: `Pela política ${policy}, a devolução ainda é total.`,
    night: `Pela política ${policy}, no dia da entrada fica retida a primeira noite.`,
    half: `Pela política ${policy}, agora voltam 50% do valor das noites e a taxa de limpeza.`,
    none: `Pela política ${policy}, a menos de 7 dias da entrada volta só a taxa de limpeza, se houver.`,
  }[look.rule];
};

export default function CancelTrip({ trip, stay, close, done }) {
  const [look, setLook] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const load = () =>
    request('bookings/' + trip.id + '/cancellation')
      .then(setLook)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await request('bookings/' + trip.id + '/cancel', { refund: look.refund });
      await done();
    } catch (e) {
      setError(e.message);
      await load();
      setBusy(false);
    }
  }
  return (
    <Modal title="Cancelar esta reserva?" close={() => !busy && close()} kind="cancel-trip">
      <p>
        <b>{stay.name}</b>
      </p>
      <p>
        {br(trip.start)} a {br(trip.end)}
      </p>
      {!look && !error && <p>Calculando a devolução…</p>}
      {look && (
        <>
          {look.paid > 0 ? (
            <div className="refund-look">
              <span>Você recebe de volta</span>
              <strong>{cash(look.refund)}</strong>
              <small>de {cash(look.paid)} pagos</small>
              <p>{why(look)}</p>
            </div>
          ) : (
            !look.waiting && <p>Nada foi pago, então não há valor para devolver.</p>
          )}
          {look.waiting > 0 && (
            <p>Um pagamento de {cash(look.waiting)} está em conferência. Se ele for confirmado, devolvemos seguindo a mesma regra.</p>
          )}
          {(look.refund > 0 || look.waiting > 0) && (
            <p>A devolução usa o mesmo meio do pagamento. Avisamos você quando ela for concluída.</p>
          )}
          <p>As noites ficam livres para outras pessoas assim que você confirmar.</p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="sheet-actions">
        <button className="plain" onClick={close} disabled={busy}>
          Manter reserva
        </button>
        <button className="black-button" onClick={confirm} disabled={busy || !look}>
          {busy ? 'Cancelando…' : 'Cancelar reserva'}
        </button>
      </div>
    </Modal>
  );
}
