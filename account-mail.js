export function accountMailConfig(env = process.env) {
  if (env.NOSTAY_SEND !== 'live' || !env.RESEND_API_KEY || !env.NOSTAY_FROM) return null;
  try {
    const url = new URL(env.NOSTAY_PUBLIC_URL);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return { origin: url.origin, key: env.RESEND_API_KEY, from: env.NOSTAY_FROM };
  } catch { return null; }
}
export async function sendAccountMail(config, email, purpose, token, fetcher = fetch) {
  const url = new URL('/entrar', config.origin);
  url.hash = new URLSearchParams({ [purpose === 'reset' ? 'redefinir' : 'confirmar']: token }).toString();
  const reset = purpose === 'reset';
  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + config.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: config.from, to: [email],
      subject: reset ? 'Redefina sua senha | Nó Stay' : 'Confirme seu e-mail | Nó Stay',
      text: (reset ? 'Redefina sua senha em até 30 minutos.' : 'Confirme seu e-mail em até 24 horas.') +
        '\n' + url.href + '\nSe não solicitou esta mensagem, ignore-a.' }),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('Account email delivery failed');
}
