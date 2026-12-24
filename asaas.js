import { todayISO, addDays, validDate } from './src/rules.js';
import { timingSafeEqual } from 'node:crypto';

export function provider(env = process.env, send = fetch) {
  const { NOSTAY_PAYMENTS: mode, ASAAS_API_KEY: key, ASAAS_WEBHOOK_TOKEN: secret } = env;
  if (!mode || mode === 'offline') return null;
  if (!['sandbox', 'live'].includes(mode) || !key || !secret || secret.length < 32 || secret === key)
    throw new Error('Confira o ambiente, a chave e o token de webhook do Asaas.');
  const payoutKey=Buffer.from(env.VEMORA_PAYOUT_KEY||'','base64');
  const automatic=env.VEMORA_AUTO_PAYOUT==='yes';
  if(automatic&&(payoutKey.length!==32||env.NOSTAY_ENABLE_TRANSFERS!=='yes'))
    throw new Error('Verifique a chave dos destinatários e a permissão de repasses.');
  const base = mode === 'sandbox' ? 'https://api-sandbox.asaas.com/v3' : 'https://api.asaas.com/v3';
  async function call(path, body, method = body ? 'POST' : 'GET') {
    const res = await send(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'VemoraHost/1.0', access_token: key },
      redirect: 'error',
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok)
      throw Object.assign(new Error('Falha na consulta ao Asaas.'), {
        refused: [400, 401, 403, 422].includes(res.status),
      });
    return res.json();
  }
  function resource(m) {
    if (!/^[A-Za-z0-9_-]+$/.test(m.remote || '')) throw new Error('Identificador inválido');
    return (m.kind === 'payout' ? '/transfers/' : '/payments/') + m.remote;
  }
  return {
    mode,
    state:asaasState,tokenHeader:'asaas-access-token',webhook:'/webhooks/asaas',
    automatic,payoutKey,
    transfers: env.NOSTAY_ENABLE_TRANSFERS === 'yes',
    authentic(value = '') {
      const received = Buffer.from(value),
        expected = Buffer.from(secret);
      return received.length === expected.length && timingSafeEqual(received, expected);
    },
    async create(m, person, form) {
      const common = {
        externalReference: m.id,
        value: m.cents / 100,
        description: 'Vemora Host · reserva ' + m.booking.slice(0, 8),
      };
      if (m.kind === 'payout')
        return call('/transfers', {
          ...common,
          operationType: 'PIX',
          pixAddressKey: form.key,
          pixAddressKeyType: form.type,
        });
      const ref = 'nostay-' + person.id;
      const candidates = await call('/customers?externalReference=' + ref + '&cpfCnpj=' + form.document);
      const customer =
        candidates.data?.find((c) => c.externalReference === ref && !c.deleted) ??
        (await call('/customers', {
          name: person.name,
          email: person.email,
          cpfCnpj: form.document,
          externalReference: ref,
          notificationDisabled: true,
        }));
      if (!customer.id) throw new Error('Cliente inválido');
      return call('/payments', {
        ...common,
        customer: customer.id,
        billingType: m.method,
        dueDate: addDays(todayISO(), 1),
      });
    },
    async read(m) {
      if (m.remote) return call(resource(m));
      if (m.kind === 'payout') throw new Error('Informe o identificador do repasse no Asaas.');
      const result = await call('/payments?externalReference=' + m.id);
      if (result.data?.length !== 1) throw new Error('Cobrança não localizada de forma unívoca.');
      return result.data[0];
    },
    pix: (m) => call(resource(m) + '/pixQrCode'),
    remove: (m) => call(resource(m), null, 'DELETE'),
    refund: (m) => call(resource(m) + '/refund', { value: m.cents / 100 }),
  };
}

export function asaasState(m, obj) {
  const transfer = m.kind === 'payout';
  if (
    !obj ||
    !obj.id ||
    typeof obj.id !== 'string' ||
    (m.remote && obj.id !== m.remote) ||
    obj.externalReference !== m.id ||
    !Number.isFinite(obj.value) ||
    Math.round(obj.value * 100) !== m.cents ||
    (!transfer && obj.billingType !== m.method)
  )
    throw new Error('Retorno incompatível');
  let state = 'review';
  if (transfer) {
    if (obj.status === 'DONE') state = 'paid';
    if (['PENDING', 'BANK_PROCESSING', 'AWAITING_TRANSFER_AUTHORIZATION'].includes(obj.status))
      state = 'pending';
    if (['FAILED', 'CANCELLED'].includes(obj.status)) state = 'void';
  } else {
    if (['PENDING', 'OVERDUE', 'AWAITING_RISK_ANALYSIS'].includes(obj.status))
      state = obj.deleted ? 'void' : 'pending';
    if (obj.status === 'CONFIRMED') state = 'confirmed';
    if (obj.status === 'RECEIVED') state = 'paid';
    if (obj.status === 'REFUND_REQUESTED' || obj.status === 'REFUND_IN_PROGRESS') state = 'refunding';
    if (obj.status === 'REFUNDED') state = 'refunded';
  }
  let link = null;
  if (!transfer && obj.invoiceUrl) {
    const url = new URL(obj.invoiceUrl);
    if (
      url.protocol === 'https:' &&
      (url.hostname === 'asaas.com' || url.hostname.endsWith('.asaas.com'))
    )
      link = url.href;
  }
  let fee = m.fee;
  if (!transfer && Number.isFinite(obj.netValue)) fee = m.cents - Math.round(obj.netValue * 100);
  if (transfer && Number.isFinite(obj.transferFee)) fee = Math.round(obj.transferFee * 100);
  if (
    fee < 0 ||
    (!transfer && fee > m.cents) ||
    (!transfer && state === 'paid' && !Number.isFinite(obj.netValue))
  )
    state = 'review';
  const date = transfer ? obj.effectiveDate : obj.creditDate;
  const creditDay = validDate(date) && date <= todayISO() ? date : null;
  return { state, fee: Math.max(0, fee), link, remote: obj.id, creditDay };
}
