// Sends e-mail through the platform's own mailbox: Hostinger Mail API or any SMTP server.
// Every answer says whether it is safe to try again, so nobody receives the same message twice.
import nodemailer from 'nodemailer';

const hostinger = 'https://api.mail.hostinger.com/api/v1';
export const isEmail = (text) => /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/.test(String(text || '')) && text.length <= 254;
export const smtpHosts = { hostinger: ['smtp.hostinger.com', 465], google: ['smtp.gmail.com', 465] };

export function mailTransport(config, { fetcher = fetch, makeSmtp = (o) => nodemailer.createTransport(o) } = {}) {
  const accepted = (remote = '') => ({ state: 'accepted', info: 'Aceito pelo servidor de e-mail', remote });
  const refusedLogin = { state: 'hold', problem: 'credentials', info: 'O servidor de e-mail recusou o acesso' };

  if (config.provider === 'api') {
    const call = (path, body) =>
      fetcher(hostinger + path, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + config.token, Accept: 'application/json', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      });
    return {
      // The token already knows its mailboxes, so nobody has to look for identifiers.
      async mailboxes() {
        const res = await call('/me');
        if ([401, 403].includes(res.status)) return null;
        if (!res.ok) throw new Error('Hostinger Mail ' + res.status);
        const list = (await res.json())?.data?.mailboxes;
        return (Array.isArray(list) ? list : [])
          .filter((m) => /^AC[A-Za-z0-9]+$/.test(m?.resourceId) && isEmail(m.address))
          .map((m) => ({ id: m.resourceId, address: m.address.toLowerCase() }));
      },
      async send({ to, subject, html, text }) {
        let res;
        try {
          res = await call('/mailboxes/' + config.mailbox + '/send', { to: [to], displayName: config.name, subject, html, text });
        } catch {
          return { state: 'check', info: 'Sem confirmação do servidor de e-mail' };
        }
        if (res.ok) return accepted();
        if ([401, 403].includes(res.status)) return refusedLogin;
        if (res.status === 429) return { state: 'retry', info: 'Servidor de e-mail ocupado' };
        // Server errors may come after the message was accepted: a person checks before sending again.
        return { state: res.status >= 500 ? 'check' : 'failed', info: 'E-mail recusado · HTTP ' + res.status };
      },
    };
  }

  const smtp = makeSmtp({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    // Google shows app passwords in groups of four letters.
    auth: { user: config.user, pass: /\.gmail\.com$/.test(config.host) ? config.password.replace(/\s/g, '') : config.password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });
  return {
    async verify() {
      try {
        await smtp.verify();
        return { ok: true };
      } catch (e) {
        return { ok: false, credentials: e.code === 'EAUTH' };
      }
    },
    async send({ to, subject, html, text, unsubscribe }) {
      try {
        const sent = await smtp.sendMail({
          from: { name: config.name, address: config.address },
          to,
          subject,
          html,
          text,
          headers: unsubscribe
            ? { 'List-Unsubscribe': '<' + unsubscribe + '>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
            : {},
        });
        return accepted(String(sent.messageId || '').slice(0, 200));
      } catch (e) {
        if (e.code === 'EAUTH') return refusedLogin;
        if (e.responseCode >= 500) return { state: 'failed', info: 'E-mail recusado · SMTP ' + e.responseCode };
        if (e.responseCode >= 400) return { state: 'retry', info: 'Servidor de e-mail ocupado · SMTP ' + e.responseCode };
        // Without a connection nothing was delivered. After the content left, only the mailbox can tell.
        if (['CONN', 'EHLO', 'HELO', 'STARTTLS', 'AUTH'].includes(e.command) || ['EDNS', 'ECONNECTION'].includes(e.code))
          return { state: 'retry', info: 'Servidor de e-mail fora do ar' };
        return { state: 'check', info: 'Sem confirmação do servidor de e-mail' };
      }
    },
  };
}
