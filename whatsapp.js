// Official WhatsApp Business (Meta Cloud API). Outside a conversation Meta only delivers approved
// templates, so each message is one of them with its fields filled in.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const graph = 'https://graph.facebook.com/';
export const metaLanguages = { pt: 'pt_BR', en: 'en_US', es: 'es' };
const digits = (text) => /^\d{5,30}$/.test(String(text || ''));
export const validWhatsApp = (c) => digits(c.phoneId) && digits(c.wabaId) && /^v\d{1,3}\.\d$/.test(c.version) && c.token?.length > 20;

export const fieldsOf = (body) => [...new Set([...body.matchAll(/\{\{([a-z_]+)\}\}/g)].map((m) => m[1]))];
// "Sua estadia em {imovel}" becomes "Sua estadia em {{imovel}}", which is how Meta names a field.
export function buildTemplate({ kind, lang, title, text, samples, button = '', url = '', footer = '', category }) {
  const body = (title ? '*' + title + '*\n\n' : '') + text.trim().replace(/\{([a-z]+)\}/g, '{{$1}}');
  const names = fieldsOf(body);
  const name = 'vemora_' + kind + '_' + createHash('sha256').update([body, button, url, footer, category].join('|')).digest('hex').slice(0, 8);
  const components = [
    {
      type: 'body',
      text: body,
      ...(names.length
        ? { example: { body_text_named_params: names.map((n) => ({ param_name: n, example: samples[n] || 'Vemora' })) } }
        : {}),
    },
    ...(footer ? [{ type: 'footer', text: footer }] : []),
    ...(url ? [{ type: 'buttons', buttons: [{ type: 'url', text: button, url }] }] : []),
  ];
  return { name, body, payload: { name, language: metaLanguages[lang], category, parameter_format: 'named', components } };
}

export function whatsapp(config, { fetcher = fetch } = {}) {
  async function call(path, body) {
    const res = await fetcher(graph + config.version + '/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + config.token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data;
    const error = data?.error || {};
    throw Object.assign(new Error(String(error.error_user_msg || error.message || 'HTTP ' + res.status).slice(0, 200)), {
      status: res.status,
      code: error.code,
    });
  }
  const login = (e) => e.status === 401 || e.code === 190 || e.code === 10 || e.code === 200;
  return {
    login,
    async profile() {
      const p = await call(config.phoneId + '?fields=verified_name,display_phone_number,quality_rating');
      return { name: p.verified_name || '', phone: p.display_phone_number || '', quality: p.quality_rating || 'UNKNOWN' };
    },
    // Without this subscription Meta does not report deliveries or replies of this account.
    subscribe: () => call(config.wabaId + '/subscribed_apps', {}),
    async templates() {
      const rows = [];
      let after = '';
      for (let page = 0; page < 20; page++) {
        const data = await call(
          config.wabaId + '/message_templates?fields=id,name,language,status,category,rejected_reason&limit=100' + (after && '&after=' + encodeURIComponent(after)),
        );
        rows.push(...(data.data || []));
        after = data.paging?.next ? data.paging.cursors?.after || '' : '';
        if (!after) break;
      }
      return rows;
    },
    create: (payload) => call(config.wabaId + '/message_templates', payload),
    async send({ to, template, language, values }) {
      const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || '-';
      try {
        const data = await call(config.phoneId + '/messages', {
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: to.replace(/\D/g, ''),
          type: 'template',
          template: {
            name: template.name,
            language: { code: language },
            components: fieldsOf(template.body).length
              ? [{ type: 'body', parameters: fieldsOf(template.body).map((n) => ({ type: 'text', parameter_name: n, text: clean(values[n]) })) }]
              : [],
          },
        });
        const id = data.messages?.[0]?.id;
        return id ? { state: 'accepted', info: 'Aceito pela Meta', remote: id } : { state: 'check', info: 'Meta sem identificador de envio' };
      } catch (e) {
        if (!e.status) return { state: 'check', info: 'Sem confirmação da Meta' };
        if (login(e)) return { state: 'hold', problem: 'credentials', info: 'A Meta recusou o acesso' };
        // Rate limits: the message was not accepted, so it can wait and go again.
        if (e.status === 429 || [4, 80007, 130429, 131056].includes(e.code)) return { state: 'retry', info: 'Limite de envio da Meta' };
        if ([132001, 132015, 132016].includes(e.code)) return { state: 'failed', gone: true, info: 'Modelo indisponível na Meta' };
        return { state: e.status >= 500 ? 'check' : 'failed', info: ('Meta: ' + e.message).slice(0, 180) };
      }
    },
  };
}

export function signedBy(secret, body, signature) {
  if (!secret || !Buffer.isBuffer(body) || !/^sha256=[a-f0-9]{64}$/i.test(String(signature || ''))) return false;
  return timingSafeEqual(Buffer.from(signature.slice(7), 'hex'), createHmac('sha256', secret).update(body).digest());
}
