// Answers like Hostinger Mail and the Meta Cloud API, and keeps what was sent.
export const mailToken = 'token-de-teste-da-hostinger-123',
  waToken = 'token-de-teste-da-meta-1234567890',
  appSecret = 'ab'.repeat(16);
export function providers() {
  const out = { mail: [], wa: [], crm: [], templates: [], subscribed: 0, mailStatus: 204, waAnswer: null, boxes: ['contato@vemora.test'], review: 'PENDING' };
  let n = 0;
  out.fetcher = async (url, init = {}) => {
    const { hostname, pathname } = new URL(url),
      body = init.body && JSON.parse(init.body),
      auth = init.headers.Authorization;
    if (hostname === 'crm.example.test') {
      out.crm.push({ url, ...init });
      return new Response('{}', { status: 200 });
    }
    if (hostname === 'api.mail.hostinger.com') {
      if (auth !== 'Bearer ' + mailToken) return Response.json({ error: 'unauthorized' }, { status: 401 });
      if (pathname.endsWith('/me')) return Response.json({ data: { orderResourceId: 'OR1', mailboxes: out.boxes.map((address, i) => ({ resourceId: 'AC' + i, address })) } });
      const status = typeof out.mailStatus === 'function' ? out.mailStatus(body) : out.mailStatus;
      if (status === 204) out.mail.push({ ...body, box: pathname.split('/').at(-2) });
      return new Response(null, { status });
    }
    if (hostname !== 'graph.facebook.com') throw new Error('Endereço inesperado: ' + url);
    if (auth !== 'Bearer ' + waToken) return Response.json({ error: { message: 'Invalid token', code: 190 } }, { status: 401 });
    if (pathname.endsWith('/subscribed_apps')) return Response.json({ success: !!++out.subscribed });
    if (pathname.endsWith('/message_templates')) {
      if (init.method === 'POST') {
        out.templates.push({ id: String(++n), status: out.review, ...body });
        return Response.json({ id: String(n), status: out.review, category: body.category });
      }
      return Response.json({ data: out.templates.map(({ components, ...t }) => t) });
    }
    if (pathname.endsWith('/messages')) {
      const special = out.waAnswer?.(body);
      if (special) return special;
      out.wa.push({ ...body, id: 'wamid.' + ++n });
      return Response.json({ messages: [{ id: 'wamid.' + n }] });
    }
    return Response.json({ verified_name: 'Vemora Host', display_phone_number: '+55 45 3000-0000', quality_rating: 'GREEN' });
  };
  out.approve = () => out.templates.forEach((t) => (t.status = 'APPROVED'));
  return out;
}
export const connectMail = { action: 'channelEmail', provider: 'api', token: mailToken, daily: 1000 };
export const connectWhatsApp = { action: 'channelWhatsApp', phoneId: '111111', wabaId: '222222', token: waToken, appSecret };
// Connects both channels, approves the templates and turns the sending on.
export async function connect(admin, fake) {
  await admin(connectMail);
  await admin(connectWhatsApp);
  await admin({ action: 'templateSubmit' });
  for (let i = 0; i < 100 && (await admin()).channels.work.running; i++) await new Promise((ok) => setTimeout(ok, 10));
  fake.approve();
  await admin({ action: 'templateSync' });
  await admin({ action: 'channelMode', mode: 'live' });
}
