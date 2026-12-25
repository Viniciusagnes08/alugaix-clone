import React, { useState } from 'react';
import { Campaigns, Channels, LanguageTabs, Preview, filled } from './Messaging';
import {
  Bell,
  Mail,
  MessagesSquare,
  CalendarSync,
  Clock,
  Activity,
  MessageSquare,
  Star,
  ArrowUpRight,
  RefreshCw,
  Link2,
  FileUp,
  Download,
  Check,
  ChevronRight,
  Smartphone,
  Eye,
  EyeOff,
  TriangleAlert,
} from 'lucide-react';
import { useAdmin } from './Admin';
import { useMessages, stamp } from './GuestCenter';
import { Modal, request } from './Store';
import { hideReasons } from './reasons';
import { br } from './reports';
import { Export } from './Insights';

const states = {
  waiting: 'Agendada',
  preview: 'Simulação',
  published: 'Publicada',
  accepted: 'Aceita pelo serviço',
  retry: 'Nova tentativa',
  failed: 'Falhou',
  check: 'Conferir envio',
  sending: 'Enviando',
  skipped: 'Ignorada',
};
const channels = { email: Mail, whatsapp: MessagesSquare, inbox: Bell, push: Smartphone };
const receipts = { sent: 'Enviada', delivered: 'Entregue', read: 'Lida', failed: 'Não entregue' };
const tabs = ['Mensagens', 'Regras', 'Check-in', 'Avaliações', 'Calendários', 'Campanhas', 'Canais'];
function Summary({ items }) {
  return (
    <div className="kpis">
      {items.map(([Icon, name, v]) => (
        <section className="box" key={name}>
          <span>
            <Icon size={16} />
            {name}
          </span>
          <strong>{v}</strong>
        </section>
      ))}
    </div>
  );
}
function StayPicker({ list, id, choose }) {
  return (
    <select aria-label="Escolher imóvel" value={id} onChange={(e) => choose(+e.target.value)}>
      {list.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} · {s.city}
        </option>
      ))}
    </select>
  );
}
function Logs({ model, save }) {
  const {
    data: { list, names },
    busy,
    error,
    setError,
  } = model;
  const { users, data } = useAdmin();
  const [channel, channelFilter] = useState(''),
    [stage, filter] = useState(''),
    [picked, pick] = useState(null),
    [q, search] = useState('');
  const close = () => {
    pick(null);
    setError('');
  };
  const rows = list.filter(
    (j) =>
      (!channel || j.channel === channel) &&
      (!stage || j.state === stage) &&
      [j.booking, j.title, users[j.recipient]?.name].join(' ').toLowerCase().includes(q.toLowerCase()),
  );
  const trouble = (j) => ['failed', 'check'].includes(j.state);
  return (
    <>
      <Summary
        items={[
          [Clock, 'Agendadas', list.filter((j) => j.state === 'waiting').length],
          [Bell, 'Publicadas no site', list.filter((j) => j.state === 'published').length],
          [ArrowUpRight, 'Aceitas externamente', list.filter((j) => j.state === 'accepted').length],
          [TriangleAlert, 'Exigem revisão', list.filter(trouble).length],
        ]}
      />
      <section className="box">
        <header>
          <h2>Fila de mensagens</h2>
          <div className="controls">
            <input
              type="search"
              aria-label="Buscar mensagem"
              placeholder="Pessoa, assunto ou reserva"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            <select value={channel} aria-label="Canal" onChange={(e) => channelFilter(e.target.value)}>
              <option value="">Todos os canais</option>
              {Object.entries(names).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select value={stage} aria-label="Situação" onChange={(e) => filter(e.target.value)}>
              <option value="">Todas as situações</option>
              {Object.entries(states).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <Export
              name="mensagens"
              rows={[
                ['Reserva', 'Canal', 'Assunto', 'Situação', 'Agendada', 'Atualizada', 'Informação'],
                ...rows.map((j) => [
                  j.booking,
                  names[j.channel],
                  j.title,
                  states[j.state],
                  stamp(j.scheduled),
                  stamp(j.updated),
                  j.info,
                ]),
              ]}
            />
          </div>
        </header>
        <div className="scroll records">
          <table>
            <thead>
              <tr>
                {['Assunto', 'Destinatário', 'Canal', 'Situação', 'Horário', 'Ações'].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((j) => (
                <tr key={j.id}>
                  <td data-label="Assunto">
                    <b>{j.title}</b>
                    <small>{j.booking ? '#' + j.booking.slice(0, 8) : j.kind === 'campaign' ? 'Campanha' : 'Aviso'}</small>
                  </td>
                  <td data-label="Destinatário">{users[j.recipient]?.name}<small>{j.audience||'Viajante'}</small></td>
                  <td data-label="Canal">{names[j.channel]}</td>
                  <td data-label="Situação">
                    <span className={'badge ' + (trouble(j) || j.state === 'skipped' ? 'off' : '')}>
                      {receipts[j.receipt] || states[j.state]}
                    </span>
                  </td>
                  <td data-label="Horário">
                    {stamp(['waiting', 'retry'].includes(j.state) ? j.due : j.updated)}
                  </td>
                  <td data-label="Ações">
                    <button onClick={() => pick(j)}>
                      Detalhes <ChevronRight size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <div className="quiet">
            <Mail />
            <b>Sem mensagens nesta seleção</b>
            <span>As próximas reservas vão gerar mensagens de acordo com as regras ativas.</span>
          </div>
        )}
        <p className="method">
          Até 1.500 mensagens. O horário de Brasília indica o próximo envio ou a última atualização.
          No WhatsApp, a situação mostra entrega e leitura. No e-mail, mostra o aceite do servidor.
        </p>
      </section>
      {picked && (
        <Modal kind="ops editbox" title={picked.title} close={close}>
          <p>
            {names[picked.channel]} · {receipts[picked.receipt] || states[picked.state]} · {users[picked.recipient]?.name}
          </p>
          <p>
            {
              data.listings.find(
                (s) => s.id === data.bookings.find((b) => b.id === picked.booking)?.stayId,
              )?.name
            }
          </p>
          <p className="sample">{picked.body || 'Sem prévia disponível.'}</p>
          <p>
            Agendada para {stamp(picked.scheduled)} · {picked.attempts} tentativa(s)
          </p>
          <p>{picked.info}</p>
          {trouble(picked) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (await save({ action: 'retry', id: picked.id })) close();
              }}
            >
              <label className="check">
                <input type="checkbox" required />
                Conferi no provedor que esta mensagem não foi enviada.
              </label>
              <button disabled={busy} className="primary">
                Agendar nova tentativa
              </button>
            </form>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </>
  );
}
function Rules({ model, save }) {
  const [rule, pick] = useState(null),
    [audience, setAudience] = useState('Viajante');
  const {
    data: { rules, names },
    setError,
  } = model;
  const close = () => {
    pick(null);
    setError('');
  };
  return (
    <>
      <section className="box">
        <header>
          <h2>Regras de comunicação</h2>
        </header>
        <p>
          Cada mensagem sai no idioma em que a pessoa usa o site. E-mails de reserva vão para todos, e cada um pode desligar. WhatsApp vai só para quem autorizou.
        </p>
        <div className="lang-tabs" role="group" aria-label="Quem recebe">
          {['Viajante', 'Anfitrião', 'Equipe'].map((a) => (
            <button key={a} aria-pressed={a === audience} onClick={() => setAudience(a)}>
              {a}
            </button>
          ))}
        </div>
        {rules
          .filter((r) => r.audience === audience)
          .sort((a, b) => a.money - b.money)
          .map((r) => (
            <div className="flow-row" key={r.kind}>
              <div>
                <b>{r.title}</b>
                <small>{r.body}</small>
                {['reminder', 'checkin', 'checkout'].includes(r.kind) && (
                  <small>{r.days + ' dia(s) antes ' + (r.kind === 'checkout' ? 'da saída' : 'da entrada')}</small>
                )}
              </div>
              <div className="channel-tags">
                {Object.entries(channels).map(
                  ([k, Icon]) =>
                    (k === 'inbox' ? r.audience === 'Viajante' && !r.kind.startsWith('notice_') && !r.kind.startsWith('chat_') : !!r[k]) && (
                      <span title={names[k]} key={k}>
                        <Icon size={16} />
                        {names[k]}
                      </span>
                    ),
                )}
              </div>
              <span className={'badge ' + (r.enabled ? '' : 'off')}>{r.enabled ? 'Ativa' : 'Pausada'}</span>
              <button onClick={() => pick(r)}>Editar</button>
            </div>
          ))}
        <p className="method">Uma regra pausada ignora os eventos que vencem durante a pausa.</p>
      </section>
      {rule && <RuleEditor key={rule.kind} rule={rule} model={model} save={save} close={close} />}
    </>
  );
}
function RuleEditor({ rule, model, save, close }) {
  const { names, samples, openLabel } = model.data;
  const list = ['pt', 'en', 'es'].filter((l) => l === 'pt' || rule.titles[l]);
  const [lang, setLang] = useState('pt'),
    [texts, setTexts] = useState(rule.texts),
    [view, setView] = useState('email');
  const text = texts[lang] || texts.pt;
  const shown = texts[lang] ? lang : 'pt';
  return (
    <Modal kind="ops editbox campaign-box" title={rule.title} close={close}>
      <form
        className="campaign-edit"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          if (
            await save({
              action: 'routine',
              kind: rule.kind,
              days: Number(f.get('days') || 0),
              body: texts.pt,
              en: texts.en,
              es: texts.es,
              enabled: f.has('enabled'),
              email: f.has('email'),
              whatsapp: f.has('whatsapp'),
            })
          )
            close();
        }}
      >
        <div className="campaign-fields">
          <label className="check">
            <input type="checkbox" name="enabled" defaultChecked={!!rule.enabled} />
            Regra ativa
          </label>
          {['reminder', 'checkin', 'checkout'].includes(rule.kind) && (
            <label>
              Dias de antecedência
              <input name="days" type="number" min="0" max="30" required defaultValue={rule.days} />
            </label>
          )}
          {list.length > 1 && <LanguageTabs value={lang} onChange={setLang} list={list} marks={{ en: !texts.en, es: !texts.es }} />}
          <label>
            Mensagem
            <textarea rows="5" maxLength="700" required={lang === 'pt'} value={texts[lang] || ''} onChange={(e) => setTexts({ ...texts, [lang]: e.target.value })} />
            <small>
              Campos: {rule.fields.map((k) => '{' + k + '}').join(', ')}
              {lang !== 'pt' && !texts[lang] ? '. Sem texto neste idioma, a pessoa recebe em português.' : ''}
            </small>
          </label>
          <b>Por onde sai</b>
          <div className="controls">
            {['email', 'whatsapp'].map((k) => (
              <label className="check" key={k}>
                <input type="checkbox" name={k} defaultChecked={!!rule[k]} />
                {names[k]}
              </label>
            ))}
          </div>
          <p className="method">Texto novo no WhatsApp precisa de aprovação da Meta. Envie em Canais. Até lá, vale o texto já aprovado.</p>
          {model.error && <p role="alert">{model.error}</p>}
          <button disabled={model.busy} className="primary">
            Salvar regra
          </button>
        </div>
        <div className="rule-preview">
          <div className="lang-tabs" role="group" aria-label="Prévia">
            {['email', 'whatsapp'].map((k) => (
              <button type="button" key={k} aria-pressed={view === k} onClick={() => setView(k)}>
                {names[k]}
              </button>
            ))}
          </div>
          <Preview
            channel={view}
            content={{ lang: shown, title: rule.titles[shown], text: filled(text, samples[shown]), button: openLabel[shown], path: { Viajante: '/viajante', Anfitrião: '/anfitriao', Equipe: '/admin' }[rule.audience] }}
          />
        </div>
      </form>
    </Modal>
  );
}
function Reviews({ model, save }) {
  const {
    users,
    data: { bookings },
    stays,
  } = useAdmin();
  const [pending, show] = useState(false),
    [hiding, setHiding] = useState(''),
    [busy, setBusy] = useState(false),
    [problem, setProblem] = useState('');
  const all = model.data.feedback;
  const items = all
    .filter((x) => !pending || !x.handled)
    .map((x) => ({ ...x, r: bookings.find((b) => b.id === x.booking) }))
    .filter((x) => x.r);
  const avg = all.length
    ? (all.reduce((v, x) => v + x.score, 0) / all.length).toLocaleString('pt-BR', {
        maximumFractionDigits: 2,
      })
    : '—';
  async function moderate(body) {
    setBusy(true);
    setProblem('');
    try {
      await request('admin/reviews', body);
      await model.load();
      setHiding('');
    } catch (e) {
      setProblem(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Summary
        items={[
          [Star, 'Nota média de 1 a 5', avg],
          [MessageSquare, 'Avaliações', all.length],
          [Eye, 'Com texto no anúncio', all.filter((x) => x.review && !x.hidden).length],
          [Activity, 'A revisar', all.filter((x) => !x.handled).length],
        ]}
      />
      <section className="box">
        <header>
          <h2>Avaliações dos hóspedes</h2>
          <div className="controls">
            <button onClick={() => show(!pending)}>{pending ? 'Ver todas' : 'Somente pendentes'}</button>
            <Export
              name="avaliacoes"
              rows={[
                ['Data', 'Reserva', 'Imóvel', 'Nota', 'Texto no anúncio', 'Resposta do anfitrião', 'Oculto por', 'Recado para a equipe', 'Revisada'],
                ...items.map((x) => [
                  stamp(x.created),
                  x.booking,
                  stays[x.r.stayId].name,
                  x.score,
                  x.review,
                  x.reply,
                  hideReasons[x.hidden] || '',
                  x.comment,
                  x.handled ? 'Sim' : 'Não',
                ]),
              ]}
            />
          </div>
        </header>
        <p>O texto da avaliação entra no anúncio na hora. Oculte só o que fere as regras: a nota continua na média e o hóspede vê o motivo.</p>
        {items.map((x) => (
          <section className="feedback-row" key={x.booking}>
            <div>
              <b>
                {x.score}/5 · {users[x.r.user]?.name}
              </b>
              <small>
                {stays[x.r.stayId].name} · {stamp(x.created)}
              </small>
              <p>{x.review || 'Sem texto para o anúncio'}</p>
              {x.hidden && (
                <p className="feedback-off">
                  <EyeOff size={15} /> Oculto do anúncio: {hideReasons[x.hidden]}
                </p>
              )}
              {x.reply && (
                <p>
                  <b>Resposta do anfitrião:</b> {x.reply}
                </p>
              )}
              {x.comment && (
                <p>
                  <b>Só para a equipe:</b> {x.comment}
                </p>
              )}
              {hiding === x.booking && (
                <form
                  className="feedback-hide"
                  onSubmit={(e) => {
                    e.preventDefault();
                    moderate({ action: 'hide', booking: x.booking, reason: new FormData(e.currentTarget).get('reason') });
                  }}
                >
                  <select name="reason" aria-label="Motivo" required defaultValue="">
                    <option value="" disabled>
                      Escolha o motivo
                    </option>
                    {Object.entries(hideReasons).map(([key, text]) => (
                      <option key={key} value={key}>
                        {text}
                      </option>
                    ))}
                  </select>
                  <button className="primary" disabled={busy}>
                    Ocultar
                  </button>
                  <button type="button" onClick={() => setHiding('')}>
                    Voltar
                  </button>
                </form>
              )}
              {hiding === x.booking && problem && <p role="alert">{problem}</p>}
            </div>
            <div className="controls">
              {x.review && !x.hidden && hiding !== x.booking && <button onClick={() => setHiding(x.booking)}>Ocultar texto</button>}
              {x.hidden && (
                <button disabled={busy} onClick={() => moderate({ action: 'show', booking: x.booking })}>
                  Mostrar de novo
                </button>
              )}
              <button
                disabled={model.busy}
                onClick={() => save({ action: 'handled', booking: x.booking, handled: !x.handled })}
              >
                {x.handled ? 'Reabrir' : 'Marcar como revisada'}
              </button>
            </div>
          </section>
        ))}
        {!items.length && (
          <div className="quiet">
            <Star />
            Nenhuma avaliação nesta seleção.
          </div>
        )}
      </section>
    </>
  );
}
function Calendars({ model, save, stay }) {
  const { calendar } = model.data;
  const [mode, change] = useState('file'),
    [token, setToken] = useState(''),
    [error, fail] = useState(''),
    [confirm, ask] = useState(null);
  const sources = calendar.sources.filter((s) => s.stay === stay);
  const shared = calendar.shares.includes(stay);
  const conflicts = calendar.conflicts.filter((c) => sources.some((s) => s.id === c.source));
  async function upload(form, source) {
    fail('');
    try {
      const f = new FormData(form);
      const file = f.get('file');
      if (file && file.size > 1048576) throw Error('Use um arquivo de até 1 MB.');
      if (
        await save({
          action: source ? 'sync' : 'source',
          stay,
          id: source?.id,
          name: f.get('name'),
          url: f.get('url'),
          content: file ? await file.text() : undefined,
        })
      )
        form.reset();
    } catch (e) {
      fail(e.message);
    }
  }
  return (
    <>
      <section className="box">
        <header>
          <h2>Importar disponibilidade</h2>
          <div className="controls">
            {[
              ['file', 'Arquivo .ics'],
              ['url', 'Link HTTPS'],
            ].map(([k, title]) => (
              <button key={k} aria-pressed={mode === k} onClick={() => change(k)}>
                {title}
              </button>
            ))}
          </div>
        </header>
        <form
          className="ical-add"
          onSubmit={(e) => {
            e.preventDefault();
            upload(e.currentTarget);
          }}
        >
          <label>
            Nome da fonte
            <input name="name" required maxLength="65" placeholder="Ex. Apartamento no Airbnb" />
          </label>
          {mode === 'file' ? (
            <label>
              Arquivo do calendário
              <input name="file" type="file" accept=".ics,text/calendar" required />
            </label>
          ) : (
            <label>
              Endereço privado do calendário
              <input name="url" type="url" autoComplete="off" placeholder="https://…" required />
            </label>
          )}
          <button className="primary" disabled={model.busy}>
            <FileUp size={16} />
            Importar
          </button>
        </form>
        <p className="method">
          Links são atualizados a cada 15 minutos com o servidor ligado. Arquivos exigem substituição
          manual. A data de saída continua disponível. Um conflito mantém a reserva local e precisa de
          conferência na origem.
        </p>
        {error && <p role="alert">{error}</p>}
        {sources.map((s) => (
          <section key={s.id} className="feedback-row">
            <div>
              <b>
                {s.name} · {s.events} evento(s)
              </b>
              <small>Última importação válida em {stamp(s.lastOk)}</small>
              {s.error && <p role="alert">{s.error}</p>}
            </div>
            <div className="controls">
              {s.remote ? (
                <button disabled={model.busy} onClick={() => save({ action: 'sync', stay, id: s.id })}>
                  Sincronizar
                </button>
              ) : (
                <form
                  className="controls"
                  onSubmit={(e) => {
                    e.preventDefault();
                    upload(e.currentTarget, s);
                  }}
                >
                  <input
                    aria-label={'Novo arquivo de ' + s.name}
                    name="file"
                    type="file"
                    required
                    accept=".ics,text/calendar"
                  />
                  <button disabled={model.busy}>Substituir</button>
                </form>
              )}
              <button
                disabled={model.busy}
                onClick={() =>
                  ask({
                    action: 'disconnect',
                    id: s.id,
                    title: 'Desconectar ' + s.name + '?',
                    copy: 'Os bloqueios desta fonte serão removidos. Reservas locais e demais fontes serão mantidas.',
                  })
                }
              >
                Desconectar
              </button>
            </div>
          </section>
        ))}
        {conflicts.map((c) => (
          <p role="alert" key={c.source + c.booking}>
            Conflito em {sources.find((s) => s.id === c.source)?.name} · Reserva #{c.booking.slice(0, 8)}{' '}
            · {br(c.start)} a {br(c.end)}
          </p>
        ))}
      </section>
      <section className="box">
        <header>
          <h2>Compartilhar calendário</h2>
        </header>
        <p className="method">
          O link privado exporta apenas as reservas e bloqueios locais. Guarde-o ao gerar. Para uso por
          canais externos, o servidor precisa de um endereço HTTPS público.
        </p>
        <div className="controls share-actions">
          <button
            onClick={() =>
              ask({
                action: 'rotate',
                title: shared ? 'Substituir link privado?' : 'Criar link privado?',
                copy: 'Quem receber o endereço verá os períodos indisponíveis deste imóvel. Links anteriores deixarão de funcionar.',
              })
            }
          >
            <Link2 size={16} />
            {shared ? 'Gerar novo link' : 'Gerar link iCal'}
          </button>
          {shared && (
            <button
              onClick={() =>
                ask({
                  action: 'revoke',
                  title: 'Revogar acesso?',
                  copy: 'O endereço atual ficará indisponível para os calendários conectados.',
                })
              }
            >
              Revogar link
            </button>
          )}
        </div>
        {token && (
          <div className="controls">
            <input aria-label="Link privado" value={token} readOnly onFocus={(e) => e.target.select()} />
            <a download="disponibilidade.ics" href={token}>
              <Download size={15} /> Baixar .ics
            </a>
          </div>
        )}
      </section>
      {confirm && (
        <Modal kind="ops editbox" title={confirm.title} close={() => ask(null)}>
          <p>{confirm.copy}</p>
          <div className="controls share-actions">
            <button onClick={() => ask(null)}>Voltar</button>
            <button
              className="primary"
              disabled={model.busy}
              onClick={async () => {
                const result = await save({ action: confirm.action, id: confirm.id, stay });
                if (result && confirm.action !== 'disconnect')
                  setToken(result.path ? location.origin + result.path : '');
                ask(null);
              }}
            >
              Confirmar
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Automation() {
  const { data: admin, setNotice, refresh } = useAdmin();
  const model = useMessages(true, admin);
  const [tab, choose] = useState(tabs[0]),
    [stay, select] = useState(admin.listings[0]?.id);
  const { data, error, busy } = model;
  async function save(b) {
    const result = await model.save(b);
    if (result) {
      setNotice(b.action === 'run' ? 'Fila verificada' : 'Alteração salva');
      if (['source', 'sync', 'disconnect', 'run'].includes(b.action)) await refresh();
    }
    return result;
  }
  if (!data)
    return (
      <p>
        {error || 'Carregando automações…'}
        {error && <button onClick={model.load}>Tentar de novo</button>}
      </p>
    );
  const guide = data.guides.find((g) => g.stay === stay);
  return (
    <div className="desk-pay auto-panel">
      <section className="paynav">
        {tabs.map((t) => (
          <button
            key={t}
            aria-current={tab === t ? 'page' : undefined}
            onClick={() => {
              choose(t);
              model.setError('');
            }}
          >
            {t}
          </button>
        ))}
        <span>{{ off: 'Envio em simulação', test: 'Teste com a equipe', live: 'Envio ativo' }[data.channels.mode]}</span>
      </section>
      {error && <p role="alert">{error}</p>}
      {tab === tabs[0] && (
        <>
          <div className="queue-top">
            <small>Processamento automático a cada minuto com o servidor ligado.</small>
            <button onClick={() => save({ action: 'run' })} disabled={busy}>
              <RefreshCw size={15} />
              {busy ? 'Processando…' : 'Verificar fila'}
            </button>
          </div>
          <Logs model={model} save={save} />
        </>
      )}
      {tab === tabs[1] && <Rules model={model} save={save} />}
      {[tabs[2], tabs[4]].includes(tab) && (
        <div className="stay-choice">
          <CalendarSync size={19} />
          <StayPicker list={admin.listings} id={stay} choose={select} />
        </div>
      )}
      {tab === tabs[2] && (
        <section className="box">
          <header>
            <h2>Orientações de chegada</h2>
          </header>
          <form
            className="guide-form"
            key={stay}
            onSubmit={(e) => {
              e.preventDefault();
              save({ action: 'guide', stay, body: new FormData(e.currentTarget).get('body') });
            }}
          >
            <p className="method">
              Somente hóspedes da reserva podem consultar o guia, a partir das 10h da véspera até a
              saída. Não inclua senhas permanentes ou dados de outras pessoas. O guia fica no site,
              separado das mensagens externas.
            </p>
            <textarea
              name="body"
              aria-label="Instruções de check-in"
              rows="8"
              maxLength="2000"
              defaultValue={guide?.body || ''}
              placeholder="Descreva a chegada, a portaria, onde retirar as chaves e como encontrar o estacionamento."
            />
            <button disabled={busy} className="primary">
              Salvar instruções
            </button>
          </form>
        </section>
      )}
      {tab === tabs[3] && <Reviews model={model} save={save} />}
      {tab === tabs[4] && <Calendars model={model} save={save} stay={stay} key={stay} />}
      {tab === tabs[5] && <Campaigns model={model} say={setNotice} />}
      {tab === tabs[6] && <Channels model={model} say={setNotice} />}
    </div>
  );
}
