import React, { useEffect, useRef, useState } from 'react';
import { request } from './Store';

let loading;
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client?hl=pt-BR';
    script.onload = resolve;
    script.onerror = () => { loading = null; reject(new Error('Google indisponível. Entre com sua senha.')); };
    document.head.appendChild(script);
  });
}

export function GoogleLogin({ done }) {
  const button = useRef(null);
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [active, setActive] = useState(false);
  const [waiting, setWaiting] = useState(false);
  async function login(credential, password) {
    setWaiting(true);
    setMessage('');
    try {
      const response = await fetch('/api/google', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nostay': '1' },
        body: JSON.stringify({ credential, password }),
      });
      const result = await response.json();
      if (result.link) return setLink(credential);
      if (!response.ok || !result.ok) throw new Error(result.error || 'Tente novamente.');
      await done();
    } catch (e) {
      setMessage(e.message);
    } finally { setWaiting(false); }
  }
  useEffect(() => {
    let cancelled = false;
    async function start() {
      const config = await request('google');
      if (!config.enabled || cancelled) return;
      await loadGoogle();
      if (cancelled) return;
      setActive(true);
      const id = window.google.accounts.id;
      id.initialize({ client_id: config.clientId, nonce: config.nonce, auto_select: false,
        callback: ({ credential }) => { if (!cancelled) login(credential); } });
      id.renderButton(button.current, { theme: 'outline', size: 'large', text: 'continue_with',
        locale: 'pt-BR', width: Math.min(400, button.current.clientWidth || 260) });
    }
    start().catch(() => { if (!cancelled) setMessage('Google indisponível. Entre com sua senha.'); });
    return () => { cancelled = true; };
  }, []);
  return <>
    <div style={{display:'flex',justifyContent:'center',marginTop:active ? 20 : 0}} ref={button} />
    {link && <form onSubmit={e => {
      e.preventDefault();
      login(link, new FormData(e.currentTarget).get('password'));
    }}>
      <label>Já existe uma conta com esse e-mail. Confirme sua senha do Vemora Host para vincular o Google.
        <input name="password" type="password" autoComplete="current-password" required maxLength="128" />
      </label>
      <button className="black-button" disabled={waiting}>Vincular e entrar</button>
      <button type="button" className="plain" onClick={() => { setLink(''); setMessage(''); }}>Cancelar</button>
    </form>}
    {message && <p role="alert">{message}</p>}
    {active && <p style={{textAlign:'center', fontSize:13, margin:'16px 0'}}>ou use seu e-mail</p>}
  </>;
}
