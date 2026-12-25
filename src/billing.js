export const states = {
  creating: 'Em criação',
  pending: 'Aguardando pagamento',
  confirmed: 'Confirmado, a liquidar',
  paid: 'Liquidado',
  void: 'Cancelado',
  refunding: 'Devolução solicitada',
  refunded: 'Devolvido',
  review: 'Conferir com o provedor',
};
export const methods = { PIX: 'Pix', CREDIT_CARD: 'Cartão', CASH: 'Dinheiro', BANK: 'Transferência' };
export const environments = {
  demo: 'Simulação',
  manual: 'Registro manual',
  internal: 'Pagamento Vemora Host',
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
// What already went back to the traveler from this charge.
export const sentBack = (m) => (m.kind !== 'charge' ? 0 : m.state === 'refunded' ? m.cents : ['paid', 'confirmed'].includes(m.state) ? m.back || 0 : 0);
// Each payment can only be returned up to its own value: the newest go first.
export function refundPlan(moves, cents) {
  const plan = [];
  for (const m of moves) {
    if (m.kind !== 'charge' || !['paid', 'confirmed'].includes(m.state)) continue;
    const part = Math.min(m.cents - (m.back || 0), cents);
    if (part > 0) plan.push({ id: m.id, cents: part });
    cents -= part;
  }
  return plan;
}
export function summarize(r, moves, today) {
  const total = Math.round(r.total * 100);
  const charges = moves.filter((m) => m.kind === 'charge');
  const sum = (rows, field = 'cents') => rows.reduce((n, m) => n + m[field], 0);
  const paid = charges.filter((m) => m.state === 'paid');
  const refunded = charges.reduce((n, m) => n + sentBack(m), 0);
  const net = (rows) => sum(rows) - rows.reduce((n, m) => n + sentBack(m), 0);
  const received = net(paid);
  const confirmed = net(charges.filter((m) => m.state === 'confirmed'));
  const fees = sum(paid, 'fee');
  // A cancelled booking keeps only what its cancellation rule says; the rest goes back.
  const target = r.cancelled ? r.kept || 0 : total;
  const outstanding = Math.max(0, total - received - confirmed);
  const due = r.cancelled ? 0 : outstanding;
  const excess = Math.max(0, received + confirmed - target);
  const deposit = Math.max(
    0,
    Math.min(due, Math.round((total * r.deposit) / 10000) - received - confirmed),
  );
  const pending = charges.find((m) => ['pending', 'creating', 'review', 'refunding'].includes(m.state));
  const payout = moves.find((m) => m.kind === 'payout' && m.state !== 'void');
  // While a refund is on its way, the host already sees only what stays.
  const base = Math.max(0, (r.cancelled ? Math.min(received, target) : received) - fees);
  // A coupon paid by the platform comes out of its commission: the host earns as if there were none.
  const subsidy = r.subsidy && total ? Math.round((r.subsidy * Math.min(received, target)) / total) : 0;
  const commission = Math.round(((base + subsidy) * r.commission) / 10000);
  const share = base + subsidy - commission;
  const ready = !!(
    share &&
    r.owner &&
    (r.cancelled || r.departure || r.end <= today) &&
    !confirmed &&
    !excess &&
    (r.cancelled || !outstanding) &&
    !pending &&
    !payout
  );
  const review = !!(
    (excess && !r.cancelled) ||
    moves.some((m) => ['review', 'refunding'].includes(m.state)) ||
    (r.cancelled && pending) ||
    (payout && payout.cents !== share)
  );
  const status = review
    ? 'Revisar'
    : r.cancelled
      ? excess
        ? 'A devolver'
        : 'Cancelada'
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
    subsidy,
    margin: commission - subsidy,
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
        signed: -(m.back || m.cents),
        date: m.returned,
        reference: m.returnRef,
      });
    return rows;
  });
}
