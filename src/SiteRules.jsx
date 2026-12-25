// Panel page of the master: company data, withdrawal period and the terms of use.
import React, { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, ExternalLink } from 'lucide-react';
import { useAdmin } from './Admin';
import { request } from './Store';
import { Prose } from './Terms';
import './payments.css';

const tongues = [
  ['pt', 'Português'],
  ['en', 'Inglês'],
  ['es', 'Espanhol'],
];
const day = (stamp) => new Date(stamp).toLocaleDateString('pt-BR');

export function SiteRules() {
  const { setNotice, site } = useAdmin();
  const [data, setData] = useState(null),
    [texts, setTexts] = useState(null),
    [tongue, setTongue] = useState('pt'),
    [preview, setPreview] = useState(false),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState({});
  async function load() {
    const next = await request('admin/site');
    setData(next);
    setTexts(next.texts);
  }
  useEffect(() => {
    load().catch((e) => setProblem({ load: e.message }));
  }, []);
  async function send(action, body, said) {
    if (busy) return;
    setBusy(true);
    setProblem({});
    try {
      await request('admin/site', { action, ...body });
      await Promise.all([load(), site.refresh()]);
      setNotice(said);
    } catch (e) {
      setProblem({ [action]: e.message });
    } finally {
      setBusy(false);
    }
  }
  if (!data) return <p>{problem.load || 'Carregando…'}</p>;
  const changed = JSON.stringify(texts) !== JSON.stringify(data.texts);
  const steps = [
    [!!data.company, 'Dados da empresa'],
    [data.withdrawal > 0, 'Prazo de arrependimento'],
    [!data.standard, 'Texto revisado por você e por um advogado'],
  ];
  return (
    <div className="site-rules">
      <section className="box pay-status on">
        <div>
          <h2>Termos de uso, versão {data.version}</h2>
          <p>
            Publicada em {day(data.published)}. {data.accepted === 1 ? '1 pessoa aceitou' : data.accepted + ' pessoas aceitaram'} esta
            versão.{' '}
            <a href="/termos" target="_blank" rel="noreferrer">
              Ver a página <ExternalLink size={14} aria-hidden="true" />
            </a>
          </p>
        </div>
        <ul>
          {steps.map(([ok, text]) => (
            <li key={text} className={ok ? 'done' : ''}>
              {ok ? <CircleCheck size={17} /> : <CircleAlert size={17} />} {text}
            </li>
          ))}
        </ul>
      </section>
      <section className="box">
        <h2>Dados da empresa</h2>
        <p>Aparecem no começo dos termos, para o cliente saber com quem está contratando.</p>
        <form
          key={'c' + data.version}
          className="pay-form"
          onSubmit={(e) => {
            e.preventDefault();
            send('company', Object.fromEntries(new FormData(e.currentTarget)), 'Dados da empresa salvos');
          }}
        >
          {[
            ['name', 'Razão social ou nome completo', 120],
            ['document', 'CNPJ ou CPF', 40],
            ['address', 'Endereço', 200],
            ['email', 'E-mail de contato', 254],
          ].map(([key, text, max]) => (
            <label key={key} className={key === 'address' ? 'wide' : ''}>
              {text}
              <input name={key} required maxLength={max} type={key === 'email' ? 'email' : 'text'} defaultValue={data.company?.[key]} />
            </label>
          ))}
          {problem.company && <p role="alert">{problem.company}</p>}
          <div className="controls">
            <button className="primary" disabled={busy}>
              Salvar dados
            </button>
          </div>
        </form>
      </section>
      <section className="box">
        <h2>Prazo de arrependimento</h2>
        <p>
          Quem reserva pode desistir neste prazo, antes da entrada, e receber tudo de volta, em qualquer política. O Código de Defesa do
          Consumidor (artigo 49) prevê 7 dias para contratos feitos pela internet, e há decisões diferentes sobre hospedagem. Confirme com
          seu advogado antes de reduzir.
        </p>
        <form
          key={'w' + data.version}
          className="pay-form"
          onSubmit={(e) => {
            e.preventDefault();
            send('withdrawal', { days: Number(new FormData(e.currentTarget).get('days')) }, 'Prazo salvo');
          }}
        >
          <label>
            Dias depois da reserva
            <input name="days" type="number" min="0" max="30" required defaultValue={data.withdrawal} />
          </label>
          {problem.withdrawal && <p role="alert">{problem.withdrawal}</p>}
          <div className="controls">
            <button disabled={busy}>Salvar prazo</button>
          </div>
        </form>
      </section>
      <section className="box">
        <h2>Texto dos termos</h2>
        <p>
          O texto padrão é um ponto de partida. Peça a revisão de um advogado antes de receber hóspedes reais. Cada mudança vira uma versão
          nova, e quem reservar ou anunciar depois aceita a versão atual.
        </p>
        <div className="controls">
          {tongues.map(([key, text]) => (
            <button key={key} aria-pressed={tongue === key} onClick={() => setTongue(key)}>
              {text}
            </button>
          ))}
          <button aria-pressed={preview} onClick={() => setPreview(!preview)}>
            {preview ? 'Voltar a editar' : 'Ver como fica'}
          </button>
        </div>
        {preview ? (
          <div className="terms-page terms-preview">
            <Prose text={texts[tongue]} />
          </div>
        ) : (
          <textarea
            aria-label="Texto dos termos"
            className="terms-text"
            rows={22}
            value={texts[tongue]}
            onChange={(e) => setTexts({ ...texts, [tongue]: e.target.value })}
          />
        )}
        <p className="method">
          Comece uma seção com ## e um item de lista com - (hífen). Os campos {'{empresa}'} e {'{arrependimento}'} são preenchidos com os
          dados salvos acima.
        </p>
        {(problem.terms || problem.standard) && <p role="alert">{problem.terms || problem.standard}</p>}
        <div className="controls">
          <button className="primary" disabled={busy || !changed} onClick={() => send('terms', texts, 'Nova versão publicada')}>
            Publicar nova versão
          </button>
          {changed && <button onClick={() => setTexts(data.texts)}>Desfazer mudanças</button>}
          {!data.standard && (
            <button
              disabled={busy}
              onClick={() => window.confirm('Voltar ao texto padrão nos três idiomas?') && send('standard', {}, 'Texto padrão publicado')}
            >
              Voltar ao texto padrão
            </button>
          )}
        </div>
      </section>
      <section className="box">
        <h2>Versões publicadas</h2>
        <ul className="pay-lines">
          {data.history.map((v) => (
            <li key={v.version}>
              <span>
                <b>Versão {v.version}</b>
                <small>{v.note}</small>
              </span>
              <span>
                <b>{day(v.published)}</b>
                <small>{v.name || 'Sistema'}</small>
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
