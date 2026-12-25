// Addresses that answer without a login: the WhatsApp webhook and the links inside e-mails.
import express from 'express';
import { rateLimit } from 'express-rate-limit';

const words = {
  pt: {
    lang: 'pt-BR', title: 'O que você quer receber?', lead: 'A escolha vale na hora. Você pode mudar de ideia em Minha conta.',
    offers: 'Parar de receber ofertas', all: 'Parar todos os avisos por e-mail', site: 'Ir para o site',
    note: 'Sem os avisos, reservas e pagamentos aparecem só no site. E-mails de segurança da conta continuam chegando.',
    done: 'Pronto, sua escolha está salva', doneOffers: 'Você não vai mais receber ofertas por e-mail.', doneAll: 'Você não vai mais receber avisos por e-mail.',
    bad: 'Este link não é válido', badText: 'Entre na sua conta para escolher o que receber.',
  },
  en: {
    lang: 'en', title: 'What would you like to receive?', lead: 'Your choice takes effect right away. You can change it in My account.',
    offers: 'Stop receiving offers', all: 'Stop all email notices', site: 'Go to the site',
    note: 'Without notices, bookings and payments only show up on the site. Account security emails still arrive.',
    done: 'Done, your choice is saved', doneOffers: 'You will no longer receive offers by email.', doneAll: 'You will no longer receive notices by email.',
    bad: 'This link is not valid', badText: 'Sign in to your account to choose what you receive.',
  },
  es: {
    lang: 'es', title: '¿Qué quieres recibir?', lead: 'Tu elección vale al instante. Puedes cambiarla en Mi cuenta.',
    offers: 'Dejar de recibir ofertas', all: 'Detener todos los avisos por correo', site: 'Ir al sitio',
    note: 'Sin los avisos, las reservas y los pagos aparecen solo en el sitio. Los correos de seguridad de la cuenta siguen llegando.',
    done: 'Listo, tu elección está guardada', doneOffers: 'Ya no recibirás ofertas por correo.', doneAll: 'Ya no recibirás avisos por correo.',
    bad: 'Este enlace no es válido', badText: 'Entra en tu cuenta para elegir qué recibir.',
  },
};
const page = (w, title, inner) => `<!doctype html><html lang="${w.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Vemora Host</title>
<style>body{margin:0;background:#f2f5fa;color:#18233a;font:16px/1.6 'Helvetica Neue',Helvetica,Arial,sans-serif}main{max-width:480px;margin:9vh auto;padding:36px 32px;background:#fff;border-radius:20px}
img{display:block;margin-bottom:28px}h1{font:600 30px/1.2 Georgia,serif;color:#14264f;margin:0 0 10px}p{margin:0 0 22px;color:#33405c}button,a.b{display:block;box-sizing:border-box;width:100%;padding:14px 18px;margin-top:12px;border:1px solid #c9d3e6;border-radius:12px;background:#fff;color:#14264f;font:600 16px/1.4 inherit;font-family:inherit;font-size:16px;font-weight:600;text-align:center;text-decoration:none;cursor:pointer}
button.p{background:#14264f;border-color:#14264f;color:#fff}button:focus-visible,a:focus-visible{outline:3px solid #2546b8;outline-offset:2px}small{display:block;margin-top:22px;color:#5a6680;font-size:14px}@media(max-width:540px){main{margin:0;min-height:100vh;border-radius:0;box-sizing:border-box}}</style></head>
<body><main><img src="/images/email-logo.png" width="168" height="26" alt="Vemora Host">${inner}</main></body></html>`;

export function installContactLinks({ api, channels, keep }) {
  const limit = rateLimit({ windowMs: 600000, limit: 60, message: 'Aguarde alguns minutos.' });
  api.get('/hooks/whatsapp', limit, (req, res) =>
    channels.greet(req.query['hub.mode'], req.query['hub.verify_token'])
      ? res.type('text/plain').send(String(req.query['hub.challenge'] || '').slice(0, 200))
      : res.sendStatus(403),
  );
  api.post('/hooks/whatsapp', express.raw({ type: 'application/json', limit: '1mb' }), (req, res) =>
    res.sendStatus(channels.hear(req.body, req.get('x-hub-signature-256'), { reply: keep }) ? 200 : 403),
  );
  const show = (res, code, html) => res.status(code).set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).type('html').send(html);
  const broken = (res) => show(res, 404, page(words.pt, words.pt.bad, `<h1>${words.pt.bad}</h1><p>${words.pt.badText}</p><a class="b" href="/entrar?aba=avisos">${words.pt.site}</a>`));
  // Opening the link changes nothing: mail programs open links by themselves to check them.
  api.get('/avisos/:token', limit, (req, res) => {
    const user = channels.fromLink(req.params.token);
    if (!user) return broken(res);
    const w = words[user.lang] || words.pt;
    show(res, 200, page(w, w.title, `<h1>${w.title}</h1><p>${w.lead}</p><form method="post"><button class="p" name="stop" value="offers">${w.offers}</button><button name="stop" value="all">${w.all}</button></form><small>${w.note}</small>`));
  });
  api.post('/avisos/:token', limit, express.urlencoded({ extended: false, limit: '2kb' }), (req, res) => {
    const user = channels.fromLink(req.params.token);
    if (!user) return broken(res);
    const all = req.body?.stop === 'all';
    channels.stop(user.id, all ? 'email' : 'offers_email', 'Link do e-mail');
    const w = words[user.lang] || words.pt;
    show(res, 200, page(w, w.done, `<h1>${w.done}</h1><p>${all ? w.doneAll : w.doneOffers}</p><a class="b" href="/">${w.site}</a>`));
  });
}
