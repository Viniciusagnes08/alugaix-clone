// Panel for the outgoing channels, the WhatsApp templates and the campaigns (Portuguese only).
import React, { useEffect, useRef, useState } from 'react';
import { CalendarClock, Check, CircleAlert, CircleCheck, Copy, FlaskConical, Mail, Megaphone, MessagesSquare, MonitorPlay, Plus, RefreshCw, Send } from 'lucide-react';
import { emailHtml } from './communication';
import { stamp } from './GuestCenter';
import { request, Modal, useSite } from './Store';
import './messaging.css';

export const languageNames = { pt: 'Português', en: 'Inglês', es: 'Espanhol' };
const origin = () => location.origin;
export const filled = (text, values) => text.replace(/\{([a-z]+)\}/g, (_, key) => values[key] ?? '');

function useSend(model, say) {
  const [busy, setBusy] = useState(''),
    [problem, setProblem] = useState({}),
    [second, setSecond] = useState('');
  async function send(key, body, done = 'Alteração salva') {
    if (busy) return;
    setBusy(key);
    setProblem({});
    try {
      const result = await request('admin/automation', body);
      setSecond('');
      await model.load();
      if (done) say(typeof done === 'function' ? done(result) : done);
      return result;
    } catch (e) {
      if (e.data?.mfaRequired) setSecond(key);
      setProblem({ [key]: e.message });
    } finally {
      setBusy('');
    }
  }
  return { busy, problem, second, send };
}
const Problem = ({ text }) => (text ? <p role="alert">{text}</p> : null);
const CodeField = ({ show }) =>
  show ? (
    <label className="wide">
      Código do aplicativo autenticador
      <input name="mfaCode" inputMode="numeric" autoComplete="one-time-code" maxLength={40} required autoFocus />
    </label>
  ) : null;
function CopyLine({ label, text }) {
  const [ok, setOk] = useState(false);
  return (
    <label className="wide">
      {label}
      <span className="copy-line">
        <input readOnly value={text} onFocus={(e) => e.target.select()} />
        <button type="button" onClick={() => navigator.clipboard?.writeText(text).then(() => setOk(true), () => {})}>
          {ok ? <Check size={15} /> : <Copy size={15} />} {ok ? 'Copiado' : 'Copiar'}
        </button>
      </span>
    </label>
  );
}
export function LanguageTabs({ value, onChange, list, marks = {} }) {
  return (
    <div className="lang-tabs" role="group" aria-label="Idioma do texto">
      {list.map((l) => (
        <button type="button" key={l} aria-pressed={l === value} onClick={() => onChange(l)}>
          {languageNames[l]}
          {marks[l] && <i aria-label="sem texto" />}
        </button>
      ))}
    </div>
  );
}
export function Preview({ channel, content }) {
  const link = content.path ? (/^https:/.test(content.path) ? content.path : origin() + content.path) : '';
  return channel === 'email' ? (
    <iframe className="mail-frame" sandbox="" title="Prévia do e-mail" srcDoc={emailHtml({ ...content, link, base: origin(), settings: origin() + '/entrar?aba=avisos' })} />
  ) : (
    <div className="zap">
      <div>
        <b>{content.title}</b>
        <p>{content.text}</p>
        {content.footer && <small>{content.footer}</small>}
        {link && <span>{content.button}</span>}
      </div>
    </div>
  );
}

const modes = [
  ['off', MonitorPlay, 'Simulação', 'Nada sai. A fila mostra o que seria enviado.'],
  ['test', FlaskConical, 'Teste com a equipe', 'Só administradores recebem. Bom para conferir textos.'],
  ['live', Send, 'Ativo', 'Viajantes e anfitriões recebem de verdade.'],
];
const problemText = { credentials: 'O acesso foi recusado. Atualize a credencial abaixo. As mensagens esperam por até dois dias.' };
const statusName = { NONE: 'Não enviado', PENDING: 'Em análise', APPROVED: 'Aprovado', REJECTED: 'Recusado', PAUSED: 'Pausado', DISABLED: 'Desativado', ERROR: 'Erro', IN_APPEAL: 'Em recurso', FLAGGED: 'Em observação' };
const tone = (s) => (s === 'APPROVED' ? 'ok' : ['REJECTED', 'ERROR', 'PAUSED', 'DISABLED'].includes(s) ? 'bad' : s === 'NONE' ? 'none' : 'wait');

