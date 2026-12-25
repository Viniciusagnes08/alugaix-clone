import React, { useEffect, useState } from 'react';
import { BadgeCheck, ExternalLink, Flag, ShieldCheck } from 'lucide-react';
import { request, useSite } from './Store';
import { useAdmin } from './Admin';
import { stamp } from './GuestCenter';
import { countryName } from './places';
import { documentKinds, refusalReasons } from './reasons';
import './safety.css';

const views = { front: 'Frente', back: 'Verso', selfie: 'Com o documento' };
const identityStates = { sent: 'Aguardando', ok: 'Verificada', refused: 'Recusada' };
const reportStates = { open: 'Aberta', paused: 'Anúncio pausado', kept: 'Mantido no ar' };

function useList(route) {
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const load = () =>
    request(route)
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  async function act(body) {
    setBusy(true);
    setError('');
    try {
      await request(route, body);
      await load();
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { data, error, busy, act };
}

function Document({ item, busy, act }) {
  const [images, setImages] = useState(null),
    [error, setError] = useState('');
  async function show() {
    try {
      const sides = Object.keys(views).filter((s) => s !== 'back' || item.hasBack);
      const files = [];
      for (const side of sides) files.push([side, (await request(`admin/identity/${item.user}/${side}`)).image]);
      setImages(files);
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <article className="safe-item">
      <div className="safe-top">
        <div>
          <b>{item.name}</b>
          <small>
            Conta: {item.account} · {item.email} · {item.listings} {item.listings === 1 ? 'imóvel' : 'imóveis'}
          </small>
          <small>
            {documentKinds[item.kind]} · {countryName(item.country, 'pt-BR')} · enviado em {stamp(item.sent)}
          </small>
        </div>
        <span className={'badge ' + (item.state === 'refused' ? 'off' : '')}>{identityStates[item.state]}</span>
      </div>
      {item.reason && <p>Motivo: {item.reason}</p>}
      {item.state === 'sent' && (
        <>
          {!images ? (
            <button onClick={show}>Ver documento</button>
          ) : (
            <div className="safe-photos">
              {images.map(([side, src]) => (
                <figure key={side}>
                  <img src={src} alt={views[side]} />
                  <figcaption>{views[side]}</figcaption>
                </figure>
              ))}
            </div>
          )}
          {images && (
            <form
              className="safe-decide"
              onSubmit={(e) => {
                e.preventDefault();
                act({ user: item.user, action: 'refuse', reason: new FormData(e.currentTarget).get('reason') });
              }}
            >
              <button type="button" className="primary" disabled={busy} onClick={() => act({ user: item.user, action: 'approve' })}>
                Confirmar identidade
              </button>
              <select name="reason" aria-label="Motivo da recusa" required defaultValue="">
                <option value="" disabled>
                  Motivo da recusa
                </option>
                {Object.entries(refusalReasons)
                  .filter(([k]) => k !== 'prazo')
                  .map(([key, text]) => (
                    <option key={key} value={key}>
                      {text}
                    </option>
                  ))}
              </select>
              <button disabled={busy}>Recusar</button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </article>
  );
}

function Identities() {
  const { data, error, busy, act } = useList('admin/identity');
  return (
    <section className="box">
      <header>
        <h2>
          <ShieldCheck size={18} /> Identidade dos anfitriões
        </h2>
      </header>
      <p>Compare o nome, a foto e a validade. Cada consulta fica registrada em Atividade, e as fotos são apagadas assim que você decide.</p>
      {data && !data.available && <p role="alert">O servidor precisa da variável NOSTAY_MFA_KEY para receber documentos.</p>}
      {error && <p role="alert">{error}</p>}
      {data?.list.map((item) => (
        <Document key={item.user + '-' + item.sent + item.state} {...{ item, busy, act }} />
      ))}
      {data && !data.list.length && (
        <div className="quiet">
          <BadgeCheck />
          Nenhum documento enviado.
        </div>
      )}
    </section>
  );
}

function ReportsQueue() {
  const { refresh } = useAdmin();
  const { data, error, busy, act } = useList('admin/reports');
  return (
    <section className="box">
      <header>
        <h2>
          <Flag size={18} /> Denúncias de anúncios
        </h2>
      </header>
      <p>Pausar tira o anúncio das buscas e o devolve para análise em Imóveis. As reservas feitas continuam. O anfitrião é avisado, sem saber quem denunciou.</p>
      {error && <p role="alert">{error}</p>}
      {data?.list.map((r) => (
        <article className="safe-item" key={r.id}>
          <div className="safe-top">
            <div>
              <b>
                {r.reasonLabel} · {r.listing} #{r.stay}
              </b>
              <small>
                {stamp(r.created)} · {[r.person, r.email].filter(Boolean).join(' · ') || 'Sem identificação'}
              </small>
            </div>
            <span className={'badge ' + (r.state === 'open' ? '' : 'off')}>{reportStates[r.state]}</span>
          </div>
          <p className="safe-text">{r.body}</p>
          {r.note && <p>Nota da equipe: {r.note}</p>}
          {r.state === 'open' && (
            <form
              className="safe-decide"
              onSubmit={async (e) => {
                e.preventDefault();
                const action = e.nativeEvent.submitter.value;
                if (action === 'pause' && !window.confirm(`Pausar ${r.listing}? Ele sai das buscas até a equipe publicar de novo.`)) return;
                if (await act({ id: r.id, action, note: new FormData(e.currentTarget).get('note') })) refresh();
              }}
            >
              <input name="note" maxLength="500" placeholder="Nota interna (opcional)" aria-label="Nota interna" />
              <button value="pause" className="primary" disabled={busy}>
                Pausar anúncio
              </button>
              <button value="keep" disabled={busy}>
                Manter no ar
              </button>
              <a className="button-link" href={'/imovel/' + r.stay} target="_blank" rel="noreferrer">
                <ExternalLink size={15} /> Ver anúncio
              </a>
            </form>
          )}
        </article>
      ))}
      {data && !data.list.length && (
        <div className="quiet">
          <Flag />
          Nenhuma denúncia.
        </div>
      )}
    </section>
  );
}

export default function Safety() {
  const { user } = useSite();
  return (
    <div className="safe-page">
      {!!user.master && <Identities />}
      <ReportsQueue />
    </div>
  );
}
