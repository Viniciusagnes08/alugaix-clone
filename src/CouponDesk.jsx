// Create and follow discount codes: the host's own, or the ones Vemora pays for from its commission.
import React, { useEffect, useState } from 'react';
import { Check, Copy, Pause, Play, Plus, TicketPercent, Trash2 } from 'lucide-react';
import { Modal, request } from './Store';
import { money } from './data';
import { br } from './reports';
import './coupons.css';

const benefit = (c) =>
  (c.kind === 'percent' ? `${c.rate}% de desconto` : `${money(c.rate)} de desconto`) + (c.max ? `, até ${money(c.max)}` : '');
const span = (c) =>
  c.starts && c.ends ? `De ${br(c.starts)} a ${br(c.ends)}` : c.ends ? `Até ${br(c.ends)}` : c.starts ? `A partir de ${br(c.starts)}` : 'Sem prazo';

export default function CouponDesk({ path: route, stays, own, say }) {
  const [list, setList] = useState(null),
    [adding, setAdding] = useState(false),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [copied, setCopied] = useState('');
  const load = () =>
    request(route)
      .then((r) => setList(r.list))
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  async function act(action, code) {
    if (busy) return;
    setBusy(code);
    setError('');
    try {
      await request(route, { action, code });
      await load();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  }
  async function copy(c) {
    try {
      await navigator.clipboard.writeText(window.location.origin + (c.stay ? '/imovel/' + c.stay : '/buscar') + '?cupom=' + c.code);
      setCopied(c.code);
      setTimeout(() => setCopied(''), 2200);
    } catch {}
  }
  return (
    <div className="cp">
      <div className="cp-intro">
        <p>
          {own
            ? 'O desconto sai do valor da sua reserva. O link já aplica o cupom para quem abrir.'
            : 'O desconto sai da comissão da Vemora, até o limite dela, e o anfitrião recebe o mesmo. O link já aplica o cupom para quem abrir.'}
        </p>
        <button className="cp-new" onClick={() => setAdding(true)}>
          <Plus size={16} /> Criar cupom
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!list && !error && <p>Carregando cupons…</p>}
      {list?.length === 0 && (
        <div className="cp-none">
          <TicketPercent size={28} strokeWidth={1.5} aria-hidden="true" />
          <b>Nenhum cupom criado</b>
          <span>Crie um código, divulgue o link e acompanhe quantas reservas ele trouxe.</span>
        </div>
      )}
      <ul>
        {list?.map((c) => (
          <li key={c.code} className={c.active ? '' : 'off'}>
            <div>
              <b className="cp-code">{c.code}</b>
              <span>{benefit(c)}</span>
            </div>
            <div>
              <span>{c.stayName || (own ? 'Todos os seus imóveis' : 'Todos os imóveis')}</span>
              <small>
                {span(c)}
                {c.minNights > 1 && ` · ${c.minNights} noites ou mais`}
              </small>
            </div>
            <div>
              <span>{c.uses === 1 ? '1 reserva' : `${c.uses} reservas`}</span>
              <small>{c.limit ? `Limite de ${c.limit}` : 'Sem limite de uso'}</small>
            </div>
            <div className="cp-tools">
              {c.active && (
                <button onClick={() => copy(c)}>
                  {copied === c.code ? <Check size={15} /> : <Copy size={15} />} {copied === c.code ? 'Copiado' : 'Copiar link'}
                </button>
              )}
              <button disabled={!!busy} onClick={() => act('toggle', c.code)} aria-label={c.active ? 'Pausar cupom' : 'Reativar cupom'} title={c.active ? 'Pausar cupom' : 'Reativar cupom'}>
                {c.active ? <Pause size={15} /> : <Play size={15} />}
              </button>
              {!c.uses && (
                <button disabled={!!busy} onClick={() => window.confirm('Excluir este cupom?') && act('remove', c.code)} aria-label="Excluir cupom" title="Excluir cupom">
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {adding && (
        <NewCoupon
          {...{ route, stays, own }}
          close={() => setAdding(false)}
          done={async () => {
            setAdding(false);
            await load();
            say?.('Cupom criado');
          }}
        />
      )}
    </div>
  );
}

function NewCoupon({ route, stays, own, close, done }) {
  const [kind, setKind] = useState('percent'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    const f = Object.fromEntries(new FormData(e.currentTarget));
    const number = (key) => (f[key] ? Number(f[key]) : undefined);
    setBusy(true);
    setError('');
    try {
      await request(route, {
        action: 'save', code: f.code, kind, rate: number('rate'), max: kind === 'percent' ? number('max') : undefined, stay: number('stay'),
        minNights: number('minNights') || 1, starts: f.starts, ends: f.ends, limit: number('limit'), each: number('each') || 1,
      });
      await done();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Novo cupom" close={() => !busy && close()} kind="cp-sheet">
      <form onSubmit={submit}>
        <label>
          Código
          <input name="code" required minLength={3} maxLength={20} pattern="[A-Za-z0-9]+" autoCapitalize="characters" autoComplete="off" spellCheck="false" placeholder="VERAO10" />
        </label>
        <div className="cp-kind" role="radiogroup" aria-label="Tipo de desconto">
          {[
            ['percent', 'Porcentagem'],
            ['amount', 'Valor em reais'],
          ].map(([key, text]) => (
            <button type="button" role="radio" key={key} aria-checked={kind === key} onClick={() => setKind(key)}>
              {text}
            </button>
          ))}
        </div>
        <div className="cp-pair">
          <label>
            {kind === 'percent' ? 'Desconto (%)' : 'Desconto (R$)'}
            <input name="rate" type="number" required min={kind === 'percent' ? 1 : 0.01} max={kind === 'percent' ? 100 : 100000} step={kind === 'percent' ? 1 : 0.01} />
          </label>
          {kind === 'percent' && (
            <label>
              Desconto máximo (R$, opcional)
              <input name="max" type="number" min=".01" step=".01" />
            </label>
          )}
          <label>
            Mínimo de noites
            <input name="minNights" type="number" min="1" max="90" defaultValue="1" />
          </label>
          <label className={kind === 'amount' ? 'whole' : undefined}>
            Imóvel
            <select name="stay">
              <option value="">{own ? 'Todos os seus imóveis' : 'Todos os imóveis'}</option>
              {stays.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Começa em (opcional)
            <input name="starts" type="date" />
          </label>
          <label>
            Termina em (opcional)
            <input name="ends" type="date" />
          </label>
          <label>
            Total de usos (opcional)
            <input name="limit" type="number" min="1" />
          </label>
          <label>
            Usos por pessoa
            <input name="each" type="number" min="1" max="100" defaultValue="1" />
          </label>
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="cp-new wide" disabled={busy}>
          {busy ? 'Salvando…' : 'Criar cupom'}
        </button>
      </form>
    </Modal>
  );
}
