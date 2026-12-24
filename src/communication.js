export const escapeHtml=value=>String(value).replace(/[&<>"']/g,s=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[s]));
export function emailHtml(content,link,settings){
  const html=escapeHtml;
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f6f5f2;padding:24px 10px;font-family:Arial,sans-serif;color:#181818">
    <div style="margin:auto;max-width:540px;padding:32px;background:#fff;border-top:4px solid #fc7717">
      <div style="font-weight:bold;font-size:24px">Vemora <i style="font:italic 27px Georgia">Host</i></div>
      <h1 style="margin:36px 0 14px;font-size:26px">${html(content.title)}</h1>
      <p style="font-size:16px;line-height:1.6">${html(content.text).replaceAll('\n','<br>')}</p>
      <p style="margin:30px 0"><a style="display:inline-block;padding:14px 22px;background:#191919;color:#fff;text-decoration:none;border-radius:8px" href="${html(link)}">Abrir painel</a></p>
      <p style="color:#606060;font-size:13px;line-height:1.6">Confira os detalhes no Vemora Host. Nunca envie senha ou código de acesso por mensagem.</p>
      <a style="color:#444;font-size:13px" href="${html(settings)}">Preferências de contato</a>
    </div></body></html>`;
}
