import {emailHtml} from './communication';
import React, { useState } from 'react';
import {
  Bell,
  Mail,
  MessagesSquare,
  Plug,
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
  TriangleAlert,
} from 'lucide-react';
import { useAdmin } from './Admin';
import { useMessages, stamp } from './GuestCenter';
import { Modal } from './Store';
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
const channels = { email: Mail, whatsapp: MessagesSquare, crm: Plug, inbox: Bell };
const tabs = ['Mensagens', 'Regras', 'Check-in', 'Pesquisas', 'Calendários', 'Integrações','E-mail e WhatsApp'];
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
                    <small>#{j.booking.slice(0, 8)}</small>
                  </td>
                  <td data-label="Destinatário">{users[j.recipient]?.name}<small>{j.audience||'Viajante'}</small></td>
                  <td data-label="Canal">{names[j.channel]}</td>
                  <td data-label="Situação">
                    <span className={'badge ' + (trouble(j) || j.state === 'skipped' ? 'off' : '')}>
                      {states[j.state]}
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
          Aceite pelo serviço não confirma leitura.
        </p>
      </section>
      {picked && (
        <Modal kind="ops editbox" title={picked.title} close={close}>
          <p>
            {names[picked.channel]} · {states[picked.state]} · {users[picked.recipient]?.name}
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
function Rules({ model, save, financial=false }) {
  const [rule, pick] = useState(null);
  const [audience,setAudience]=useState('Viajante');
  const [example,preview]=useState(null);
  const {
    data: { rules, names },
    busy,
    setError,
    error,
  } = model;
  const close = () => {
    pick(null);
    setError('');
  };
  return (
    <>
      <section className="box">
        <header>
          <h2>{financial?'Avisos de pagamento':'Regras de comunicação'}</h2>
        </header>
        {financial&&<>
          <p>Os avisos acompanham os eventos da reserva. Promoções ficam fora deste fluxo. Cada pessoa autoriza os canais em <a href="/viajante?preferencias=1">Preferências de contato</a>.</p>
          <div className="controls">{['Viajante','Anfitrião','Financeiro'].map(a=><button key={a} className={a===audience?'primary':''} onClick={()=>setAudience(a)}>{a}</button>)}</div>
          <p className="method">{model.data.live?'Canais conforme a configuração do servidor.':'Modo de prévia. Nenhum envio externo.'} A confirmação do Pix depende da conferência do crédito. Cartão depende de integração.</p>
        </>}
        {rules.filter(r=>financial?r.audience===audience:!r.audience).map((r) => (
          <div className="flow-row" key={r.kind}>
            <div>
              <b>{r.title}</b>
              {financial&&<><small>{r.body}</small><small>{r.kind} · {r.template||'Modelo Meta não associado'}</small>
                <button onClick={()=>preview(r)}>Prévia dos canais</button></>}
              <small>
                {['reminder', 'checkin', 'checkout'].includes(r.kind)
                  ? r.days + ' dia(s) antes ' + (r.kind === 'checkout' ? 'da saída' : 'da entrada')
                  : r.kind === 'survey'
                    ? 'Depois da saída'
                    : 'Ao registrar o evento'}
              </small>
            </div>
            <div className="channel-tags">
              {Object.entries(channels).map(
                ([k, Icon]) =>
                  (!financial||['email','whatsapp'].includes(k))&&(k === 'inbox' || !!r[k]) && (
                    <span title={names[k]} key={k}>
                      <Icon size={16} />
                      {names[k]}
                    </span>
                  ),
              )}
            </div>
            <span className={'badge ' + (r.enabled ? '' : 'off')}>
              {r.enabled ? 'Ativa' : 'Pausada'}
            </span>
            <button onClick={() => pick(r)}>Editar</button>
          </div>
        ))}
        <p className="method">
          A caixa interna acompanha as regras ativas. O envio externo depende da configuração e das
          preferências do destinatário. Uma regra pausada ignora os eventos que vencem durante a pausa.
        </p>
      </section>
      {example&&<Preview item={example} close={()=>preview(null)}/>}
      {rule && (
        <Modal kind="ops editbox" title={rule.title} close={close}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (
                await save({
                  action: 'routine',
                  kind: rule.kind,
                  days: Number(f.get('days')),
                  body: f.get('body'),
                  enabled: f.has('enabled'),
                  email: f.has('email'),
                  whatsapp: f.has('whatsapp'),
                  crm: f.has('crm'),
                })
              )
                close();
            }}
          >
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
            <label>
              Mensagem
              <textarea name="body" required rows="5" maxLength="700" defaultValue={rule.body} />
            </label>
            <small>
              {financial?'Campos disponíveis — {nome}, {imovel}, {codigo}, {valor}, {metodo}':'Campos disponíveis — {nome}, {imovel}, {entrada}, {saida}, {codigo}, {total}, {saldo}'}
            </small>
            <b>Canais externos</b>
            <div className="controls">
              {(rule.kind.startsWith('notice_')?['email','whatsapp']:['email', 'whatsapp', 'crm']).map((k) => (
                <label className="check" key={k}>
                  <input type="checkbox" name={k} defaultChecked={!!rule[k]} />
                  {names[k]}
                </label>
              ))}
            </div>
            {error && <p role="alert">{error}</p>}
            <button disabled={busy} className="primary">
              Salvar regra
            </button>
          </form>
        </Modal>
      )}
    </>
  );
}
function Reviews({ model, save }) {
  const {
    users,
    data: { bookings },
    stays,
  } = useAdmin();
  const [pending, show] = useState(false);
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
  return (
    <>
      <Summary
        items={[
          [Star, 'Nota média de 1 a 5', avg],
          [MessageSquare, 'Respostas', all.length],
          [Check, 'Notas 4 e 5', all.filter((x) => x.score >= 4).length],
          [Activity, 'A revisar', all.filter((x) => !x.handled).length],
        ]}
      />
      <section className="box">
        <header>
          <h2>Pesquisa de satisfação</h2>
          <div className="controls">
            <button onClick={() => show(!pending)}>{pending ? 'Ver todas' : 'Somente pendentes'}</button>
            <Export
              name="satisfacao"
              rows={[
                ['Data', 'Reserva', 'Imóvel', 'Nota', 'Comentário', 'Revisado'],
                ...items.map((x) => [
                  stamp(x.created),
                  x.booking,
                  stays[x.r.stayId].name,
                  x.score,
                  x.comment,
                  x.handled ? 'Sim' : 'Não',
                ]),
              ]}
            />
          </div>
        </header>
        {items.map((x) => (
          <section className="feedback-row" key={x.booking}>
            <div>
              <b>
                {x.score}/5 · {users[x.r.user]?.name}
              </b>
              <small>
                {stays[x.r.stayId].name} · {stamp(x.created)}
              </small>
              <p>{x.comment || 'Sem comentário'}</p>
            </div>
            <button
              disabled={model.busy}
              onClick={() => save({ action: 'handled', booking: x.booking, handled: !x.handled })}
            >
              {x.handled ? 'Reabrir' : 'Marcar como revisada'}
            </button>
          </section>
        ))}
        {!items.length && (
          <div className="quiet">
            <Star />
            Nenhuma resposta nesta seleção.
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
function Connections({ data }) {
  const descriptions = {
    email: 'Resend · usa o e-mail cadastrado e a autorização do destinatário.',
    whatsapp: (data.meta?'Meta Cloud API':data.ready.whatsapp?'Twilio':'Meta Cloud API ou Twilio')+' · requer autorização e modelo aprovado.',
    crm: 'Webhook assinado · envia os eventos da reserva ao sistema conectado.',
  };
  return (
    <section className="box">
      <header>
        <h2>Canais de saída</h2>
        <span className="badge">{data.live ? 'Envio externo habilitado' : 'Modo de simulação'}</span>
      </header>
      {Object.entries(descriptions).map(([key, text]) => {
        const Icon = channels[key];
        return (
          <div className="feedback-row" key={key}>
            <div>
              <b>
                <Icon size={17} /> {data.names[key]}
              </b>
              <small>{text}</small>
            </div>
            <span className={'badge ' + (data.ready[key] ? '' : 'off')}>
              {data.ready[key] ? 'Configurado' : 'Não configurado'}
            </span>
          </div>
        );
      })}
      <p className="method">
        A configuração é feita no servidor. Para evitar envios indevidos, anúncios de exemplo e mensagens
        já simuladas nunca disparam comunicações externas.
      </p>
    </section>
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
        {tabs.filter(t=>t!==tabs[6]||data.financial).map((t) => (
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
        <span>{data.live ? 'Canais ativos conforme configuração' : 'Envio externo desligado'}</span>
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
      {tab === tabs[5] && <Connections data={data} />}
      {tab === tabs[6] && data.financial && <Rules financial model={model} save={save} />}
    </div>
  );
}

function Preview({item,close}){
  const values={metodo:'Pix',valor:'R$ 420,00',imovel:'Casa do Lago',nome:'Marina',codigo:'VH123456',entrada:'12/08',saida:'15/08',saldo:'R$ 0,00',total:'R$ 420,00'};
  const link=location.origin+({'Viajante':'/viajante?aba=pagamentos','Anfitrião':'/anfitriao?aba=ganhos','Financeiro':'/admin?aba=financeiro'}[item.audience]);
  const content={title:item.title,text:item.body.replace(/\{(\w+)\}/g,(_,key)=>values[key]||'')};
  return <Modal title={'Prévia · '+item.audience} kind="ops editbox" close={close}>
    <p>Dados de exemplo. Nenhuma mensagem será enviada.</p>
    <h3>E-mail</h3>
    <iframe sandbox="" title="Exemplo de e-mail" style={{width:'100%',height:420,border:0}} srcDoc={emailHtml(content,link,location.origin+'/viajante?preferencias=1')}/>
    <h3>WhatsApp · conteúdo do modelo</h3>
    <div className="sample" style={{background:'#e4f6ec',padding:18,overflowWrap:'anywhere'}}><b>{item.title}</b><p>{content.text}</p><small>{link}</small></div>
    <p>A apresentação depende do modelo aprovado no WhatsApp.</p>
  </Modal>
}
