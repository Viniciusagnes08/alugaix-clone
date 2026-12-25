import React, { useEffect, useRef, useState } from 'react';
import { request } from './Store';

let loading;
function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client?hl=' + 'pt-BR';
    script.onload = resolve;
    script.onerror = () => { loading = null; reject(new Error('Google indisponível. Entre com sua senha.')); };
    document.head.appendChild(script);
  });
}

export function GoogleLogin({ done, terms }) {
  const button = useRef(null);
  const [link, setLink] = useState('');
  const [message, setMessage] = useState('');
  const [active, setActive] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [second, setSecond] = useState(null);
  async function login(credential, password, mfaCode) {
    setWaiting(true);
    setMessage('');
    try {
      const response = await fetch('/api/google', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nostay': '1' },
        body: JSON.stringify({ credential, password, mfaCode, terms }),
      });
      const result = await response.json();
      if (result.link) return setLink(credential);
      if (result.mfaRequired) {
        setSecond({ credential, password });
        if (mfaCode) throw new Error(result.error);
        return;
      }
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
    <div className="google-slot" hidden={!!second} style={{display:'flex',justifyContent:'center',marginTop:active ? 8 : 0}} ref={button} />
    {second && <form className="stack-form" onSubmit={e => {
      e.preventDefault();
      login(second.credential, second.password, new FormData(e.currentTarget).get('mfaCode'));
    }}>
      <label>Sua conta usa verificação em duas etapas. Digite o código do aplicativo.
        <input name="mfaCode" required autoFocus autoComplete="one-time-code" maxLength="40" className="code-input" placeholder="000000" />
      </label>
      <button className="accent-button wide" disabled={waiting}>Verificar e entrar</button>
      <button type="button" className="plain" onClick={() => { setSecond(null); setMessage(''); }}>Cancelar</button>
    </form>}
    {link && <form className="stack-form" onSubmit={e => {
      e.preventDefault();
      login(link, new FormData(e.currentTarget).get('password'));
    }}>
      <label>Já existe uma conta com esse e-mail. Confirme sua senha do Vemora Host para vincular o Google.
        <input name="password" type="password" autoComplete="current-password" required maxLength="128" />
      </label>
      <button className="accent-button wide" disabled={waiting}>Vincular e entrar</button>
      <button type="button" className="plain" onClick={() => { setLink(''); setMessage(''); }}>Cancelar</button>
    </form>}
    {message && <p role="alert">{message}</p>}
    {active && !second && <p className="auth-divider"><span>ou use seu e-mail</span></p>}
  </>;
}
