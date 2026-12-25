import PaymentNotices from './PaymentNotices';
import { preferredCurrency } from './Currency';
import React, { useState, useContext, useEffect, useCallback, createContext, useRef } from 'react';
import { tr, lang } from './i18n';
import { Heart, X } from 'lucide-react';
export const Site = createContext(null);
export const useSite = () => useContext(Site);
// Messages follow the language used on the site; the panel is always in Portuguese and says nothing.
const spoken = typeof window !== 'undefined' && !/^\/admin(\/|$)/.test(window.location.pathname) ? { 'X-Vemora-Lang': lang } : {};
export async function request(route, body) {
  const res = await fetch(
    '/api/' + route,
    body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Nostay': '1', ...spoken },
          body: JSON.stringify(body),
        }
      : { headers: spoken },
  );
  const data = await res.json().catch(() => null);
  if (!res.ok || !data)
    throw Object.assign(new Error(data?.error ? tr(data.error) : 'Serviço indisponível. Tente novamente.'), {
      status: res.status,
      data: data || {},
    });
  return data;
}
export function Store({ children }) {
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  const [localLikes, setLikes] = useState(() => {
    try {
      const row = JSON.parse(localStorage.getItem('nostay-likes'));
      return Array.isArray(row) ? row : [];
    } catch {
      return [];
    }
  });
  const [currency, pickCurrency] = useState(preferredCurrency);
  const setCurrency = (code) => {
    pickCurrency(code);
    try {
      localStorage.setItem('vemora-currency', code);
    } catch {}
  };
  const seq = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++seq.current;
    try {
      const next = await request('state');
      // Sample listings come with the product, so their names follow the language too.
      if (lang !== 'pt')
        next.list = next.list.map((s) =>
          s.demo && !(next.user && s.owner === next.user.id) ? { ...s, name: tr(s.name), area: tr(s.area), source: { name: s.name, area: s.area } } : s,
        );
      if (seq.current === id) {
        setData(next);
        setError('');
      }
      return next;
    } catch {
      if (seq.current === id) setError('Não foi possível consultar a disponibilidade.');
    }
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    const t = setInterval(refresh, 60000);
    return () => {
      window.removeEventListener('focus', refresh);
      clearInterval(t);
    };
  }, [refresh]);
  const likes=data?.user?data.likes:localLikes;
  async function toggle(id) {
    if(data?.user){
      try{await request('favorites',{stayId:id,saved:!likes.includes(id)});await refresh();}
      catch(e){setError(e.message)}
      return;
    }
    const next = likes.includes(id) ? likes.filter((x) => x !== id) : likes.concat(id);
    setLikes(next);
    localStorage.setItem('nostay-likes', JSON.stringify(next));
  }
  return (
    <Site.Provider value={{ ...data, currency, setCurrency, refresh, likes, localLikes, toggle }}>
      {error && (
        <div role="alert" className="status-bar">
          {error} <button onClick={refresh}>Tentar novamente</button>
        </div>
      )}
      {data?.user&&<PaymentNotices key={data.user.id} user={data.user} request={request}/>}
      {data ? children : !error && <p className="status-bar">Consultando estadias…</p>}
    </Site.Provider>
  );
}
export function Like({ id }) {
  const { likes, toggle } = useSite();
  return (
    <button
      className="like"
      aria-pressed={likes.includes(id)}
      aria-label={likes.includes(id) ? 'Remover dos favoritos' : 'Salvar nos favoritos'}
      onClick={() => toggle(id)}
    >
      <Heart size={20} fill={likes.includes(id) ? '#da3455' : 'white'} />
    </button>
  );
}
export function Modal({ title, close, children, kind = '' }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={'sheet ' + kind}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div>
        <header>
          <strong>{title}</strong>
          <button aria-label="Fechar" onClick={close}>
            <X size={21} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
