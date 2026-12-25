import React, { useEffect, useState } from 'react';
import {
  BadgeCheck,
  BellRing,
  Copy,
  Download,
  KeyRound,
  LogOut,
  MailCheck,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserRound,
} from 'lucide-react';
import { request, useSite } from './Store';
import { ContactPreferences } from './ContactPreferences';
import { DevicePush } from './AppPage';

const tabs = [
  ['perfil', 'Perfil', UserRound],
  ['seguranca', 'Segurança', ShieldCheck],
  ['avisos', 'Avisos', BellRing],
  ['privacidade', 'Privacidade', KeyRound],
];

function useAsync(route) {
  const [data, setData] = useState(null),
    [error, setError] = useState('');
  const load = () =>
    request(route)
      .then((value) => {
        setData(value);
        setError('');
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, [route]);
  return { data, error, load };
}

function Profile() {
  const { refresh } = useSite();
  const { data, error } = useAsync('account/profile');
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [failure, setFailure] = useState('');
  if (!data) return <p className="muted">{error || 'Carregando…'}</p>;
  return (
    <form
      className="stack-form narrow"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setMessage('');
        setFailure('');
        try {
          await request('account/profile', Object.fromEntries(new FormData(e.currentTarget)));
          await refresh();
          setMessage('Perfil atualizado.');
        } catch (err) {
          setFailure(err.message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Nome completo
        <input name="name" required minLength="2" maxLength="70" defaultValue={data.name} autoComplete="name" />
      </label>
      <label>
        E-mail
        <input value={data.email} readOnly aria-readonly="true" />
        <small>Para trocar o e-mail, fale com a equipe.</small>
      </label>
      <label>
        Telefone com DDD
        <input name="phone" type="tel" maxLength="20" defaultValue={data.phone} autoComplete="tel" placeholder="+55 45 99999-0000" />
      </label>
      {failure && <p role="alert">{failure}</p>}
      {message && <p role="status" className="form-note">{message}</p>}
      <button className="accent-button" disabled={busy}>
        {busy ? 'Salvando…' : 'Salvar perfil'}
      </button>
    </form>
  );
}

function RecoveryCodes({ codes, close }) {
  const text = 'Códigos de recuperação do Vemora Host\nCada código funciona uma vez.\n\n' + codes.join('\n');
  return (
    <div className="recovery-box">
      <h4>Guarde seus códigos de recuperação</h4>
      <p>Use um deles se perder o celular. Cada código funciona uma única vez e eles não serão mostrados de novo.</p>
      <ol className="codes">
        {codes.map((code) => (
          <li key={code}>
            <code>{code}</code>
          </li>
        ))}
      </ol>
      <div className="inline-actions">
        <button type="button" className="ghost-button" onClick={() => navigator.clipboard?.writeText(codes.join('\n'))}>
          <Copy size={16} aria-hidden="true" /> Copiar
        </button>
        <a
          className="ghost-button"
          download="vemora-codigos-de-recuperacao.txt"
          href={'data:text/plain;charset=utf-8,' + encodeURIComponent(text)}
        >
          <Download size={16} aria-hidden="true" /> Baixar .txt
        </a>
        <button type="button" className="accent-button" onClick={close}>
          Já guardei
        </button>
      </div>
    </div>
  );
}

function TwoFactor() {
  const { data, error, load } = useAsync('account/mfa');
  const [step, setStep] = useState(''),
    [setup, setSetup] = useState(null),
    [codes, setCodes] = useState(null),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState('');
  async function send(route, body, after) {
    setBusy(true);
    setFailure('');
    try {
      const result = await request(route, body);
      await after(result);
    } catch (err) {
      setFailure(err.message);
    } finally {
      setBusy(false);
    }
  }
  const form = (e) => Object.fromEntries(new FormData(e.currentTarget));
  if (!data) return <p className="muted">{error || 'Carregando…'}</p>;
  return (
    <section className="setting">
      <div className="setting-head">
        <Smartphone size={22} aria-hidden="true" />
        <div>
          <h3>Verificação em duas etapas</h3>
          <p>
            {data.enabled
              ? `Ativa. Restam ${data.recoveryLeft} códigos de recuperação.`
              : 'Peça um código do celular além da senha ao entrar. Funciona com Google Authenticator, Microsoft Authenticator, 1Password e similares.'}
          </p>
        </div>
        <span className={'pill ' + (data.enabled ? 'ok' : '')}>{data.enabled ? 'Ativa' : 'Desligada'}</span>
      </div>
      {codes && (
        <RecoveryCodes
          codes={codes}
          close={() => {
            setCodes(null);
            load();
          }}
        />
      )}
      {!data.available && !data.enabled && (
        <p className="form-note">Este servidor ainda não tem a chave de proteção (NOSTAY_MFA_KEY) configurada.</p>
      )}
      {data.available && !data.enabled && !step && !codes && (
        <button className="accent-button" onClick={() => setStep('password')}>
          Ativar verificação em duas etapas
        </button>
      )}
      {step === 'password' && (
        <form
          className="stack-form narrow"
          onSubmit={(e) => {
            e.preventDefault();
            send('mfa/setup', form(e), (result) => {
              setSetup(result);
              setStep('scan');
            });
          }}
        >
          <label>
            Confirme sua senha
            <input name="password" type="password" required autoComplete="current-password" maxLength="128" />
          </label>
          {failure && <p role="alert">{failure}</p>}
          <div className="inline-actions">
            <button className="accent-button" disabled={busy}>Continuar</button>
            <button type="button" className="plain" onClick={() => setStep('')}>Cancelar</button>
          </div>
        </form>
      )}
      {step === 'scan' && setup && (
        <form
          className="mfa-setup"
          onSubmit={(e) => {
            e.preventDefault();
            send('mfa/enable', form(e), (result) => {
              setCodes(result.codes);
              setStep('');
              setSetup(null);
            });
          }}
        >
          <img
            className="qr"
            src={'data:image/svg+xml;utf8,' + encodeURIComponent(setup.qr)}
            alt="QR Code para cadastrar o Vemora Host no aplicativo autenticador"
          />
          <div className="stack-form">
            <p>
              <b>1.</b> Abra o aplicativo autenticador e leia o QR Code.
              <br />
              <b>2.</b> Sem câmera? Digite a chave:
            </p>
            <code className="secret">{setup.secret}</code>
            <label>
              <span>
                <b>3.</b> Código de 6 dígitos
              </span>
              <input name="code" required inputMode="numeric" pattern="[0-9 ]{6,7}" maxLength="7" autoComplete="one-time-code" className="code-input" placeholder="000000" />
            </label>
            {failure && <p role="alert">{failure}</p>}
            <div className="inline-actions">
              <button className="accent-button" disabled={busy}>Ativar</button>
              <button type="button" className="plain" onClick={() => { setStep(''); setSetup(null); }}>Cancelar</button>
            </div>
          </div>
        </form>
      )}
      {data.enabled && !codes && !step && (
        <div className="inline-actions">
          <button className="ghost-button" onClick={() => setStep('recovery')}>Gerar novos códigos</button>
          <button className="ghost-button danger" onClick={() => setStep('disable')}>Desativar</button>
        </div>
      )}
      {(step === 'recovery' || step === 'disable') && (
        <form
          className="stack-form narrow"
          onSubmit={(e) => {
            e.preventDefault();
            const body = form(e);
            if (step === 'disable')
              send('mfa/disable', body, async () => {
                setStep('');
                await load();
              });
            else
              send('mfa/recovery', body, (result) => {
                setCodes(result.codes);
                setStep('');
              });
          }}
        >
          <label>
            Senha atual
            <input name="password" type="password" required autoComplete="current-password" maxLength="128" />
          </label>
          <label>
            Código do aplicativo ou de recuperação
            <input name="code" required autoComplete="one-time-code" maxLength="40" className="code-input" />
          </label>
          {failure && <p role="alert">{failure}</p>}
          <div className="inline-actions">
            <button className={step === 'disable' ? 'accent-button danger' : 'accent-button'} disabled={busy}>
              {step === 'disable' ? 'Desativar verificação' : 'Gerar códigos'}
            </button>
            <button type="button" className="plain" onClick={() => setStep('')}>Cancelar</button>
          </div>
        </form>
      )}
    </section>
  );
}

function Security() {
  const { refresh } = useSite();
  const { data, error, load } = useAsync('account/security');
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [failure, setFailure] = useState('');
  async function act(route) {
    setBusy(true);
    setFailure('');
    setMessage('');
    try {
      await request(route, {});
      if (route === 'sessions/revoke-all') return void (await refresh());
      await load();
      setMessage(route === 'email/request' ? 'Enviamos o link de confirmação. Confira sua caixa de entrada.' : 'Outras sessões encerradas.');
    } catch (e) {
      setFailure(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (!data) return <p className="muted">{error || 'Carregando…'}</p>;
  return (
    <div className="settings">
      {failure && <p role="alert">{failure}</p>}
      {message && <p role="status" className="form-note">{message}</p>}
      <section className="setting">
        <div className="setting-head">
          <MailCheck size={22} aria-hidden="true" />
          <div>
            <h3>E-mail</h3>
            <p>{data.email}</p>
          </div>
          <span className={'pill ' + (data.verified ? 'ok' : 'warn')}>{data.verified ? 'Confirmado' : 'Não confirmado'}</span>
        </div>
        {!data.verified &&
          (data.mailAvailable ? (
            <button className="ghost-button" disabled={busy} onClick={() => act('email/request')}>
              Enviar link de confirmação
            </button>
          ) : (
            <p className="form-note">O envio de e-mails ainda não está ativo neste servidor.</p>
          ))}
      </section>
      <TwoFactor />
      <section className="setting">
        <div className="setting-head">
          <LogOut size={22} aria-hidden="true" />
          <div>
            <h3>Sessões ativas</h3>
            <p>{data.sessions.length === 1 ? 'Só este aparelho está conectado.' : data.sessions.length + ' aparelhos conectados.'}</p>
          </div>
        </div>
        <ul className="session-list">
          {data.sessions.map((session, i) => (
            <li key={i}>
              <b>{session.current ? 'Este aparelho' : 'Outro aparelho'}</b>
              <span>Expira em {new Date(session.expires).toLocaleString('pt-BR', { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </li>
          ))}
        </ul>
        <div className="inline-actions">
          <button className="ghost-button" disabled={busy || data.sessions.length < 2} onClick={() => act('sessions/revoke-others')}>
            Encerrar outras sessões
          </button>
          <button className="ghost-button" disabled={busy} onClick={() => act('sessions/revoke-all')}>
            Sair de todos os aparelhos
          </button>
        </div>
      </section>
    </div>
  );
}

function Privacy({ navigate }) {
  const { refresh } = useSite();
  const [confirm, setConfirm] = useState(false),
    [busy, setBusy] = useState(false),
    [failure, setFailure] = useState('');
  return (
    <div className="settings">
      <section className="setting">
        <div className="setting-head">
          <Download size={22} aria-hidden="true" />
          <div>
            <h3>Baixar meus dados</h3>
            <p>Um arquivo JSON com perfil, reservas, pagamentos, mensagens, avaliações e atividade da conta.</p>
          </div>
        </div>
        <a className="ghost-button" href="/api/account/export" download>
          <Download size={16} aria-hidden="true" /> Baixar cópia
        </a>
      </section>
      <section className="setting danger-zone">
        <div className="setting-head">
          <Trash2 size={22} aria-hidden="true" />
          <div>
            <h3>Excluir conta</h3>
            <p>
              Remove nome, e-mail, telefone, preferências e acessos. Reservas e lançamentos financeiros ficam guardados
              sem os seus dados de contato pelo prazo exigido em lei. Não dá para desfazer.
            </p>
          </div>
        </div>
        {!confirm ? (
          <button className="ghost-button danger" onClick={() => setConfirm(true)}>
            Quero excluir minha conta
          </button>
        ) : (
          <form
            className="stack-form narrow"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setFailure('');
              try {
                await request('account/delete', Object.fromEntries(new FormData(e.currentTarget)));
                await refresh();
                navigate('/');
              } catch (err) {
                setFailure(err.message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Senha atual
              <input name="password" type="password" required autoComplete="current-password" maxLength="128" />
            </label>
            <label>
              Digite EXCLUIR para confirmar
              <input name="confirm" required pattern="EXCLUIR" autoComplete="off" />
            </label>
            {failure && <p role="alert">{failure}</p>}
            <div className="inline-actions">
              <button className="accent-button danger" disabled={busy}>
                {busy ? 'Excluindo…' : 'Excluir conta definitivamente'}
              </button>
              <button type="button" className="plain" onClick={() => setConfirm(false)}>
                Cancelar
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}

export default function AccountCenter({ navigate, next }) {
  const { user } = useSite();
  const initial = new URLSearchParams(window.location.search).get('aba');
  const [tab, setTab] = useState(tabs.some(([k]) => k === initial) ? initial : 'perfil');
  return (
    <main className="container account-center">
      <header className="account-hero">
        <span className="avatar-lg" aria-hidden="true">
          {user.name[0].toUpperCase()}
        </span>
        <div>
          <span className="eyebrow-text">Minha conta</span>
          <h1>{user.name}</h1>
          <p>
            {user.email}
            {user.verified && (
              <span className="pill ok">
                <BadgeCheck size={14} aria-hidden="true" /> E-mail confirmado
              </span>
            )}
          </p>
        </div>
        <div className="account-links">
          {next && (
            <button className="accent-button" onClick={() => navigate(next)}>
              Continuar
            </button>
          )}
          <button className="ghost-button" onClick={() => navigate('/viajante')}>
            Painel do viajante
          </button>
          <button className="ghost-button" onClick={() => navigate('/anfitriao')}>
            Painel do anfitrião
          </button>
        </div>
      </header>
      <nav className="account-tabs" aria-label="Seções da conta">
        {tabs.map(([key, label, Icon]) => (
          <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => setTab(key)}>
            <Icon size={17} aria-hidden="true" /> {label}
          </button>
        ))}
      </nav>
      <div className="account-body">
        {tab === 'perfil' && <Profile />}
        {tab === 'seguranca' && <Security />}
        {tab === 'avisos' && (
          <>
            <ContactPreferences />
            <DevicePush />
          </>
        )}
        {tab === 'privacidade' && <Privacy navigate={navigate} />}
      </div>
    </main>
  );
}
