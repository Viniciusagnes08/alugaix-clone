import { createHmac } from 'node:crypto';
const httpsUrl = (s) => {
  try {
    return new URL(s).protocol === 'https:';
  } catch {
    return false;
  }
};
export function channels(env = process.env, send = fetch) {
  const live = env.NOSTAY_SEND === 'live';
  const {
    RESEND_API_KEY: resend,
    NOSTAY_FROM: from,
    TWILIO_ACCOUNT_SID: sid,
    TWILIO_AUTH_TOKEN: token,
    TWILIO_WHATSAPP_FROM: phone,
    TWILIO_CONTENT_SID: template,
    NOSTAY_CRM_WEBHOOK: crm,
    NOSTAY_CRM_SECRET: secret,
  } = env;
  const base = (env.NOSTAY_PUBLIC_URL || '').replace(/\/$/, '');
  const ready = {
    email: !!(resend && from && httpsUrl(base)),
    whatsapp: !!(
      /^AC[0-9a-f]{32}$/i.test(sid) &&
      token &&
      /^\+\d{8,15}$/.test(phone) &&
      /^HX[0-9a-f]{32}$/i.test(template) &&
      httpsUrl(base)
    ),
    crm: !!(httpsUrl(crm) && secret?.length >= 32),
  };
  async function push(channel, id, content, to, detail) {
    const link = base + '/viagens';
    let url,
      body,
      headers = {};
    if (channel === 'email') {
      url = 'https://api.resend.com/emails';
      headers = {
        Authorization: 'Bearer ' + resend,
        'Idempotency-Key': 'nostay/' + id,
        'Content-Type': 'application/json',
      };
      body = JSON.stringify({
        from,
        to: [to.email],
        subject: 'Nó Stay · ' + content.title,
        text: content.text + '\n\nMinhas viagens\n' + link,
      });
    } else if (channel === 'whatsapp') {
      url = 'https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Messages.json';
      headers = {
        Authorization: 'Basic ' + Buffer.from(sid + ':' + token).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      };
      body = new URLSearchParams({
        From: 'whatsapp:' + phone,
        To: 'whatsapp:' + to.phone,
        ContentSid: template,
        ContentVariables: JSON.stringify({
          1: content.title,
          2: content.text.replace(/\s+/g, ' '),
          3: link,
        }),
      }).toString();
    } else {
      url = crm;
      body = JSON.stringify({ eventId: id, ...detail });
      headers = {
        'Content-Type': 'application/json',
        'Idempotency-Key': id,
        'X-Nostay-Signature': createHmac('sha256', secret).update(body).digest('hex'),
      };
    }
    try {
      const res = await send(url, {
        method: 'POST',
        headers,
        body,
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        if (res.status === 429 || (res.status >= 500 && channel !== 'whatsapp'))
          return { state: 'retry', info: 'HTTP ' + res.status };
        return { state: res.status >= 500 ? 'check' : 'failed', info: 'HTTP ' + res.status };
      }
      if (channel === 'crm') return { state: 'accepted', info: 'HTTP ' + res.status };
      const json = await res.json();
      const remote = channel === 'email' ? json.id : json.sid;
      if (!remote) return { state: 'check', info: 'Sem identificador de envio' };
      return { state: 'accepted', info: String(remote).slice(0, 100) };
    } catch {
      return { state: channel === 'whatsapp' ? 'check' : 'retry', info: 'Sem confirmação do provedor' };
    }
  }
  return { ready, live, push };
}
