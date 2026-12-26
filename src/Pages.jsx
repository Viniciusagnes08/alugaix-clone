import React, { useState } from 'react';
import { CheckCircle2, Clock3, Mail, MessagesSquare, ShieldCheck } from 'lucide-react';
import { request, useSite } from './Store';

const topics = [
  ['hospedagem', 'Dúvida sobre hospedagem'],
  ['reserva', 'Ajuda com uma reserva'],
  ['proprietario', 'Quero anunciar ou ter gestão'],
  ['privacidade', 'Privacidade e dados pessoais'],
  ['outro', 'Outro assunto'],
];

export function Contact({ navigate, Link }) {
  const { user } = useSite();
  const [sent, setSent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const initial = new URLSearchParams(window.location.search).get('assunto');
  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await request('contact', {
        ...Object.fromEntries(form),
        consent: form.get('consent') === 'on',
      });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="container simple-page contact-page">
      <div className="contact-intro">
        <span className="eyebrow-text">Atendimento</span>
        <h1>
          Fale com a <em>equipe Vemora.</em>
        </h1>
        <p className="intro">
          Conte o que precisa. A mensagem chega ao painel da equipe, que responde pelo e-mail informado.
        </p>
        <ul className="contact-facts">
          <li>
            <Clock3 size={18} aria-hidden="true" /> Respostas em dias úteis
          </li>
          <li>
            <MessagesSquare size={18} aria-hidden="true" /> Já tem reserva? Fale direto com o anfitrião no
            painel do viajante.
          </li>
          <li>
            <ShieldCheck size={18} aria-hidden="true" /> Nunca pedimos senha ou dados de cartão por mensagem.
          </li>
        </ul>
      </div>
      <div className="panel-card">
        {sent ? (
          <div className="form-success" role="status">
            <CheckCircle2 size={36} aria-hidden="true" />
            <h2>Mensagem enviada</h2>
            <p>Obrigado! A equipe vai responder pelo e-mail que você informou.</p>
            <Link to="/buscar" navigate={navigate} className="accent-button">
              Voltar às estadias
            </Link>
          </div>
        ) : (
          <form className="stack-form" onSubmit={submit}>
            <div className="pair">
              <label>
                Nome
                <input name="name" required minLength="2" maxLength="70" autoComplete="name" defaultValue={user?.name} />
              </label>
              <label>
                Telefone (opcional)
                <input name="phone" type="tel" maxLength="20" autoComplete="tel" placeholder="(45) 99999-0000" />
              </label>
            </div>
            <label>
              E-mail para resposta
              <input name="email" type="email" required maxLength="254" autoComplete="email" defaultValue={user?.email} />
            </label>
            <label>
              Assunto
              <select name="topic" required defaultValue={topics.some(([k]) => k === initial) ? initial : ''}>
                <option value="" disabled>
                  Escolha um assunto
                </option>
                {topics.map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Mensagem
              <textarea name="body" required minLength="10" maxLength="3000" rows="6" placeholder="Como podemos ajudar?" />
            </label>
            <label className="hp" aria-hidden="true">
              Site
              <input name="website" tabIndex="-1" autoComplete="off" />
            </label>
            <label className="check">
              <input type="checkbox" name="consent" required />
              <span>
                Autorizo o uso destes dados para responder a esta mensagem, conforme a{' '}
                <Link to="/privacidade" navigate={navigate}>
                  política de privacidade
                </Link>
                .
              </span>
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="accent-button wide" disabled={busy}>
              <Mail size={18} aria-hidden="true" /> {busy ? 'Enviando…' : 'Enviar mensagem'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

export function Privacy({ navigate, Link }) {
  const sections = [
    [
      'O que guardamos',
      'Nome, e-mail, telefone (se você informar), senha protegida, reservas, pagamentos registrados, mensagens com anfitriões, avaliações, preferências de contato, a versão dos termos que você aceitou e o histórico de ações na conta. Ao entrar com o Google, recebemos nome, e-mail verificado e o identificador da conta Google. De quem anuncia, pedimos um documento e uma foto para conferir a identidade: as imagens ficam cifradas e são apagadas após a decisão ou em até 30 dias; ficam só o nome, o país, o tipo de documento e o resultado. Denúncias de anúncios guardam o texto e, se houver, o seu contato.',
    ],
    [
      'Para que usamos',
      'Para criar e proteger sua conta, confirmar e organizar reservas, calcular valores e repasses, enviar os avisos que você autorizou e responder ao atendimento. Se você pede aviso de uma cidade, usamos seu e-mail uma única vez, quando houver estadia lá, e o apagamos depois do envio ou em um ano.',
    ],
    [
      'Com quem compartilhamos',
      'O anfitrião vê o necessário para receber você. O servidor de e-mail e a Meta, dona do WhatsApp, recebem o endereço ou número e a mensagem. Ofertas só chegam a quem pediu. Calendários compartilhados mostram apenas datas indisponíveis. Fotos e textos dos anúncios são públicos. O mapa e a busca de endereço usam OpenStreetMap, que recebe só o texto pesquisado. No Pix com confirmação automática, o PicPay recebe seu nome, e-mail, documento e endereço de internet; o documento não fica guardado aqui. No cartão, quando disponível, a Stripe recebe seu e-mail e os dados do cartão, que não passam por aqui. O texto da sua avaliação é público, com seu primeiro nome e o mês da estadia; o recado para a equipe não.',
    ],
    [
      'Neste navegador',
      'Simulações de reserva e favoritos de quem ainda não entrou ficam apenas neste navegador. Se você ligar as notificações, guardamos o endereço que o navegador cria para este aparelho, e a mensagem passa cifrada pelo serviço dele (Google, Apple, Mozilla ou Microsoft). Desligar apaga esse endereço. Contamos visitas somando páginas vistas e a origem do acesso, sem cookie de rastreamento e sem guardar quem visitou. A contagem respeita o sinal de privacidade do navegador (Global Privacy Control).',
    ],
    [
      'Seus direitos',
      'Em Minha conta você edita o perfil, baixa uma cópia dos seus dados e exclui a conta. Registros financeiros e de reservas podem ser mantidos pelo prazo exigido em lei, sem os seus dados de contato. Para outras solicitações, use o formulário de contato com o assunto Privacidade.',
    ],
  ];
  return (
    <main className="container simple-page privacy-page">
      <span className="eyebrow-text">Privacidade e dados</span>
      <h1>
        Seus dados, <em>com transparência.</em>
      </h1>
      <div className="privacy-grid">
        {sections.map(([title, text]) => (
          <section key={title} className="panel-card">
            <h2>{title}</h2>
            <p>{text}</p>
          </section>
        ))}
      </div>
      <div className="owner-actions">
        <Link to="/entrar" navigate={navigate} className="accent-button">
          Gerenciar meus dados
        </Link>
        <Link to="/contato?assunto=privacidade" navigate={navigate} className="text-link">
          Falar sobre privacidade
        </Link>
      </div>
    </main>
  );
}
