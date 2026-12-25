// Reviews: the section of a listing page, the guest's own review and the host's page to answer.
import React, { useEffect, useState } from 'react';
import { EyeOff, MessageSquareQuote, Pencil, Reply, Star } from 'lucide-react';
import { request } from './Store';
import { tr } from './i18n';
import './reviews.css';

const oneDecimal = (n) => n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const monthOf = (month) => new Date(month + '-15T12:00:00Z').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const amount = (n) => (n === 1 ? '1 avaliação' : `${n} avaliações`);

export function Stars({ score, size = 15 }) {
  return (
    <span className="rv-stars" role="img" aria-label={`Nota ${score} de 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} strokeWidth={1.6} className={n <= score ? 'on' : ''} aria-hidden="true" />
      ))}
    </span>
  );
}

export function ListingReviews({ stay }) {
  const [page, setPage] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const real = !stay.demo && !stay.review && stay.reviews > 0;
  async function load(before) {
    setBusy(true);
    setError(false);
    try {
      const next = await request(`listings/${stay.id}/reviews` + (before ? '?before=' + before : ''));
      setPage((old) => (before ? { ...next, list: [...old.list, ...next.list] } : next));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (real) load();
  }, [stay.id, real]);
  if (stay.demo && stay.reviews)
    return (
      <div className="review-summary">
        <b>
          <Star size={26} fill="currentColor" aria-hidden="true" />
          {oneDecimal(stay.rating)}
        </b>
        <p>Nota ilustrativa deste imóvel de exemplo.</p>
      </div>
    );
  if (!real) return <p>Ainda sem avaliações. Só quem conclui a estadia pelo Vemora Host pode avaliar.</p>;
  const most = Math.max(...(page?.spread || [1]), 1);
  return (
    <>
      <div className="rv-summary">
        <div>
          <b>{oneDecimal(page?.average ?? stay.rating)}</b>
          <Stars score={Math.round(page?.average ?? stay.rating)} size={18} />
          <span>{amount(page?.total ?? stay.reviews)} de quem se hospedou aqui</span>
        </div>
        {page && (
          <dl aria-label="Notas recebidas">
            {page.spread.map((n, i) => (
              <div key={i}>
                <dt>{5 - i}</dt>
                <dd>
                  <i style={{ width: (n / most) * 100 + '%' }} />
                </dd>
                <dd>{n}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      {page?.list.length > 0 && (
        <ul className="rv-list">
          {page.list.map((r) => (
            <li key={r.id}>
              <header>
                <span className="rv-face" aria-hidden="true">
                  {r.name[0]}
                </span>
                <div>
                  <b>{r.name}</b>
                  <small>Estadia em {monthOf(r.month)}</small>
                </div>
                <Stars score={r.score} />
              </header>
              <p>{r.text}</p>
              {r.reply && (
                <blockquote>
                  <b>Resposta do anfitrião</b>
                  <p>{r.reply}</p>
                </blockquote>
              )}
            </li>
          ))}
        </ul>
      )}
      {page && !page.texts && <p className="rv-quiet">Até agora, quem se hospedou deixou só a nota.</p>}
      {page?.more && (
        <button className="ghost-button" disabled={busy} onClick={() => load(page.list.at(-1).id)}>
          {busy ? 'Carregando…' : 'Ver mais avaliações'}
        </button>
      )}
      {error && (
        <p role="alert">
          Não foi possível carregar as avaliações.{' '}
          <button className="plain" onClick={() => load(page?.list.at(-1)?.id)}>
            Tentar novamente
          </button>
        </p>
      )}
    </>
  );
}

// Fields to review a stay: what goes to the listing and what stays with the team.
export function ReviewFields() {
  const [size, setSize] = useState(0);
  return (
    <>
      <label className="field">
        <span>Sua avaliação no anúncio (opcional)</span>
        <textarea
          name="review"
          rows="4"
          maxLength="1000"
          placeholder="Como era o lugar, a chegada e a região?"
          onChange={(e) => setSize(e.target.value.length)}
        />
        <small>
          Aparece com seu primeiro nome e o mês da estadia. Não inclua telefone, e-mail ou links.{size > 800 && ` ${size}/1000`}
        </small>
      </label>
      <label className="field">
        <span>Recado só para a equipe (opcional)</span>
        <textarea name="comment" rows="2" maxLength="1200" placeholder="Algo que o anfitrião e outros viajantes não precisam ler." />
      </label>
    </>
  );
}

export function MyReview({ response, busy, takeBack }) {
  return (
    <div className="rv-mine">
      <Stars score={response.score} size={20} />
      {response.hidden ? (
        <p className="rv-off">
          <EyeOff size={16} aria-hidden="true" /> <span>A equipe ocultou seu texto. Motivo: {tr(response.hidden)}. A nota continua valendo.</span>
        </p>
      ) : (
        !response.review && <p className="rv-quiet">Você deixou só a nota.</p>
      )}
      {response.review && <p>{response.review}</p>}
      {response.reply && (
        <blockquote>
          <b>Resposta do anfitrião</b>
          <p>{response.reply}</p>
        </blockquote>
      )}
      {response.review && !response.hidden && (
        <button className="rv-take" disabled={busy} onClick={() => window.confirm('Retirar seu texto do anúncio? A nota continua valendo.') && takeBack()}>
          Retirar meu texto do anúncio
        </button>
      )}
    </div>
  );
}

export function HostReviews({ stay, say }) {
  const [list, setList] = useState(null),
    [open, setOpen] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [pending, setPending] = useState(false);
  const load = () =>
    request('host/reviews')
      .then((r) => setList(r.list))
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  async function answer(booking, text) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await request('host/reviews', { action: 'reply', booking, text });
      await load();
      setOpen('');
      say(text ? 'Resposta publicada no anúncio.' : 'Resposta retirada do anúncio.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (!list) return error ? <p role="alert">{error}</p> : <p>Carregando avaliações…</p>;
  const mine = list.filter((r) => !stay || r.stayId === stay.id),
    waiting = mine.filter((r) => r.text && !r.hidden && !r.reply),
    rows = pending ? waiting : mine;
  if (!mine.length)
    return (
      <div className="vh-none">
        <MessageSquareQuote size={26} strokeWidth={1.5} aria-hidden="true" />
        <b>Nenhuma avaliação ainda</b>
        <span>Depois da saída, o hóspede recebe um convite para avaliar. As notas e os textos aparecem aqui.</span>
      </div>
    );
  return (
    <div className="rv-host">
      <div className="vh-stats">
        <div>
          <small>Nota média</small>
          <strong>{oneDecimal(mine.reduce((sum, r) => sum + r.score, 0) / mine.length)}</strong>
        </div>
        <div>
          <small>Avaliações</small>
          <strong>{mine.length}</strong>
        </div>
        <div>
          <small>Sem resposta</small>
          <strong>{waiting.length}</strong>
        </div>
      </div>
      <div className="vh-chips" role="group" aria-label="Filtrar avaliações">
        <button aria-pressed={!pending} onClick={() => setPending(false)}>
          Todas
        </button>
        <button aria-pressed={pending} onClick={() => setPending(true)}>
          Sem resposta
        </button>
      </div>
      <ul className="rv-list one">
        {rows.map((r) => (
          <li key={r.booking}>
            <header>
              <span className="rv-face" aria-hidden="true">
                {r.name[0]}
              </span>
              <div>
                <b>{r.name}</b>
                <small>
                  {r.stay} · {monthOf(r.end.slice(0, 7))}
                </small>
              </div>
              <Stars score={r.score} />
            </header>
            {r.hidden && (
              <p className="rv-off">
                <EyeOff size={16} aria-hidden="true" /> <span>A equipe ocultou este texto. Motivo: {tr(r.hidden)}.</span>
              </p>
            )}
            {r.text ? <p>{r.text}</p> : <p className="rv-quiet">O hóspede deixou só a nota.</p>}
            {r.reply && open !== r.booking && (
              <blockquote>
                <b>Sua resposta</b>
                <p>{r.reply}</p>
              </blockquote>
            )}
            {r.text && !r.hidden && open !== r.booking && (
              <button
                onClick={() => {
                  setError('');
                  setOpen(r.booking);
                }}
              >
                {r.reply ? <Pencil size={15} /> : <Reply size={16} />} {r.reply ? 'Editar resposta' : 'Responder'}
              </button>
            )}
            {open === r.booking && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  answer(r.booking, new FormData(e.currentTarget).get('text').trim());
                }}
              >
                <label>
                  Sua resposta
                  <textarea name="text" rows="3" maxLength="1000" defaultValue={r.reply} required={!r.reply} autoFocus />
                </label>
                <small>Todos que abrirem o anúncio podem ler. Não inclua telefone, e-mail ou links.</small>
                {error && <p role="alert">{error}</p>}
                <div className="vh-tools">
                  <button type="button" disabled={busy} onClick={() => setOpen('')}>
                    Voltar
                  </button>
                  <button className="vh-dark" disabled={busy}>
                    Publicar resposta
                  </button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      {!rows.length && <p className="rv-quiet">Você respondeu a todas.</p>}
    </div>
  );
}
