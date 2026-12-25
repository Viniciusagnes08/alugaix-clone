// Pix charges in the platform's own PicPay business account, confirmed by asking PicPay itself.
// Reference: developers-business.picpay.com/pix. This client only creates and reads charges:
// it never refunds, transfers or moves money.
const host = 'https://checkout-api.picpay.com';
const statuses = /^(CANCELED|DENIED|ERROR|PAID|PARTIAL|PRE_AUTHORIZED|REFUNDED|CHARGEBACK)$/;

export function validCPF(text) {
  const d = String(text || '').replace(/\D/g, '');
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const digit = (n) => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Number(d[i]) * (n + 1 - i);
    return ((sum * 10) % 11) % 10;
  };
  return digit(9) === Number(d[9]) && digit(10) === Number(d[10]);
}
// Reads one field of a Pix code (EMV: two digits of id, two of length, then the value).
export function pixField(code, id) {
  for (let i = 0; i + 4 <= code.length; ) {
    const size = Number(code.slice(i + 2, i + 4));
    if (!Number.isInteger(size)) return '';
    if (code.slice(i, i + 2) === id) return code.slice(i + 4, i + 4 + size);
    i += 4 + size;
  }
  return '';
}

export function picpay({ clientId, clientSecret, fetcher = fetch, now = Date.now }) {
  let token = null,
    renewing = null;
  async function send(path, init) {
    let res;
    try {
      res = await fetcher(host + path, {
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        ...init,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'VemoraHost/1.0', ...init.headers },
      });
    } catch {
      throw Object.assign(new Error('PicPay sem resposta'), { kind: 'network' });
    }
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data;
    throw Object.assign(new Error('PicPay ' + res.status), {
      kind: [401, 403].includes(res.status) ? 'credentials' : res.status === 404 ? 'missing' : res.status < 500 ? 'refused' : 'network',
      code: res.status,
    });
  }
  // Tokens last five minutes, and PicPay asks for a single renewal at a time.
  async function renew() {
    const data = await send('/oauth2/token', {
      method: 'POST',
      body: JSON.stringify({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }),
    });
    if (typeof data.access_token !== 'string') throw Object.assign(new Error('PicPay token'), { kind: 'credentials' });
    const seconds = Number.isInteger(data.expires_in) && data.expires_in > 0 ? Math.min(data.expires_in, 300) : 300;
    token = { value: data.access_token, until: now() + (seconds - 30) * 1000 };
    return token.value;
  }
  const bearer = () =>
    token && token.until > now() ? token.value : (renewing ||= renew().finally(() => (renewing = null)));
  async function call(path, init = {}, again = true) {
    const value = await bearer();
    try {
      return await send('/api/v1' + path, { ...init, headers: { Authorization: 'Bearer ' + value } });
    } catch (e) {
      if (e.code !== 401 || !again) throw e;
      if (token?.value === value) token = null;
      return call(path, init, false);
    }
  }
  const strange = () => Object.assign(new Error('Resposta inesperada do PicPay'), { kind: 'network' });
  return {
    // Only proves that the credentials work.
    test: () => renew(),
    async create({ id, cents, seconds, name, email, document, documentType, ip }) {
      const data = await call('/charge/pix', {
        method: 'POST',
        body: JSON.stringify({
          paymentSource: 'GATEWAY',
          merchantChargeId: id,
          customer: {
            name: name.replace(/[^\p{L} &\d]/gu, ' ').replace(/\s+/g, ' ').trim() || 'Viajante',
            email,
            document,
            documentType,
          },
          transactions: [{ amount: cents, pix: { expiration: seconds } }],
          deviceInformation: { ip },
        }),
      });
      const code = data.transactions?.[0]?.pix?.qrCode;
      if (data.merchantChargeId !== id || data.originalAmount !== cents || typeof code !== 'string' || !code.startsWith('000201'))
        throw strange();
      return { payload: code, receiver: pixField(code, '59') };
    },
    async read({ id, cents }) {
      const data = await call('/charge/' + encodeURIComponent(id));
      const t = data.transactions?.[0];
      if (data.merchantChargeId !== id || !statuses.test(data.chargeStatus) || !t) throw strange();
      const base = { transaction: String(t.transactionId || ''), endToEnd: String(t.pix?.endToEndId || ''), at: t.updatedAt };
      if (data.chargeStatus === 'PAID')
        return { ...base, state: data.originalAmount === cents && !data.refundedAmount ? 'paid' : 'review' };
      if (['PARTIAL', 'REFUNDED', 'CHARGEBACK'].includes(data.chargeStatus)) return { ...base, state: 'review' };
      const over = data.chargeStatus !== 'PRE_AUTHORIZED' || ['EXPIRED', 'CANCELED', 'DENIED', 'ERROR'].includes(t.transactionStatus);
      return { ...base, state: over ? 'void' : 'pending' };
    },
  };
}
