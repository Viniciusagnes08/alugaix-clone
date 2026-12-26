// Panel pages: visits and demand by city, social profile and founding hosts, health of the system.
import React, { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Download, ExternalLink } from 'lucide-react';
import { useAdmin } from './Admin';
import { request } from './Store';
import { countryName } from './places';
import './payments.css';
import './growth.css';

const number = (n) => n.toLocaleString('pt-BR');
const stamp = (t) => new Date(t).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const day = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('pt-BR', { timeZone: 'UTC' });
const size = (n) => (n > 1e6 ? (n / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');

function usePage(route) {
  const [data, setData] = useState(null),
    [problem, setProblem] = useState({}),
    [busy, setBusy] = useState(false);
  const load = () =>
    request(route).then(
      (d) => setData(d),
      (e) => setProblem({ load: e.message }),
    );
  useEffect(() => {
    load();
  }, [route]);
  async function act(key, run) {
    if (busy) return;
    setBusy(true);
    setProblem({});
    try {
      await run();
      await load();
      return true;
    } catch (e) {
      setProblem({ [key]: e.message, code: e.data?.mfaRequired ? key : '' });
    } finally {
      setBusy(false);
    }
  }
  return { data, problem, busy, act };
}

const guestSteps = [
  ['visit', 'Entraram no site'],
  ['search', 'Fizeram uma busca'],
  ['stay', 'Abriram um imóvel'],
  ['dates', 'Escolheram datas'],
  ['reserve', 'Reservaram'],
];
const hostSteps = [
  ['host', 'Viram a página do anfitrião'],
  ['start', 'Abriram o cadastro'],
  ['listed', 'Enviaram o imóvel'],
];
const sourceNames = { direto: 'Direto ou não informado', instagram: 'Instagram', facebook: 'Facebook', google: 'Google', whatsapp: 'WhatsApp', email: 'E-mail', outro: 'Outros sites' };

function Steps({ list, data }) {
  const top = Math.max(1, ...list.map(([k]) => data[k]));
  return (
    <ol className="grow-steps">
      {list.map(([key, label], i) => {
        const before = i && data[list[i - 1][0]];
        return (
          <li key={key}>
            <span>{label}</span>
            <i style={{ width: (100 * data[key]) / top + '%' }} />
            <span>
              <b>{number(data[key])}</b> {before && data[key] <= before ? <small>{Math.round((100 * data[key]) / before)}%</small> : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
export function Visits() {
  const [days, setDays] = useState(30);
  const { data, problem } = usePage('admin/visits?days=' + days);
  if (!data) return <p>{problem.load || 'Carregando…'}</p>;
  const { steps } = data;
  return (
    <div className="grow">
      <div className="controls">
        {[7, 30, 90].map((n) => (
          <button key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
            {n} dias
          </button>
        ))}
      </div>
      {!data.since && (
        <section className="box">
          <h2>Ainda não há visitas contadas</h2>
          <p>A contagem começou com esta versão. As visitas da equipe não entram.</p>
        </section>
      )}
      <div className="grow-two">
        <section className="box">
          <h2>Quem quer viajar</h2>
          <p>A porcentagem mostra quantos passaram da etapa anterior para esta.</p>
          <Steps list={guestSteps} data={{ ...steps }} />
        </section>
        <section className="box">
          <h2>Quem quer anunciar</h2>
          <p>Do interesse até o envio do imóvel para a sua aprovação.</p>
          <Steps list={hostSteps} data={steps} />
        </section>
      </div>
      <section className="box">
        <h2>De onde vieram</h2>
        {data.sources.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Origem</th>
                  <th>Visitas</th>
                  <th>Imóveis abertos</th>
                  <th>Reservas</th>
                  <th>Página do anfitrião</th>
                  <th>Imóveis enviados</th>
                </tr>
              </thead>
              <tbody>
                {data.sources.map((s) => (
                  <tr key={s.source}>
                    <td>{sourceNames[s.source]}</td>
                    <td>{number(s.visit)}</td>
                    <td>{number(s.stay)}</td>
                    <td>{number(s.reserve)}</td>
                    <td>{number(s.host)}</td>
                    <td>{number(s.listed)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Nenhuma visita neste período.</p>
        )}
        <p className="method">
          Para separar uma campanha, use o link com a origem no fim, como <code>/proprietarios?utm_source=instagram</code>.
        </p>
      </section>
      <div className="grow-two">
        <section className="box">
          <h2>Imóveis mais vistos</h2>
          {data.stays.length ? (
            <ul className="pay-lines">
              {data.stays.map((s) => (
                <li key={s.id}>
                  <span>
                    <a href={'/imovel/' + s.id} target="_blank" rel="noreferrer">
                      {s.name}
                    </a>
                  </span>
                  <b>{number(s.views)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p>Nenhum imóvel aberto neste período.</p>
          )}
        </section>
        <section className="box">
          <h2>Cidades com gente esperando</h2>
          <p>Pessoas que pediram aviso. São bons lugares para procurar anfitriões.</p>
          {data.cities.length > 0 && (
            <ul className="pay-lines">
              {data.cities.map((c) => (
                <li key={c.country + c.city}>
                  <span>
                    {c.city}, {countryName(c.country)}
                  </span>
                  <b>{number(c.n)}</b>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <p className="method">
        Os números são somas, sem identificar ninguém. Uma pessoa que volta em outro dia conta de novo, e quem pede ao navegador para não ser
        medido fica de fora.
      </p>
    </div>
  );
}

export function Outreach() {
  const { site, setNotice } = useAdmin();
  const { data, problem, busy, act } = usePage('admin/growth');
  if (!data) return <p>{problem.load || 'Carregando…'}</p>;
  const save = (key, body, said) =>
    act(key, async () => {
      await request('admin/growth', { action: key, ...body });
      await site.refresh();
      setNotice(said);
    });
  const f = data.founders;
  return (
    <div className="grow">
      <section className="box">
        <h2>Instagram</h2>
        <p>
          O perfil aparece no rodapé do site. Na bio, use o link <code>{location.origin}/proprietarios?utm_source=instagram</code> para trazer
          anfitriões e ver quantos vieram de lá.
        </p>
        <form
          className="pay-form"
          onSubmit={(e) => {
            e.preventDefault();
            save('instagram', Object.fromEntries(new FormData(e.currentTarget)), 'Instagram salvo');
          }}
        >
          <label className="wide">
            Nome do perfil
            <input name="handle" key={data.instagram} defaultValue={data.instagram} maxLength={120} placeholder="Deixe vazio para não mostrar" />
          </label>
          {problem.instagram && <p role="alert">{problem.instagram}</p>}
          <div className="controls">
            <button className="primary" disabled={busy}>
              Salvar perfil
            </button>
            {data.instagram && (
              <a href={'https://www.instagram.com/' + data.instagram + '/'} target="_blank" rel="noreferrer">
                Conferir perfil <ExternalLink size={14} aria-hidden="true" />
              </a>
            )}
          </div>
        </form>
      </section>
      <section className="box">
        <h2>Anfitriões fundadores</h2>
        <p>
          Comissão menor para os primeiros anfitriões. Ela é garantida quando a pessoa envia o primeiro imóvel, e os meses contam da
          publicação. A comissão padrão hoje é {number(data.standard)}%. Desligar a oferta não muda quem já entrou.
        </p>
        <form
          key={JSON.stringify(f)}
          className="pay-form"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Object.fromEntries(new FormData(e.currentTarget));
            save(
              'founders',
              { on: v.on === 'on', commission: Number(v.commission), months: Number(v.months), seats: Number(v.seats) },
              'Oferta de fundadores salva',
            );
          }}
        >
          <label>
            Comissão de fundador (%)
            <input name="commission" type="number" min="0" step="0.01" required defaultValue={f?.commission} />
          </label>
          <label>
            Meses com essa comissão
            <input name="months" type="number" min="1" max="36" required defaultValue={f?.months} />
          </label>
          <label>
            Número de vagas
            <input name="seats" type="number" min="1" max="1000" required defaultValue={f?.seats} />
          </label>
          <label className="check wide">
            <input name="on" type="checkbox" defaultChecked={!!f?.on} />
            Mostrar a oferta no site
          </label>
          {problem.founders && <p role="alert">{problem.founders}</p>}
          <div className="controls">
            <button className="primary" disabled={busy}>
              Salvar oferta
            </button>
          </div>
        </form>
        {data.list.length > 0 && (
          <ul className="pay-lines">
            {data.list.map((p) => (
              <li key={p.user}>
                <span>
                  <b>{p.name}</b>
                  <small>Entrou em {stamp(p.joined)}</small>
                </span>
                <span>
                  <b>{number(p.commission)}%</b>
                  <small>{p.until ? 'Até ' + day(p.until) : `${p.months} meses após publicar`}</small>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function Health() {
  const { setNotice } = useAdmin();
  const { data, problem, busy, act } = usePage('admin/care');
  if (!data) return <p>{problem.load || 'Carregando…'}</p>;
  async function download(date, mfaCode) {
    const res = await fetch('/api/admin/care/copy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Nostay': '1' },
      body: JSON.stringify({ day: date, mfaCode }),
    });
    if (!res.ok) {
      const info = await res.json().catch(() => ({}));
      throw Object.assign(new Error(info.error || 'Não foi possível baixar.'), { data: info });
    }
    const url = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href: url, download: `vemora-${date}.sqlite.gz` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const stored = data.backups.filter((b, i) => b.stored && data.backups.findIndex((x) => x.day === b.day && x.ok) === i);
  const failed = data.backups[0] && !data.backups[0].ok;
  const open = data.alerts.filter((a) => !a.closed),
    past = data.alerts.filter((a) => a.closed);
  return (
    <div className="grow">
      <section className="box">
        <h2>Avisos</h2>
        {open.length ? (
          open.map((a) => (
            <div className="grow-alert" key={a.opened + a.text}>
              <CircleAlert size={20} />
              <span>
                {a.text}
                <small>Desde {stamp(a.opened)}</small>
              </span>
            </div>
          ))
        ) : (
          <div className="grow-alert ok">
            <CircleCheck size={20} />
            <span>Tudo funcionando. Você recebe um aviso se a cópia, os envios ou as rotinas falharem.</span>
          </div>
        )}
        <p className="method">
          O aviso chega ao seu celular quando as notificações estão ligadas em Minha conta, e por e-mail quando o canal estiver configurado. Se
          o site inteiro sair do ar, quem avisa é o GitHub, por e-mail, porque o site não consegue avisar da própria queda.
        </p>
        {past.length > 0 && (
          <details>
            <summary>Avisos resolvidos</summary>
            {past.map((a) => (
              <div className="grow-alert ok" key={a.opened + a.text}>
                <CircleCheck size={20} />
                <span>
                  {a.text}
                  <small>
                    De {stamp(a.opened)} a {stamp(a.closed)}
                  </small>
                </span>
              </div>
            ))}
          </details>
        )}
      </section>
      <section className="box">
        <h2>Cópias dos dados</h2>
        <p>
          Uma cópia por dia, conferida depois de pronta, com as últimas {data.keepDays} guardadas no servidor. As fotos de documentos não
          entram. Baixe uma de vez em quando e guarde fora do servidor, em lugar protegido: ela contém os dados de todos os clientes.
        </p>
        {failed && <p role="alert">A última tentativa, em {stamp(data.backups[0].at)}, falhou. O sistema tenta de novo a cada hora.</p>}
        {!data.copies && <p role="alert">O servidor ainda não tem uma pasta definida para as cópias.</p>}
        {problem.now && <p role="alert">{problem.now}</p>}
        {problem.copy && <p role="alert">{problem.copy}</p>}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const code = new FormData(e.currentTarget).get('mfaCode') || undefined,
              date = e.nativeEvent.submitter?.value;
            if (date) act('copy', () => download(date, code)).then((ok) => ok && setNotice('Cópia baixada'));
          }}
        >
          {problem.code === 'copy' && (
            <label className="pay-form">
              Código do aplicativo autenticador
              <input name="mfaCode" inputMode="numeric" autoComplete="one-time-code" maxLength={40} required autoFocus />
            </label>
          )}
          <ul className="pay-lines">
            {stored.map((b) => (
              <li key={b.day}>
                <span>
                  <b>{day(b.day)}</b>
                  <small>
                    Feita em {stamp(b.at)} · {size(b.size)}
                  </small>
                </span>
                <button value={b.day} disabled={busy}>
                  <Download size={15} aria-hidden="true" /> Baixar
                </button>
              </li>
            ))}
          </ul>
        </form>
        {data.copies && (
          <div className="controls">
            <button
              className="primary"
              disabled={busy}
              onClick={() => act('now', () => request('admin/care', {})).then((ok) => ok && setNotice('Cópia feita'))}
            >
              Fazer cópia agora
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
