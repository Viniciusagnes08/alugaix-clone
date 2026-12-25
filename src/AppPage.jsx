import React, { useEffect, useState } from 'react';
import { BellRing, Download, MonitorSmartphone, Share, SquarePlus } from 'lucide-react';
import { useSite, request } from './Store';
import { canInstall, install, installed, isApple, pushState, pushSupported, turnOff, turnOn, watchInstall } from './app';
import './app.css';

// Notifications on this device. Used in Minha conta and on the app page.
export function DevicePush() {
  const { user } = useSite();
  const [state, setState] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [sent, setSent] = useState(false);
  const load = () =>
    pushState()
      .then(setState)
      .catch((e) => setError(e.message));
  useEffect(() => {
    if (user && pushSupported()) load();
  }, [user?.id]);
  async function run(task) {
    setBusy(true);
    setError('');
    setSent(false);
    try {
      await task();
      await load();
    } catch (e) {
      setError(e.status ? e.message : 'Não foi possível ligar as notificações neste aparelho.');
    } finally {
      setBusy(false);
    }
  }
  const blocked = pushSupported() && Notification.permission === 'denied';
  return (
    <section className="app-push">
      <BellRing size={24} strokeWidth={1.7} aria-hidden="true" />
      <div>
        <h3>Notificações neste aparelho</h3>
        <p>Reservas, mensagens e pagamentos avisam na hora, mesmo com o site fechado.</p>
        {!pushSupported() ? (
          <p className="app-note">
            {isApple() && !installed() ? 'No iPhone e no iPad, instale primeiro o Vemora Host na tela de início e abra por lá.' : 'Este navegador não é compatível com as notificações.'}
          </p>
        ) : !user ? (
          <a href="/entrar?voltar=/aplicativo">Entre na sua conta para ligar</a>
        ) : blocked ? (
          <p className="app-note">As notificações estão bloqueadas neste navegador. Libere nas permissões do site e volte aqui.</p>
        ) : state && !state.on ? (
          <p className="app-note">As notificações do app estão desligadas no momento.</p>
        ) : (
          state && (
            <div className="app-actions">
              {state.here ? (
                <>
                  <button
                    className="ghost-button"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await request('push', { action: 'test' });
                        setSent(true);
                      })
                    }
                  >
                    Enviar um teste
                  </button>
                  <button className="plain" disabled={busy} onClick={() => run(turnOff)}>
                    Desligar neste aparelho
                  </button>
                </>
              ) : (
                <button
                  className="accent-button"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await turnOn(state.key);
                    })
                  }
                >
                  {busy ? 'Ligando…' : 'Ligar notificações'}
                </button>
              )}
            </div>
          )
        )}
        {sent && <p role="status">Teste enviado.</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </section>
  );
}

export default function AppPage() {
  const [, redraw] = useState(0);
  useEffect(() => watchInstall(() => redraw((n) => n + 1)), []);
  return (
    <main className="container simple-page app-page">
      <h1>
        Vemora Host no <em>seu celular</em>
      </h1>
      <p className="intro">Instale direto do navegador, sem loja de aplicativos. Abre em tela cheia, ocupa pouco espaço e avisa quando algo muda.</p>
      <section className="app-install">
        <img src="/icons/icon-192.png" alt="" width="96" height="96" />
        <div>
          {installed() ? (
            <>
              <h2>Instalado neste aparelho</h2>
              <p>Você já está usando o aplicativo.</p>
            </>
          ) : canInstall() ? (
            <>
              <h2>Pronto para instalar</h2>
              <p>O navegador pede uma confirmação e coloca o ícone na tela.</p>
              <button className="accent-button" onClick={install}>
                <Download size={18} aria-hidden="true" /> Instalar
              </button>
            </>
          ) : isApple() ? (
            <>
              <h2>No iPhone e no iPad</h2>
              <ol>
                <li>
                  <Share size={18} aria-hidden="true" /> Toque em Compartilhar no Safari.
                </li>
                <li>
                  <SquarePlus size={18} aria-hidden="true" /> Escolha Adicionar à Tela de Início.
                </li>
              </ol>
            </>
          ) : (
            <>
              <h2>Pelo menu do navegador</h2>
              <p>
                <MonitorSmartphone size={18} aria-hidden="true" /> No Chrome ou no Edge, abra o menu e escolha Instalar ou Adicionar à tela inicial.
              </p>
            </>
          )}
        </div>
      </section>
      <DevicePush />
    </main>
  );
}
