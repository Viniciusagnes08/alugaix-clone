export const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[s]);

const words = {
  pt: {
    lang: 'pt-BR',
    safety: 'O Vemora Host nunca pede senha ou código de acesso por mensagem.',
    why: 'Você recebeu este e-mail porque tem uma conta no Vemora Host.',
    offer: 'Você recebeu este e-mail porque pediu para receber novidades e ofertas.',
    settings: 'Escolher o que receber',
    stop: 'Parar de receber ofertas',
  },
  en: {
    lang: 'en',
    safety: 'Vemora Host never asks for passwords or access codes by message.',
    why: 'You received this email because you have a Vemora Host account.',
    offer: 'You received this email because you asked for news and offers.',
    settings: 'Choose what you receive',
    stop: 'Stop receiving offers',
  },
  es: {
    lang: 'es',
    safety: 'Vemora Host nunca pide contraseñas ni códigos de acceso por mensaje.',
    why: 'Recibiste este correo porque tienes una cuenta en Vemora Host.',
    offer: 'Recibiste este correo porque pediste recibir novedades y ofertas.',
    settings: 'Elegir qué recibir',
    stop: 'Dejar de recibir ofertas',
  },
};

// Tables and inline styles on purpose: that is what every mail program understands.
export function emailHtml({ lang = 'pt', title, text, button, link, settings, base = '', photo = '', facts = [], offer = false }) {
  const h = escapeHtml,
    w = words[lang] || words.pt;
  const font = "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;";
  return `<!doctype html><html lang="${w.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${h(title)}</title></head>
<body style="margin:0;padding:0;background:#eef2f9;${font}color:#18233a">
<div style="display:none;max-height:0;overflow:hidden">${h(text.split('\n')[0].slice(0, 140))}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f9"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 6px 20px"><img src="${h(base)}/images/email-logo.png" width="168" height="26" alt="Vemora Host" style="display:block;border:0;font:700 22px Georgia,serif;color:#14264f"></td></tr>
<tr><td style="background:#ffffff;border-radius:18px;overflow:hidden">
${photo ? `<img src="${h(photo)}" width="560" alt="" style="display:block;width:100%;height:auto;max-height:280px;object-fit:cover;border:0">` : ''}
<div style="padding:34px 32px 36px">
<h1 style="margin:0 0 14px;font:600 28px/1.2 Georgia,'Times New Roman',serif;color:#14264f">${h(title)}</h1>
<p style="margin:0;font-size:16px;line-height:1.6;color:#33405c">${h(text).replaceAll('\n', '<br>').replaceAll('R$ ', () => 'R$&nbsp;')}</p>
${facts.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0 0;border-top:1px solid #dfe5f0">${facts
    .map(([k, v]) => `<tr><td style="padding:11px 0;border-bottom:1px solid #dfe5f0;font-size:14px;color:#5a6680">${h(k)}</td><td align="right" style="padding:11px 0;border-bottom:1px solid #dfe5f0;font-size:15px;font-weight:600;color:#18233a">${h(v)}</td></tr>`)
    .join('')}</table>` : ''}
${link ? `<p style="margin:28px 0 0"><a href="${h(link)}" style="display:inline-block;padding:14px 24px;background:#14264f;border-radius:12px;color:#ffffff;font-size:16px;font-weight:600;text-decoration:none">${h(button)}</a></p>` : ''}
</div></td></tr>
<tr><td style="padding:22px 6px 0;font-size:13px;line-height:1.6;color:#5a6680">${h(offer ? w.offer : w.why)} ${h(w.safety)}${settings ? `<br><a href="${h(settings)}" style="color:#2546b8">${h(offer ? w.stop : w.settings)}</a>` : ''}</td></tr>
</table></td></tr></table></body></html>`;
}
export function emailText({ lang = 'pt', title, text, facts = [], button, link, settings, offer = false }) {
  const w = words[lang] || words.pt;
  return [title, '', text, ...(facts.length ? ['', ...facts.map(([k, v]) => k + ': ' + v)] : []), ...(link ? ['', button + ':', link] : []),
    '', offer ? w.offer : w.why, w.safety, ...(settings ? [(offer ? w.stop : w.settings) + ': ' + settings] : [])].join('\n');
}
