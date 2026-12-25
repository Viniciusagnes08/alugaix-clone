import React, { useState } from 'react';
import { Flag } from 'lucide-react';
import { Modal, request, useSite } from './Store';
import { reportReasons } from './reasons';
import { tr } from './i18n';
import './safety.css';

export default function ReportListing({ stay }) {
  const { user } = useSite();
  const [open, setOpen] = useState(false),
    [done, setDone] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <>
      <button className="report-link" onClick={() => setOpen(true)}>
        <Flag size={15} aria-hidden="true" /> Denunciar este anúncio
      </button>
      {open && (
        <Modal title="Denunciar anúncio" kind="guest-sheet" close={() => !busy && setOpen(false)}>
          {done ? (
            <div className="report-done" role="status">
              <p>Recebemos sua denúncia. A equipe confere o anúncio e pode tirá-lo do ar. O anfitrião não fica sabendo quem avisou.</p>
              <button className="black-button" onClick={() => setOpen(false)}>
                Fechar
              </button>
            </div>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError('');
                try {
                  await request(`listings/${stay.id}/report`, Object.fromEntries(new FormData(e.currentTarget)));
                  setDone(true);
                } catch (err) {
                  setError(err.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="field">
                <span>O que há de errado?</span>
                <select name="reason" required defaultValue="">
                  <option value="" disabled>
                    Escolha o motivo
                  </option>
                  {Object.entries(reportReasons).map(([key, text]) => (
                    <option key={key} value={key}>
                      {tr(text)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Conte o que aconteceu</span>
                <textarea name="body" rows="4" required minLength="10" maxLength="2000" />
              </label>
              {!user && (
                <label className="field">
                  <span>Seu e-mail, se quiser resposta (opcional)</span>
                  <input name="email" type="email" maxLength="254" autoComplete="email" />
                </label>
              )}
              <input name="website" tabIndex="-1" autoComplete="off" aria-hidden="true" className="report-trap" />
              <small>O anfitrião não vê quem denunciou. Em perigo imediato, procure a polícia ou o serviço de emergência da sua região.</small>
              {error && <p role="alert">{error}</p>}
              <button className="black-button" disabled={busy}>
                {busy ? 'Enviando…' : 'Enviar denúncia'}
              </button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
