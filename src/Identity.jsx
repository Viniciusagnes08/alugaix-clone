// The host's identity: one card in the dashboard that explains, receives the photos and shows the answer.
import React, { useEffect, useState } from 'react';
import { BadgeCheck, Camera, Clock3, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Modal, request } from './Store';
import { shrink } from './PhotoPicker';
import { countries, countryName } from './places';
import { documentKinds } from './reasons';
import { locale, tr } from './i18n';
import './safety.css';

const homeCountry = () => (navigator.languages || [navigator.language]).map((l) => l.split('-')[1]?.toUpperCase()).find((c) => countries.includes(c)) || '';

function Photo({ label, hint, value, onChange }) {
  const [error, setError] = useState('');
  return (
    <label className={'id-photo ' + (value ? 'on' : '')}>
      {value ? <img src={value} alt="" /> : <Camera size={24} strokeWidth={1.6} aria-hidden="true" />}
      <span>
        <b>{label}</b>
        <small>{error || (value ? 'Toque para trocar' : hint)}</small>
      </span>
      <input
        type="file"
        accept="image/*"
        onChange={async (e) => {
          const [file] = e.target.files;
          e.target.value = '';
          if (!file) return;
          try {
            setError('');
            onChange((await shrink(file)).url);
          } catch (err) {
            setError(err.message);
          }
        }}
      />
    </label>
  );
}

function Send({ close, done }) {
  const [kind, setKind] = useState('identidade'),
    [photos, setPhotos] = useState({}),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const put = (side) => (url) => setPhotos((p) => ({ ...p, [side]: url }));
  const complete = photos.front && photos.selfie && (kind === 'passaporte' || photos.back);
  return (
    <Modal title="Verificar identidade" kind="vh" close={() => !busy && close()}>
      <form
        className="id-form"
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          setError('');
          try {
            await request('host/identity', { action: 'send', name: f.get('name'), country: f.get('country'), kind, ...photos, consent: f.get('consent') === 'on' });
            done();
          } catch (err) {
            setError(err.message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Nome completo, como está no documento
          <input name="name" required minLength="5" maxLength="120" autoComplete="name" />
        </label>
        <div className="vh-two">
          <label>
            Documento
            <select value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(documentKinds).map(([key, text]) => (
                <option key={key} value={key}>
                  {tr(text)}
                </option>
              ))}
            </select>
          </label>
          <label>
            País do documento
            <select name="country" required defaultValue={homeCountry()}>
              <option value="" disabled>
                Escolha
              </option>
              {countries
                .map((c) => [c, countryName(c)])
                .sort((a, b) => a[1].localeCompare(b[1], locale))
                .map(([code, name]) => (
                  <option key={code} value={code}>
                    {name}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="id-photos">
          <Photo label={kind === 'passaporte' ? 'Página com a foto' : 'Frente do documento'} hint="Inteiro, sem reflexo" value={photos.front} onChange={put('front')} />
          {kind !== 'passaporte' && <Photo label="Verso do documento" hint="Inteiro, sem reflexo" value={photos.back} onChange={put('back')} />}
          <Photo label="Você com o documento" hint="Rosto e documento na mesma foto" value={photos.selfie} onChange={put('selfie')} />
        </div>
        <label className="id-agree">
          <input type="checkbox" name="consent" required />
          <span>Autorizo o uso destas fotos só para conferir minha identidade. Elas ficam cifradas, só o responsável pela plataforma vê, e são apagadas logo após a decisão ou em até 30 dias.</span>
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="vh-tools">
          <button type="button" disabled={busy} onClick={close}>
            Voltar
          </button>
          <button className="vh-dark" disabled={busy || !complete}>
            {busy ? 'Enviando…' : 'Enviar para análise'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function IdentityCard({ say }) {
  const [state, setState] = useState(null),
    [open, setOpen] = useState(false);
  const load = () =>
    request('host/identity')
      .then(setState)
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  if (!state || (!state.needed && state.state !== 'ok')) return null;
  if (state.state === 'ok')
    return (
      <p className="id-ok">
        <BadgeCheck size={18} aria-hidden="true" /> Identidade verificada. Seus anúncios mostram o selo.
      </p>
    );
  const sent = state.state === 'sent',
    refused = state.state === 'refused';
  const Icon = sent ? Clock3 : refused ? TriangleAlert : ShieldCheck;
  return (
    <section className={'id-card ' + (refused ? 'warn' : '')}>
      <Icon size={24} strokeWidth={1.7} aria-hidden="true" />
      <div>
        <h3>{sent ? 'Identidade em análise' : refused ? 'Envie o documento de novo' : 'Verifique sua identidade'}</h3>
        <p>
          {sent
            ? 'A equipe confere e avisa você. Enquanto isso, pode seguir editando seus anúncios.'
            : refused
              ? tr(state.reason) + '. As fotos anteriores já foram apagadas.'
              : 'É preciso para publicar anúncios. Leva dois minutos: um documento com foto e uma foto sua com ele.'}
        </p>
        <div className="vh-tools">
          {sent ? (
            <button
              onClick={async () => {
                if (!window.confirm('Retirar o documento? As fotos são apagadas agora.')) return;
                await request('host/identity', { action: 'withdraw' }).catch(() => {});
                load();
              }}
            >
              Retirar documento
            </button>
          ) : (
            <button className="vh-dark" onClick={() => setOpen(true)}>
              {refused ? 'Enviar de novo' : 'Começar'}
            </button>
          )}
        </div>
      </div>
      {open && (
        <Send
          close={() => setOpen(false)}
          done={() => {
            setOpen(false);
            say('Documento enviado. Avisamos assim que a equipe conferir.');
            load();
          }}
        />
      )}
    </section>
  );
}

export function VerifiedHost() {
  return (
    <p className="id-seal">
      <BadgeCheck size={20} aria-hidden="true" />
      <span>
        <b>Anfitrião verificado</b> A equipe conferiu a identidade de quem anuncia.
      </span>
    </p>
  );
}