export function Channels({ model, say }) {
  const { channels: c, master } = model.data;
  const { busy, problem, second, send } = useSend(model, say);
  const { user } = useSite();
  const { email, whatsapp, work } = c;
  const [mode, setMode] = useState(c.mode),
    [provider, setProvider] = useState(email.provider || 'api'),
    [service, setService] = useState(email.service || 'hostinger'),
    [boxes, setBoxes] = useState([]);
  useEffect(() => setMode(c.mode), [c.mode]);
  // While Meta receives the templates, the list updates by itself.
  useEffect(() => {
    if (!work.running) return;
    const timer = setInterval(model.load, 2500);
    return () => clearInterval(timer);
  }, [work.running]);
  const chips = c.templates.flatMap((t) => Object.values(t.langs));
  const approved = chips.filter((l) => l.status === 'APPROVED').length,
    missing = chips.filter((l) => l.own && ['NONE', 'ERROR'].includes(l.status)).length;
  const form = (key, action, map) => (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)),
      el = e.currentTarget;
    const off = e.nativeEvent.submitter?.value === 'off';
    if (off && !window.confirm('Desconectar este canal? As mensagens param de sair por ele.')) return;
    send(key, off ? { action, disable: true, mfaCode: f.mfaCode } : { action, ...map(f) }, (r) => (r.choose ? '' : off ? 'Canal desconectado' : 'Canal conectado')).then((r) => {
      setBoxes(r?.choose || []);
      if (r && !r.choose) el.reset?.();
    });
  };
  const steps = [
    [email.on && !email.problem, 'E-mail conectado'],
    [whatsapp.on && !whatsapp.problem, 'WhatsApp conectado'],
    [whatsapp.on && approved > 0 && approved === chips.length, whatsapp.on ? `Modelos aprovados: ${approved} de ${chips.length}` : 'Modelos do WhatsApp aprovados'],
    [c.mode === 'live', 'Envio ativo'],
  ];
  return (
    <>
      <section className={'box pay-status ' + (c.mode === 'live' ? 'on' : '')}>
        <div>
          <h2>{{ off: 'Envio em simulação', test: 'Teste com a equipe', live: 'Envio ativo' }[c.mode]}</h2>
          <p>
            {c.locked
              ? { key: 'O servidor precisa da variável NOSTAY_MFA_KEY para guardar credenciais.', url: 'O servidor precisa do endereço público em NOSTAY_PUBLIC_URL.', server: 'O servidor está travado em simulação pela variável NOSTAY_SEND.' }[c.lockReason]
              : c.mode === 'live'
                ? 'As mensagens saem conforme as regras e a autorização de cada pessoa.'
                : 'Conecte os canais, faça um teste e depois ative. O que aconteceu antes de ativar não é enviado.'}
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

      {!master ? (
        <section className="box">
          <p>Só o administrador master conecta os canais e muda o modo de envio.</p>
        </section>
      ) : (
        <>
          <section className="box">
            <h2>Notificações do app</h2>
            <p>
              Chegam no aparelho de quem ligou em Minha conta ou na página Aplicativo. Não usam e-mail nem WhatsApp e não dependem do modo de envio abaixo.
              {c.push.available ? ` Hoje: ${c.push.devices} aparelhos de ${c.push.people} pessoas.` : ' O servidor ainda não permite: confira NOSTAY_MFA_KEY, NOSTAY_PUBLIC_URL e NOSTAY_SEND.'}
            </p>
            {c.push.available && (
              <button disabled={busy === 'push'} onClick={() => send('push', { action: 'pushSwitch', on: !c.push.on }, c.push.on ? 'Notificações desligadas' : 'Notificações ligadas')}>
                {c.push.on ? 'Desligar para todos' : 'Ligar'}
              </button>
            )}
          </section>
          <section className="box">
            <h2>Modo de envio</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (mode === 'live' && !window.confirm('Ativar o envio? Viajantes e anfitriões passam a receber as próximas mensagens.')) return;
                send('mode', { action: 'channelMode', mode, mfaCode: new FormData(e.currentTarget).get('mfaCode') || undefined }, 'Modo de envio atualizado');
              }}
            >
              <div className="mode-pick" role="radiogroup" aria-label="Modo de envio">
                {modes.map(([key, Icon, name, text]) => (
                  <button type="button" key={key} role="radio" aria-checked={mode === key} disabled={c.locked} onClick={() => setMode(key)}>
                    <Icon size={20} />
                    <b>{name}</b>
                    <span>{text}</span>
                  </button>
                ))}
              </div>
              <div className="pay-form">
                <CodeField show={second === 'mode'} />
                <Problem text={problem.mode} />
                {mode !== c.mode && (
                  <div className="controls">
                    <button className="primary" disabled={!!busy}>
                      {busy === 'mode' ? 'Salvando…' : 'Mudar para ' + modes.find(([k]) => k === mode)[2]}
                    </button>
                    <button type="button" onClick={() => setMode(c.mode)}>Voltar</button>
                  </div>
                )}
              </div>
            </form>
          </section>

          <section className="box">
            <h2>
              <Mail size={18} /> E-mail
              {email.on && <span className={'badge ' + (email.problem ? 'off' : '')}>{email.problem ? 'Com problema' : 'Conectado'}</span>}
            </h2>
            {email.on ? (
              <p>
                {email.name} · <b>{email.address}</b> · {email.used} de {email.daily.toLocaleString('pt-BR')} e-mails nas últimas 24 horas
              </p>
            ) : (
              <p>Use uma caixa da Vemora, separada das caixas de outros projetos. É dela que saem reservas, pagamentos e a troca de senha.</p>
            )}
            {email.problem && <p className="pay-warn">{problemText[email.problem]}</p>}
            <div className="lang-tabs" role="group" aria-label="Forma de envio">
              <button type="button" aria-pressed={provider === 'api'} onClick={() => setProvider('api')}>Hostinger</button>
              <button type="button" aria-pressed={provider === 'smtp'} onClick={() => setProvider('smtp')}>Outro e-mail (SMTP)</button>
            </div>
            {provider === 'api' ? (
              <>
                <ol className="pay-steps">
                  <li>
                    No <a href="https://hpanel.hostinger.com/emails" target="_blank" rel="noreferrer">hPanel</a>, abra <b>E-mails</b> e escolha o domínio.
                  </li>
                  <li>
                    No menu, entre em <b>Agentic Mail → API access</b> e crie um token para a caixa que vai enviar.
                  </li>
                  <li>Cole o token aqui. A caixa é reconhecida sozinha.</li>
                </ol>
                <form key={'api' + email.address} className="pay-form" onSubmit={form('email', 'channelEmail', (f) => ({ provider: 'api', ...f, daily: Number(f.daily) }))}>
                  <label className="wide">
                    Token da API de e-mail
                    <input name="token" type="password" autoComplete="new-password" maxLength={500} required={email.provider !== 'api'} placeholder={email.provider === 'api' ? 'Guardado. Preencha só para trocar.' : ''} />
                  </label>
                  {boxes.length > 0 && (
                    <label className="wide">
                      Qual caixa envia?
                      <select name="address" required defaultValue="">
                        <option value="" disabled>Escolha uma caixa</option>
                        {boxes.map((b) => <option key={b}>{b}</option>)}
                      </select>
                    </label>
                  )}
                  <MailCommon email={email} second={second} problem={problem.email} busy={busy} on={email.on} />
                </form>
              </>
            ) : (
              <form key={'smtp' + email.address} className="pay-form" onSubmit={form('email', 'channelEmail', (f) => ({ provider: 'smtp', service, ...f, port: Number(f.port), daily: Number(f.daily) }))}>
                <label>
                  Serviço
                  <select value={service} onChange={(e) => setService(e.target.value)}>
                    <option value="hostinger">Hostinger</option>
                    <option value="google">Gmail ou Google Workspace</option>
                    <option value="other">Outro servidor</option>
                  </select>
                </label>
                {service === 'other' ? (
                  <div className="host-port">
                    <label>
                      Servidor
                      <input name="host" required defaultValue={email.host} placeholder="smtp.exemplo.com" spellCheck="false" />
                    </label>
                    <label>
                      Porta
                      <select name="port" defaultValue={email.port || 465}>
                        <option>465</option>
                        <option>587</option>
                        <option>2525</option>
                      </select>
                    </label>
                  </div>
                ) : (
                  <span className="method hint">{service === 'google' ? 'O Google exige uma senha de app, criada na sua conta com a verificação em duas etapas ligada.' : 'Use o endereço e a senha da caixa de e-mail.'}</span>
                )}
                <label>
                  Endereço da caixa
                  <input name="user" type="email" required defaultValue={email.user} autoComplete="off" placeholder="reservas@seudominio.com" />
                </label>
                <label>
                  Senha
                  <input name="password" type="password" autoComplete="new-password" required={email.provider !== 'smtp'} placeholder={email.provider === 'smtp' ? 'Guardada. Preencha só para trocar.' : ''} />
                </label>
                <MailCommon email={email} second={second} problem={problem.email} busy={busy} on={email.on} />
              </form>
            )}
            {email.on && (
              <div className="test-line">
                <button disabled={!!busy || c.locked} onClick={() => send('mailtest', { action: 'channelTest', channel: 'email' }, (r) => 'Teste enviado para ' + r.to)}>
                  <Send size={15} /> {busy === 'mailtest' ? 'Enviando…' : 'Enviar teste para ' + user.email}
                </button>
                <Problem text={problem.mailtest} />
              </div>
            )}
          </section>

          <section className="box">
            <h2>
              <MessagesSquare size={18} /> WhatsApp oficial
              {whatsapp.on && <span className={'badge ' + (whatsapp.problem ? 'off' : '')}>{whatsapp.problem ? 'Com problema' : 'Conectado'}</span>}
            </h2>
            {whatsapp.on ? (
              <p>
                {whatsapp.name} · <b>{whatsapp.phone}</b> · Qualidade do número: {{ GREEN: 'alta', YELLOW: 'média', RED: 'baixa' }[whatsapp.quality] || 'ainda sem nota'}
              </p>
            ) : (
              <p>API oficial da Meta, com um número só da Vemora. A Meta cobra por mensagem entregue e exige modelos aprovados.</p>
            )}
            {whatsapp.problem && <p className="pay-warn">{problemText[whatsapp.problem]}</p>}
            <details open={!whatsapp.on}>
              <summary>{whatsapp.on ? 'Trocar a conexão' : 'Como conectar'}</summary>
              <ol className="pay-steps">
                <li>
                  Em <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">developers.facebook.com</a>, crie um aplicativo do tipo Empresa e adicione o <b>WhatsApp</b>.
                </li>
                <li>
                  Em <b>WhatsApp → Configuração da API</b>, copie o identificador do número e o da conta do WhatsApp Business.
                </li>
                <li>
                  Em <b>Configurações da empresa → Usuários do sistema</b>, gere um token sem prazo com as permissões <b>whatsapp_business_messaging</b> e <b>whatsapp_business_management</b>.
                </li>
                <li>
                  Em <b>Configurações do app → Básico</b>, copie a chave secreta.
                </li>
              </ol>
              <form
                key={'wa' + whatsapp.phoneId}
                className="pay-form"
                onSubmit={form('whatsapp', 'channelWhatsApp', (f) => f)}
              >
                <label>
                  ID do número de telefone
                  <input name="phoneId" inputMode="numeric" required defaultValue={whatsapp.phoneId} autoComplete="off" />
                </label>
                <label>
                  ID da conta do WhatsApp Business
                  <input name="wabaId" inputMode="numeric" required defaultValue={whatsapp.wabaId} autoComplete="off" />
                </label>
                <label>
                  Token de acesso
                  <input name="token" type="password" autoComplete="new-password" required={!whatsapp.on} placeholder={whatsapp.on ? 'Guardado. Preencha só para trocar.' : ''} />
                </label>
                <label>
                  Chave secreta do app
                  <input name="appSecret" type="password" autoComplete="new-password" required={!whatsapp.on} placeholder={whatsapp.on ? 'Guardada. Preencha só para trocar.' : ''} />
                </label>
                <label>
                  Versão da API
                  <input name="version" required defaultValue={whatsapp.version} pattern="v\d{1,3}\.\d" />
                </label>
                <CodeField show={second === 'whatsapp'} />
                <Problem text={problem.whatsapp} />
                <div className="controls">
                  <button className="primary" disabled={!!busy}>{busy === 'whatsapp' ? 'Conferindo com a Meta…' : whatsapp.on ? 'Testar e salvar' : 'Testar e conectar'}</button>
                  {whatsapp.on && <button value="off" formNoValidate disabled={!!busy}>Desconectar</button>}
                </div>
              </form>
            </details>
            {whatsapp.on && (
              <>
                <h3>Entrega, leitura e respostas</h3>
                <p>
                  No app da Meta, abra <b>WhatsApp → Configuração</b>, cole estes dois valores no webhook e assine os campos <b>messages</b>, <b>message_template_status_update</b> e <b>user_preferences</b>.
                </p>
                <div className="pay-form">
                  <CopyLine label="URL de callback" text={whatsapp.hook} />
                  <CopyLine label="Token de verificação" text={whatsapp.verify} />
                </div>
                <p className="method">Quem responder PARAR deixa de receber. As outras respostas aparecem em Contatos.</p>
                <form
                  className="test-line"
                  onSubmit={(e) => {
                    e.preventDefault();
                    send('watest', { action: 'channelTest', channel: 'whatsapp', phone: new FormData(e.currentTarget).get('phone') }, (r) => 'Teste enviado para ' + r.to);
                  }}
                >
                  <input name="phone" type="tel" required aria-label="Número para o teste" placeholder="+55 45 99999-9999" />
                  <button disabled={!!busy || c.locked || !approved}>
                    <Send size={15} /> {busy === 'watest' ? 'Enviando…' : 'Enviar teste'}
                  </button>
                  <Problem text={problem.watest} />
                </form>
              </>
            )}
          </section>

          {whatsapp.on && (
            <section className="box">
              <h2>Modelos do WhatsApp</h2>
              <p>
                Criados sozinhos a partir dos textos em Regras. Se você mudar um texto, o modelo aprovado continua valendo até a Meta aprovar o novo.
              </p>
              <div className="controls">
                <button className="primary" disabled={!!busy || work.running || !missing} onClick={() => send('templates', { action: 'templateSubmit' }, (r) => r.sent + ' modelos a caminho da Meta')}>
                  <Send size={15} /> {work.running ? `Enviando ${work.done} de ${work.total}…` : missing ? `Enviar ${missing} para aprovação` : 'Todos enviados'}
                </button>
                <button disabled={!!busy || work.running} onClick={() => send('sync', { action: 'templateSync' }, 'Situação atualizada')}>
                  <RefreshCw size={15} /> Atualizar situação
                </button>
              </div>
              <Problem text={problem.templates || problem.sync || work.error} />
              <div className="template-grid">
                {c.templates.map((t) => (
                  <div key={t.kind}>
                    <span>
                      <b>{t.title}</b>
                      <small>{{ guest: 'Viajante', host: 'Anfitrião', admin: 'Equipe' }[t.audience]}</small>
                    </span>
                    <span className="template-marks">
                      {Object.entries(t.langs).map(([l, v]) => (
                        <i key={l} className={'mark ' + tone(v.status)} title={v.reason || undefined}>
                          {l.toUpperCase()} · {v.own ? statusName[v.status] || v.status : 'Sem texto'}
                          {v.older ? ' · texto anterior em uso' : ''}
                        </i>
                      ))}
                    </span>
                    {Object.values(t.langs).some((v) => v.reason) && <small className="why">{[...new Set(Object.values(t.langs).map((v) => v.reason).filter(Boolean))].join(' · ')}</small>}
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
function MailCommon({ email, second, problem, busy, on }) {
  return (
    <>
      <label>
        Nome de quem envia
        <input name="name" required maxLength={60} defaultValue={email.name || 'Vemora Host'} />
      </label>
      <label>
        Limite por dia
        <input name="daily" type="number" min="20" max="50000" required defaultValue={email.daily || 1000} />
      </label>
      <CodeField show={second === 'email'} />
      <Problem text={problem} />
      <div className="controls">
        <button className="primary" disabled={!!busy}>{busy === 'email' ? 'Testando…' : on ? 'Testar e salvar' : 'Testar e conectar'}</button>
        {on && <button value="off" formNoValidate disabled={!!busy}>Desconectar</button>}
      </div>
    </>
  );
}

// ---- Campaigns
const campaignState = { draft: 'Rascunho', scheduled: 'Agendada', sending: 'Enviando', sent: 'Enviada', cancelled: 'Interrompida' };
const footers = { pt: 'Responda PARAR para não receber ofertas.', en: 'Reply STOP to stop receiving offers.', es: 'Responde PARAR para no recibir ofertas.' };
export function Campaigns({ model, say }) {
  const { campaigns, channels, master } = model.data;
  const { list, audience, segments } = campaigns;
  const { busy, problem, send } = useSend(model, say);
  const [edit, setEdit] = useState(null),
    [fire, setFire] = useState(null);
  const total = (c) => audience[c.channel][c.segment];
  return (
    <>
      <section className="box">
        <header>
          <h2>
            <Megaphone size={18} /> Campanhas
          </h2>
          <button className="primary" onClick={() => setEdit({ channel: 'email', segment: 'all', texts: {} })}>
            <Plus size={16} /> Nova campanha
          </button>
        </header>
        <p>
          Novidades e ofertas para quem pediu: hoje, {audience.email.all} por e-mail e {audience.whatsapp.all} por WhatsApp. Cada pessoa recebe no máximo duas por semana em cada canal.
        </p>
        {channels.mode === 'test' && <p className="pay-warn">Modo de teste: as campanhas saem só para administradores.</p>}
        <Problem text={problem.row} />
        {list.map((c) => {
          const { result: r } = c,
            Icon = c.channel === 'email' ? Mail : MessagesSquare,
            ok = c.approval?.pt?.status;
          return (
            <article className="campaign" key={c.id}>
              <Icon size={20} />
              <div>
                <b>{c.name}</b>
                <small>
                  {segments[c.segment]} · {c.state === 'scheduled' ? 'Sai em ' + stamp(c.due) : c.state === 'draft' ? total(c) + ' pessoas hoje' : 'Atualizada em ' + stamp(c.updated)}
                  {c.note ? ' · ' + c.note : ''}
                </small>
                {r.total > 0 && (
                  <small className="campaign-result">
                    <span>{r.accepted} enviadas</span>
                    {c.channel === 'whatsapp' && <span>{r.delivered} entregues</span>}
                    {c.channel === 'whatsapp' && <span>{r.read} lidas</span>}
                    {r.waiting > 0 && <span>{r.waiting} na fila</span>}
                    {r.failed > 0 && <span>{r.failed} falharam</span>}
                    {r.skipped > 0 && <span>{r.skipped} não receberam por escolha ou limite</span>}
                  </small>
                )}
                {c.channel === 'whatsapp' && c.state === 'draft' && (
                  <span className="template-marks">
                    {Object.entries(c.approval).map(([l, v]) => (
                      <i key={l} className={'mark ' + tone(v.status)} title={v.reason || undefined}>{l.toUpperCase()} · {statusName[v.status] || v.status}</i>
                    ))}
                  </span>
                )}
              </div>
              <span className={'badge ' + (['cancelled', 'draft'].includes(c.state) ? 'off' : '')}>{campaignState[c.state]}</span>
              <div className="controls">
                {c.state === 'draft' && <button onClick={() => setEdit(c)}>Editar</button>}
                {c.state === 'draft' && c.channel === 'whatsapp' && master && Object.values(c.approval).some((v) => ['NONE', 'ERROR'].includes(v.status)) && (
                  <button disabled={!!busy || !channels.whatsapp.on} onClick={() => send('row', { action: 'campaignSubmit', id: c.id }, 'Modelo enviado para a Meta')}>Pedir aprovação</button>
                )}
                {c.state === 'draft' && master && (
                  <button className="primary" disabled={!!busy || (c.channel === 'whatsapp' && ok !== 'APPROVED')} onClick={() => setFire(c)}>
                    Disparar
                  </button>
                )}
                {['scheduled', 'sending'].includes(c.state) && (
                  <button disabled={!!busy} onClick={() => window.confirm(c.state === 'sending' ? 'Interromper? Quem já recebeu não é afetado.' : 'Cancelar o agendamento?') && send('row', { action: 'campaignCancel', id: c.id }, 'Campanha parada')}>
                    {c.state === 'sending' ? 'Interromper' : 'Cancelar'}
                  </button>
                )}
              </div>
            </article>
          );
        })}
        {!list.length && (
          <div className="quiet">
            <Megaphone />
            <b>Nenhuma campanha ainda</b>
            <span>Escreva a primeira e envie um teste para você antes de disparar.</span>
          </div>
        )}
      </section>
      {edit && <Editor start={edit} model={model} say={say} close={() => setEdit(null)} />}
      {fire && <Fire c={fire} total={total(fire)} channels={channels} model={model} say={say} close={() => setFire(null)} />}
    </>
  );
}
function Fire({ c, total, channels, model, say, close }) {
  const { busy, problem, send } = useSend(model, say);
  const [later, setLater] = useState(false);
  const ready = channels[c.channel].on && channels.mode !== 'off';
  return (
    <Modal kind="ops editbox" title={'Disparar ' + c.name} close={close}>
      {!ready ? (
        <p role="alert">{channels[c.channel].on ? 'O envio está em simulação. Mude o modo em Canais.' : 'Conecte este canal em Canais.'}</p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const when = new FormData(e.currentTarget).get('when');
            if (await send('fire', { action: 'campaignSend', id: c.id, total, ...(later ? { when: new Date(when).toISOString() } : {}) }, later ? 'Campanha agendada' : 'Campanha na fila de envio')) close();
          }}
        >
          <p className="fire-total">
            <strong>{total}</strong> {total === 1 ? 'pessoa vai' : 'pessoas vão'} receber por {c.channel === 'email' ? 'e-mail' : 'WhatsApp'}.
          </p>
          <label className="check">
            <input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} /> Agendar para depois
          </label>
          {later && (
            <label>
              Data e hora
              <input type="datetime-local" name="when" required />
            </label>
          )}
          <label className="check">
            <input type="checkbox" required /> Conferi o texto e o público.
          </label>
          <Problem text={problem.fire} />
          <button className="primary" disabled={!!busy || !total}>
            {later ? <CalendarClock size={16} /> : <Send size={16} />} {busy ? 'Aguarde…' : later ? 'Agendar' : 'Disparar agora'}
          </button>
        </form>
      )}
    </Modal>
  );
}
function Editor({ start, model, say, close }) {
  const { campaigns, samples } = model.data;
  const { busy, problem, send } = useSend(model, say);
  const [lang, setLang] = useState('pt'),
    [channel, setChannel] = useState(start.channel),
    [segment, setSegment] = useState(start.segment),
    [name, setName] = useState(start.name || ''),
    [path, setPath] = useState(start.path ?? '/buscar'),
    [coupon, setCoupon] = useState(start.coupon || ''),
    [texts, setTexts] = useState(start.texts),
    [id, setId] = useState(start.id);
  const saved = useRef(start.id ? JSON.stringify([start.name, start.segment, start.path, start.coupon || '', start.texts]) : '');
  const v = texts[lang] || {};
  const set = (field) => (e) => setTexts({ ...texts, [lang]: { button: '', ...v, [field]: e.target.value } });
  const body = { action: 'campaignSave', id, name, channel, segment, path, coupon, texts };
  const now = JSON.stringify([name, segment, path, coupon, texts]);
  async function save(done = 'Rascunho salvo') {
    if (saved.current === now) return id;
    const r = await send('save', body, done);
    if (r) {
      saved.current = now;
      setId(r.id);
    }
    return r?.id;
  }
  return (
    <Modal kind="ops editbox campaign-box" title={id ? 'Editar campanha' : 'Nova campanha'} close={close}>
      <form
        className="campaign-edit"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await save()) close();
        }}
      >
        <div className="campaign-fields">
          <label>
            Nome interno
            <input value={name} onChange={(e) => setName(e.target.value)} required minLength={3} maxLength={80} placeholder="Ex.: Feriado de abril" />
          </label>
          <div className="lang-tabs" role="group" aria-label="Canal">
            {[['email', 'E-mail'], ['whatsapp', 'WhatsApp']].map(([k, t]) => (
              <button type="button" key={k} aria-pressed={channel === k} disabled={!!id} onClick={() => setChannel(k)}>{t}</button>
            ))}
          </div>
          <label>
            Público
            <select value={segment} onChange={(e) => setSegment(e.target.value)}>
              {Object.entries(campaigns.segments).map(([k, t]) => (
                <option key={k} value={k}>{t} · {campaigns.audience[channel][k]}</option>
              ))}
            </select>
          </label>
          <LanguageTabs value={lang} onChange={setLang} list={['pt', 'en', 'es']} marks={{ en: !texts.en?.text, es: !texts.es?.text }} />
          <label>
            {channel === 'email' ? 'Assunto e título' : 'Título em negrito'}
            <input value={v.title || ''} onChange={set('title')} required={lang === 'pt'} maxLength={80} />
          </label>
          <label>
            Mensagem
            <textarea value={v.text || ''} onChange={set('text')} required={lang === 'pt'} rows={6} maxLength={900} />
            <small>{lang === 'pt' ? 'Use {nome} para o primeiro nome' + (coupon ? ' e {cupom} para o código do cupom.' : '.') : 'Sem texto neste idioma, a pessoa recebe em português.'}</small>
          </label>
          <label>
            Cupom (opcional)
            <select value={coupon} onChange={(e) => setCoupon(e.target.value)}>
              <option value="">Sem cupom</option>
              {[...new Set([coupon, ...campaigns.coupons].filter(Boolean))].map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
            <small>{campaigns.coupons.length ? 'O link do botão já aplica o cupom.' : 'Crie cupons no menu Cupons.'}</small>
          </label>
          <div className="host-port wide-first">
            <label>
              Link do botão
              <input value={path} onChange={(e) => setPath(e.target.value)} placeholder="/buscar" maxLength={500} />
            </label>
            <label>
              Texto do botão
              <input value={v.button || ''} onChange={set('button')} required={!!path && lang === 'pt'} maxLength={25} placeholder="Ver casas" />
            </label>
          </div>
          <Problem text={problem.save || problem.test} />
          <div className="controls">
            <button className="primary" disabled={!!busy}>{busy === 'save' ? 'Salvando…' : 'Salvar rascunho'}</button>
            {channel === 'email' && (
              <button
                type="button"
                disabled={!!busy}
                onClick={async () => {
                  const saved = await save('');
                  if (saved) send('test', { action: 'campaignTest', id: saved, lang }, (r) => 'Teste enviado para ' + r.to);
                }}
              >
                {busy === 'test' ? 'Enviando…' : 'Enviar teste para mim'}
              </button>
            )}
            {id && <button type="button" disabled={!!busy} onClick={async () => window.confirm('Excluir este rascunho?') && (await send('save', { action: 'campaignRemove', id }, 'Rascunho excluído')) && close()}>Excluir</button>}
          </div>
        </div>
        <Preview
          channel={channel}
          content={{ lang, offer: true, title: v.title || 'Título da mensagem', text: filled(v.text || 'O texto aparece aqui enquanto você escreve.', { ...samples[lang], cupom: coupon }), button: v.button || 'Abrir', path, footer: footers[lang] }}
        />
      </form>
    </Modal>
  );
}
