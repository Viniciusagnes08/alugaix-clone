import { validDate, todayISO } from './rules.js';
export const states = {
  creating: 'Em criação',
  pending: 'Aguardando pagamento',
  confirmed: 'Confirmado, a liquidar',
  paid: 'Liquidado',
  void: 'Cancelado',
  refunding: 'Estorno solicitado',
  refunded: 'Estornado',
  review: 'Conferir com o provedor',
};
export const methods = { PIX: 'Pix', CREDIT_CARD: 'Cartão', CASH: 'Dinheiro', BANK: 'Transferência' };
export const environments = {
  demo: 'Simulação',
  manual: 'Registro manual',
  internal: 'Pix Vemora Host',
  live: 'Provedor externo',
  sandbox: 'Provedor externo · testes',
  offline: 'Somente lançamentos manuais',
};
export const label = (m) =>
  m.kind === 'payout'
    ? 'Repasse'
    : m.part === 'deposit'
      ? 'Sinal'
      : m.part === 'balance'
        ? 'Saldo'
        : 'Pagamento';
export function summarize(r, moves, today) {
  const total = Math.round(r.total * 100);
  const charges = moves.filter((m) => m.kind === 'charge');
  const sum = (rows, field = 'cents') => rows.reduce((n, m) => n + m[field], 0);
  const paid = charges.filter((m) => m.state === 'paid');
  const received = sum(paid);
  const confirmed = sum(charges.filter((m) => m.state === 'confirmed'));
  const fees = sum(paid, 'fee');
  const refunded = sum(charges.filter((m) => m.state === 'refunded'));
  const outstanding = Math.max(0, total - received - confirmed);
  const due = r.cancelled ? 0 : outstanding;
  const excess = Math.max(0, received + confirmed - (r.cancelled ? 0 : total));
  const deposit = Math.max(
    0,
    Math.min(due, Math.round((total * r.deposit) / 10000) - received - confirmed),
  );
  const pending = charges.find((m) => ['pending', 'creating', 'review', 'refunding'].includes(m.state));
  const payout = moves.find((m) => m.kind === 'payout' && m.state !== 'void');
  const commission = Math.round((Math.max(0, received - fees) * r.commission) / 10000);
  const share = Math.max(0, received - fees - commission);
  const ready = !!(
    share &&
    r.owner &&
    !r.cancelled &&
    (r.departure || r.end <= today) &&
    !confirmed &&
    !excess &&
    !outstanding &&
    !pending &&
    !payout
  );
  const review = !!(
    excess ||
    moves.some((m) => ['review', 'refunding'].includes(m.state)) ||
    (r.cancelled && pending) ||
    (payout && payout.cents !== share)
  );
  const status = review
    ? 'Revisar'
    : r.cancelled
      ? 'Cancelada'
      : pending
        ? 'Em aberto'
        : !due
          ? confirmed
            ? 'A liquidar'
            : 'Pago'
          : received + confirmed
            ? 'Parcial'
            : 'A receber';
  return {
    total,
    received,
    confirmed,
    refunded,
    due,
    fees,
    deposit,
    excess,
    share,
    commission,
    ready,
    review,
    status,
    paidOut: payout?.state === 'paid' ? payout.cents : 0,
  };
}
export function entries(moves) {
  return moves.flatMap((m) => {
    const rows = [];
    if (m.settled)
      rows.push({
        id: m.id,
        side: 'settled',
        signed: m.kind === 'charge' ? m.cents - m.fee : -m.cents - m.fee,
        date: m.settled,
        reference: m.bankRef,
      });
    if (m.returned)
      rows.push({
        id: m.id,
        side: 'returned',
        signed: -m.cents,
        date: m.returned,
        reference: m.returnRef,
      });
    return rows;
  });
}
export function previewStatement(body, lines) {
  const [head, ...rows] = body.trim().split(/\r?\n/);
  if (
    head.replaceAll('"', '').toLowerCase() !== 'data;referencia;valor;id' ||
    !rows.length ||
    rows.length > 500
  )
    throw Error('Confira o cabeçalho e envie entre 1 e 500 linhas.');
  const used = new Set();
  return rows.map((row) => {
    const [date, ref, amount, id, ...extra] = row
      .split(';')
      .map((s) => s.trim().replace(/^"(.*)"$/, '$1'));
    const value = /^-?\d+([.,]\d{1,2})?$/.test(amount)
      ? Math.round(Number(amount.replace(',', '.')) * 100)
      : NaN;
    const possible = lines.filter(
      (m) =>
        [m.id, m.remote, m.referenceId].filter(Boolean).includes(id) &&
        !m.reference &&
        m.signed === value,
    );
    const match = possible[0];
    const key = match && match.id + match.side;
    const ok =
      possible.length === 1 &&
      !extra.length &&
      validDate(date) &&
      date <= todayISO() &&
      ref?.length >= 2 &&
      ref.length <= 120 &&
      !used.has('ref' + ref) &&
      !used.has(key) &&
      !lines.some((m) => m.reference === ref);
    if (ok) {
      used.add('ref' + ref);
      used.add(key);
    }
    return { date, ref, cents: value, id: match?.id || id, side: match?.side, ok };
  });
}
