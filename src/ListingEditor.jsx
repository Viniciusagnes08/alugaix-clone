import React, { useEffect, useRef, useState } from 'react';
import { track } from './visits';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  CircleDashed,
  Clock3,
  Images,
  Info,
  ListChecks,
  MapPin,
  Minus,
  NotebookPen,
  Plus,
  ScrollText,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { loginFor } from './Account';
import { Amenities, Facts, Gallery, amenityIcon } from './DetailParts';
import PhotoPicker, { photoMin } from './PhotoPicker';
import { clearDraft, readDraft, saveDraft } from './drafts';
import { request, useSite } from './Store';
import { addDays, amenities, quote } from './rules';
import PriceLines, { conditions } from './PriceLines';
import { hourText, houseDefaults, houseHours, houseOf, policies } from './policies';
import { HouseList, afterLine, freeLine, policyNames } from './HouseRules';
import { money } from './data';
import { locale, tr } from './i18n';
import { countries, countryName, countryOf } from './places';
import './editor.css';

const LocationPicker = React.lazy(() => import('./LocationPicker'));
const steps = [
  ['espaco', 'Seu espaço', NotebookPen],
  ['local', 'Localização', MapPin],
  ['fotos', 'Fotos', Images],
  ['comodidades', 'Comodidades', Sparkles],
  ['preco', 'Preço', Wallet],
  ['regras', 'Regras', ScrollText],
  ['revisao', 'Revisão', ListChecks],
];
const blank = {
  name: '',
  description: '',
  city: '',
  area: '',
  guests: 2,
  rooms: 1,
  beds: 1,
  baths: 1,
  features: [],
  price: '',
  cleaning: '',
  weekend: '',
  extraFee: '',
  extraAfter: 2,
  weekly: '',
  monthly: '',
  minNights: 1,
  point: null,
  country: '',
  cancellation: 'flexible',
  house: houseDefaults,
};
// The browser usually knows the country of its user: "pt-BR", "en-AU".
const homeCountry = () => {
  const code = (navigator.languages || [navigator.language]).map((l) => l.split('-')[1]?.toUpperCase()).find((c) => countries.includes(c));
  return code || '';
};
const countryOptions = () => countries.map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1], locale));
// Accepts 1200, 1.200, 1.200,50 and 1,200.50: only one or two digits at the end are cents.
export const value = (text) => {
  const [, whole, cents = ''] = String(text).trim().match(/^(.*?)(?:[.,](\d{1,2}))?$/) || [];
  const n = Number((whole || '0').replace(/[.,]/g, '') + '.' + (cents || '0'));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
};

const prices = (form) => ({
  weekend: value(form.weekend || 0),
  weekly: Number(form.weekly || 0),
  monthly: Number(form.monthly || 0),
  minNights: form.minNights,
  extra: value(form.extraFee || 0) > 0 ? { after: Math.min(form.extraAfter, form.guests), fee: value(form.extraFee) } : null,
});

// What is still missing in each step. An empty answer means the step is done.
function gaps(form, photos, minimum) {
  const price = value(form.price),
    cleaning = value(form.cleaning || 0);
  return {
    espaco:
      form.name.trim().length < 2
        ? 'Dê um nome ao anúncio.'
        : form.description.trim().length < 20
          ? 'Conte um pouco sobre o espaço, em pelo menos 20 letras.'
          : '',
    local:
      !form.country || form.city.trim().length < 2 || form.area.trim().length < 2
        ? 'Informe o país, a cidade e o bairro.'
        : !form.point
          ? 'Marque o imóvel no mapa.'
          : '',
    fotos:
      photos.length < minimum
        ? minimum === 1
          ? 'Adicione pelo menos uma foto.'
          : `Adicione pelo menos ${minimum} fotos.`
        : '',
    comodidades: '',
    preco:
      !(price > 0) || price > 100000
        ? 'Informe o valor da diária.'
        : !(cleaning >= 0) || cleaning > 100000
          ? 'Confira a taxa de limpeza.'
          : Number(form.weekly || 0) > 60 || Number(form.monthly || 0) > 60
            ? 'Os descontos vão até 60%.'
            : form.monthly && Number(form.monthly) < Number(form.weekly || 0)
              ? 'O desconto de 28 noites não pode ser menor que o de 7.'
              : '',
    regras: form.house.until && form.house.until <= form.house.checkin ? 'O horário final da entrada deve ser depois do inicial.' : '',
    revisao: '',
  };
}

function Stepper({ label, hint, name, form, change, max }) {
  const n = form[name];
  return (
    <div className="ed-step-row" role="group" aria-label={label}>
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <div>
        <button type="button" aria-label="Diminuir" disabled={n <= 1} onClick={() => change({ [name]: n - 1 })}>
          <Minus size={17} />
        </button>
        <output aria-live="polite">{n}</output>
        <button type="button" aria-label="Aumentar" disabled={n >= max} onClick={() => change({ [name]: n + 1 })}>
          <Plus size={17} />
        </button>
      </div>
    </div>
  );
}

function Money({ label, name, form, change }) {
  return (
    <label>
      <span>{label}</span>
      <div>
        <i>R$</i>
        <input
          inputMode="decimal"
          value={form[name]}
          placeholder="0,00"
          onChange={(e) => change({ [name]: e.target.value.replace(/[^\d.,]/g, '').slice(0, 10) })}
        />
      </div>
    </label>
  );
}
function Percent({ label, name, form, change }) {
  return (
    <label>
      <span>{label}</span>
      <div className="ed-percent">
        <input inputMode="numeric" value={form[name]} placeholder="0" onChange={(e) => change({ [name]: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
        <i>%</i>
      </div>
    </label>
  );
}

// Check-in times and reminders follow the clock of the place, not the one of whoever is typing.
function LocalTime({ point }) {
  const [zone, setZone] = useState('');
  useEffect(() => {
    if (!point) return;
    let live = true;
    request('places/zone?lat=' + point[0] + '&lng=' + point[1])
      .then((r) => live && setZone(r.timezone))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [point?.join()]);
  if (!point || !zone) return null;
  return (
    <p className="ed-clock">
      <Clock3 size={17} aria-hidden="true" />
      <span>
        Hora local do imóvel: {new Date().toLocaleTimeString('pt-BR', { timeZone: zone, hour: '2-digit', minute: '2-digit' })}. Entrada, saída e
        lembretes seguem esse relógio.
      </span>
    </p>
  );
}

function Switch({ label, hint, on, change }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="ed-switch" onClick={() => change(!on)}>
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

function Hour({ label, name, house, change, empty }) {
  return (
    <label>
      <span>{label}</span>
      <select value={house[name]} onChange={(e) => change({ [name]: e.target.value })}>
        {empty && <option value="">{empty}</option>}
        {houseHours[name].map((h) => (
          <option key={h} value={h}>
            {hourText(h)}
          </option>
        ))}
      </select>
    </label>
  );
}

function PreviewCard({ form, cover }) {
  const price = value(form.price);
  return (
    <div className="ed-card" aria-hidden="true">
      <div className="ed-card-photo">{cover ? <img src={cover} alt="" /> : <Images size={30} strokeWidth={1.4} />}</div>
      <strong>{form.name || 'Nome do anúncio'}</strong>
      <span>{[form.area, form.city].filter(Boolean).join(', ') || 'Bairro, cidade'}</span>
      <span>
        <b>{money(price > 0 ? price : 0)}</b> / noite
      </span>
    </div>
  );
}

export default function ListingEditor({ path, navigate }) {
  const { user, list } = useSite();
  const pathname = path.split('?')[0];
  const id = Number(pathname.match(/^\/anunciar\/editar\/(\d+)$/)?.[1]) || null;
  const fromTeam = new URLSearchParams(path.split('?')[1]).get('de') === 'admin';
  const back = fromTeam ? '/admin?aba=imoveis' : '/anfitriao?aba=imoveis';
  if (!user)
    return (
      <main className="container ed-gate">
        <h1>Anuncie seu imóvel</h1>
        <p>Entre ou crie uma conta para cadastrar fotos, valores e localização.</p>
        <button className="accent-button" onClick={() => navigate(loginFor(path))}>
          Entrar ou criar conta
        </button>
      </main>
    );
  const stay = id && list.find((s) => s.id === id && (s.mine || user.modules?.includes('imoveis')));
  if (id && !stay)
    return (
      <main className="container ed-gate">
        <h1>Anúncio não encontrado</h1>
        <p>Ele pode ter sido removido ou pertence a outra conta.</p>
        <button className="accent-button" onClick={() => navigate(back)}>
          Voltar
        </button>
      </main>
    );
  return <Editor key={id || 'novo'} {...{ stay, navigate, back, user }} />;
}

function Editor({ stay, navigate, back, user }) {
  const { refresh, terms } = useSite();
  const [form, setForm] = useState(() =>
    stay
      ? {
          ...Object.fromEntries(Object.keys(blank).map((k) => [k, stay[k] ?? blank[k]])),
          ...stay.source,
          price: String(stay.price),
          cleaning: String(stay.cleaning),
          ...Object.fromEntries(['weekend', 'weekly', 'monthly'].map((k) => [k, stay[k] ? String(stay[k]) : ''])),
          minNights: stay.minNights || 1,
          extraFee: stay.extra ? String(stay.extra.fee) : '',
          extraAfter: stay.extra?.after || Math.min(2, stay.guests),
          point: [stay.lat, stay.lng],
          country: countryOf(stay),
          house: houseOf(stay.house),
        }
      : { ...blank, country: homeCountry() },
  );
  const [photos, setPhotoList] = useState(() => (stay ? stay.photos.map((url) => ({ url })) : []));
  const [step, setStep] = useState(0),
    [dirty, setDirty] = useState(false),
    [tried, setTried] = useState({}),
    [ready, setReady] = useState(!!stay),
    [restored, setRestored] = useState(false),
    [kept, setKept] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const top = useRef(),
    sent = useRef(false);
  const minimum = stay ? Math.min(photoMin, stay.photos.length) : photoMin;
  const missing = gaps(form, photos, minimum);
  const [key, title] = steps[step];
  const change = (part) => {
    setDirty(true);
    setForm((f) => ({ ...f, ...part }));
  };
  const setHouse = (part) => change({ house: { ...form.house, ...part } });
  const setPhotos = (next) => {
    setPhotoList((now) => {
      const list = typeof next === 'function' ? next(now) : next;
      if (list.map((p) => p.url).join() !== now.map((p) => p.url).join()) setDirty(true);
      return list;
    });
  };
  useEffect(() => {
    if (stay) return;
    let live = true;
    readDraft(user.id).then((draft) => {
      if (!live) return;
      if (draft?.form) {
        setForm({ ...blank, ...draft.form });
        setPhotoList(draft.photos || []);
        setStep(Math.min(draft.step || 0, steps.length - 1));
        setRestored(true);
      }
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (stay || !dirty || !ready) return;
    const timer = setTimeout(async () => {
      if (sent.current) return;
      setKept((await saveDraft(user.id, { form, photos, step })) !== undefined);
    }, 700);
    return () => clearTimeout(timer);
  }, [form, photos, step, dirty, ready]);
  // A new listing is kept as a draft; edits are not, so leaving needs a warning.
  useEffect(() => {
    if (!stay || !dirty) return;
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  function show(i) {
    setStep(i);
    setRestored(false);
    setError('');
    window.scrollTo({ top: 0 });
    top.current?.focus({ preventScroll: true });
  }
  function next() {
    setTried((t) => ({ ...t, [key]: true }));
    if (missing[key]) return;
    show(step + 1);
  }
  function leave() {
    if (stay && dirty && !window.confirm('Sair sem salvar as alterações?')) return;
    navigate(back);
  }
  async function restart() {
    if (!window.confirm('Apagar este rascunho e começar do zero?')) return;
    await clearDraft(user.id);
    setForm({ ...blank, country: homeCountry() });
    setPhotoList([]);
    setDirty(false);
    setRestored(false);
    setKept(false);
    setTried({});
    show(0);
  }
  async function save() {
    const first = steps.findIndex(([k]) => missing[k]);
    if (first >= 0) {
      setTried(Object.fromEntries(steps.map(([k]) => [k, true])));
      return show(first);
    }
    if (busy) return;
    setBusy(true);
    setError('');
    const { point, extraFee, extraAfter, ...rest } = form;
    try {
      const done = await request(stay ? 'listings/' + stay.id : 'listings', {
        ...rest,
        price: value(form.price),
        cleaning: value(form.cleaning || 0),
        ...prices(form),
        photos: photos.map((p) => p.url),
        lat: point[0],
        lng: point[1],
        terms,
      });
      sent.current = true;
      if (!stay) track('listed');
      if (!stay) await clearDraft(user.id);
      setDirty(false);
      await refresh();
      navigate(back + '&salvo=' + (done.review ? 'analise' : stay ? 'edicao' : 'novo'));
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  if (!ready) return <p className="status-bar">Carregando…</p>;
  const preview = { ...form, id: stay?.id, photos: photos.map((p) => p.url), name: form.name || 'Nome do anúncio' };
  const moved =
    stay &&
    !stay.review &&
    !user.modules?.includes('imoveis') &&
    form.point &&
    (form.country !== countryOf(stay) ||
      form.city.trim() !== stay.city ||
      Math.abs(form.point[0] - stay.lat) > 0.02 ||
      Math.abs(form.point[1] - stay.lng) > 0.02);
  const alert = tried[key] && missing[key];
  // One week from a Friday shows the weekend price and the weekly discount at work.
  const sample = value(form.price) > 0 && quote({ price: value(form.price), cleaning: value(form.cleaning || 0), rates: {}, ...prices(form) }, '2027-01-01', addDays('2027-01-01', Math.max(form.minNights, form.weekly ? 7 : 3)), { guests: form.guests });
  const tips = [
    [photos.length >= photoMin, 'Pelo menos 5 fotos'],
    [form.description.trim().length >= 200, 'Descrição com mais de 200 letras'],
    [form.features.length >= 4, 'Quatro comodidades ou mais'],
    [form.name.trim().length >= 15, 'Nome que descreve o lugar'],
  ];
  return (
    <main className="ed container">
      <header className="ed-top">
        <button type="button" className="ed-back" onClick={leave}>
          <ArrowLeft size={17} /> Voltar ao painel
        </button>
        {!stay && kept && (
          <span className="ed-kept" role="status">
            <Check size={15} /> Rascunho salvo neste navegador
          </span>
        )}
        <h1>{stay ? 'Editar anúncio' : 'Novo anúncio'}</h1>
      </header>
      <div className="ed-grid">
        <nav className="ed-nav" aria-label="Etapas do anúncio">
          <p className="ed-progress">
            Etapa {step + 1} de {steps.length} · <b>{title}</b>
          </p>
          <ol>
            {steps.map(([k, label, Icon], i) => {
              const done = k !== 'revisao' && (stay || k !== 'comodidades' || form.features.length > 0) && !missing[k];
              return (
                <li key={k}>
                  <button
                    type="button"
                    aria-current={i === step ? 'step' : undefined}
                    className={(done ? 'done ' : '') + (tried[k] && missing[k] ? 'gap' : '')}
                    onClick={() => show(i)}
                  >
                    <i>{done ? <Check size={16} /> : <Icon size={16} />}</i>
                    <span>{label}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <section className="ed-main" ref={top} tabIndex={-1} aria-label={title}>
          {restored && (
            <p className="ed-note">
              <Info size={17} aria-hidden="true" />
              <span>Continuamos de onde você parou.</span>
              <button type="button" onClick={restart}>
                Começar do zero
              </button>
            </p>
          )}
          {key === 'espaco' && (
            <>
              <h2>Conte sobre o seu espaço</h2>
              <p className="ed-lead">É o que o viajante lê primeiro. Escreva como se estivesse recebendo alguém.</p>
              <label>
                <span>
                  Nome do anúncio <small>{form.name.length}/100</small>
                </span>
                <input
                  value={form.name}
                  maxLength={100}
                  placeholder="Ex.: Casa com jardim a 5 minutos da praia"
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
              <label>
                <span>
                  Descrição <small>{form.description.length}/2500</small>
                </span>
                <textarea
                  value={form.description}
                  maxLength={2500}
                  rows={8}
                  placeholder="O que torna o lugar especial? Como são os ambientes? O que há por perto?"
                  onChange={(e) => change({ description: e.target.value })}
                />
              </label>
              <div className="ed-steppers">
                <Stepper label="Hóspedes" hint="Capacidade máxima" name="guests" max={16} {...{ form, change }} />
                <Stepper label="Quartos" name="rooms" max={40} {...{ form, change }} />
                <Stepper label="Camas" name="beds" max={40} {...{ form, change }} />
                <Stepper label="Banheiros" name="baths" max={40} {...{ form, change }} />
              </div>
            </>
          )}
          {key === 'local' && (
            <>
              <h2>Onde fica?</h2>
              <p className="ed-lead">O viajante vê só a região aproximada. O endereço completo você combina depois da reserva.</p>
              <React.Suspense fallback={<div className="pick-map loading">Carregando mapa…</div>}>
                <LocationPicker
                  point={form.point}
                  setPoint={(point) => change({ point })}
                  hint={[form.area, form.city, form.city && form.country && countryName(form.country)].filter(Boolean).join(', ')}
                  onPlace={(row) =>
                    change({ country: row.country || form.country, city: row.city || form.city, area: row.area || (row.city === form.city ? form.area : '') })
                  }
                />
              </React.Suspense>
              <LocalTime point={form.point} />
              <label>
                <span>País</span>
                <select value={form.country} onChange={(e) => change({ country: e.target.value })}>
                  <option value="">Escolha o país</option>
                  {countryOptions().map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ed-pair">
                <label>
                  <span>Cidade</span>
                  <input value={form.city} maxLength={100} onChange={(e) => change({ city: e.target.value })} />
                </label>
                <label>
                  <span>Bairro ou região</span>
                  <input value={form.area} maxLength={100} onChange={(e) => change({ area: e.target.value })} />
                </label>
              </div>
              {moved && (
                <p className="ed-note warn">
                  <Info size={17} aria-hidden="true" />
                  <span>Mudar o endereço envia o anúncio para nova análise. Ele sai das buscas até a equipe aprovar.</span>
                </p>
              )}
            </>
          )}
          {key === 'fotos' && (
            <>
              <h2>Mostre o lugar</h2>
              <p className="ed-lead">Fotos deitadas, com luz do dia. Inclua sala, cozinha, cada quarto e o banheiro.</p>
              <PhotoPicker photos={photos} setPhotos={setPhotos} />
            </>
          )}
          {key === 'comodidades' && (
            <>
              <h2>O que o lugar oferece?</h2>
              <p className="ed-lead">Marque só o que o hóspede encontra ao chegar.</p>
              <div className="ed-amenities">
                {amenities.map((x) => {
                  const Icon = amenityIcon(x);
                  const on = form.features.includes(x);
                  return (
                    <button
                      type="button"
                      key={x}
                      aria-pressed={on}
                      onClick={() =>
                        change({ features: amenities.filter((y) => (y === x ? !on : form.features.includes(y))) })
                      }
                    >
                      <Icon size={24} strokeWidth={1.6} aria-hidden="true" />
                      {tr(x)}
                      {on && <Check size={16} className="tick" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          {key === 'preco' && (
            <>
              <h2>Quanto custa ficar aí?</h2>
              <p className="ed-lead">Você muda quando quiser e pode definir valores especiais por data no calendário.</p>
              <div className="ed-pair ed-money">
                <Money label="Diária" name="price" form={form} change={change} />
                <Money label="Taxa de limpeza por estadia" name="cleaning" form={form} change={change} />
              </div>
              <h3>Opcional</h3>
              <p className="hint">Deixe em branco o que não usar.</p>
              <div className="ed-pair ed-small">
                <Money label="Diária de sexta e sábado" name="weekend" form={form} change={change} />
                <Money label="Por hóspede extra, por noite" name="extraFee" form={form} change={change} />
                <Percent label="Desconto a partir de 7 noites" name="weekly" form={form} change={change} />
                <Percent label="Desconto a partir de 28 noites" name="monthly" form={form} change={change} />
              </div>
              <div className="ed-steppers">
                <Stepper label="Mínimo de noites" hint="Estadias menores não aparecem para reserva" name="minNights" max={60} {...{ form, change }} />
                {value(form.extraFee) > 0 && (
                  <Stepper label="Hóspedes incluídos na diária" hint="Acima disso, vale o preço por hóspede extra" name="extraAfter" max={form.guests} {...{ form, change }} />
                )}
              </div>
              {sample && (
                <dl className="ed-bill">
                  <dt className="ed-bill-title">
                    Exemplo: {sample.nights} noites a partir de sexta, {form.guests === 1 ? '1 hóspede' : `${form.guests} hóspedes`}
                  </dt>
                  <PriceLines price={sample} />
                  <div>
                    <dt>O viajante paga</dt>
                    <dd>{money(sample.total)}</dd>
                  </div>
                </dl>
              )}
              {stay && <p className="hint">Reservas já feitas mantêm os valores originais.</p>}
            </>
          )}
          {key === 'regras' && (
            <>
              <h2>Quais são as regras?</h2>
              <p className="ed-lead">O viajante vê tudo antes de reservar. Mudanças valem só para novas reservas.</p>
              <div className="ed-hours">
                <Hour label="Entrada a partir das" name="checkin" house={form.house} change={setHouse} />
                <Hour label="Entrada até" name="until" house={form.house} change={setHouse} empty="Qualquer horário" />
                <Hour label="Saída até as" name="checkout" house={form.house} change={setHouse} />
                <Hour label="Silêncio a partir das" name="quiet" house={form.house} change={setHouse} empty="Sem horário definido" />
              </div>
              <div className="ed-steppers">
                <Switch
                  label="Aceita pets"
                  on={form.features.includes('Aceita pets')}
                  change={(on) => change({ features: amenities.filter((x) => (x === 'Aceita pets' ? on : form.features.includes(x))) })}
                />
                <Switch label="Indicado para crianças" on={form.house.children} change={(children) => setHouse({ children })} />
                <Switch label="É permitido fumar" on={form.house.smoking} change={(smoking) => setHouse({ smoking })} />
                <Switch label="Festas e eventos são permitidos" on={form.house.parties} change={(parties) => setHouse({ parties })} />
              </div>
              <h3 id="ed-policy">Se o viajante cancelar</h3>
              <p className="hint">Escolha quanto do valor pago volta para ele.</p>
              <div className="ed-policies" role="radiogroup" aria-labelledby="ed-policy">
                {Object.keys(policies).map((key) => (
                  <button type="button" role="radio" key={key} aria-checked={form.cancellation === key} onClick={() => change({ cancellation: key })}>
                    <b>{policyNames[key]}</b>
                    <span>{freeLine(key)}.</span>
                    <span>{afterLine[key]}</span>
                  </button>
                ))}
              </div>
              <label>
                <span>
                  Outras regras (opcional) <small>{form.house.note.length}/600</small>
                </span>
                <textarea
                  value={form.house.note}
                  maxLength={600}
                  rows={4}
                  placeholder="Ex.: Tire os sapatos ao entrar. A piscina fecha às 22h."
                  onChange={(e) => setHouse({ note: e.target.value })}
                />
              </label>
            </>
          )}
          {key === 'revisao' && (
            <>
              <h2>{stay ? 'Confira e salve' : 'Tudo certo para enviar?'}</h2>
              <p className="ed-lead">É assim que o viajante vai ver o anúncio.</p>
              {steps.some(([k]) => missing[k]) && (
                <ul className="ed-missing">
                  {steps.map(
                    ([k], i) =>
                      missing[k] && (
                        <li key={k}>
                          <button type="button" onClick={() => show(i)}>
                            {missing[k]} <ArrowRight size={15} />
                          </button>
                        </li>
                      ),
                  )}
                </ul>
              )}
              <article className="ed-preview">
                <h3>{preview.name}</h3>
                <p>{[form.area, form.city, form.country && countryName(form.country)].filter(Boolean).join(', ')}</p>
                {photos.length > 0 && <Gallery stay={preview} />}
                <Facts stay={preview} />
                <p className="ed-description">{form.description}</p>
                {form.features.length > 0 && <Amenities stay={preview} all={amenities} />}
                <div className="ed-rules">
                  <HouseList house={form.house} pets={form.features.includes('Aceita pets')} />
                  <p>{freeLine(form.cancellation)}.</p>
                  {conditions({ ...prices(form) }).map((text) => (
                    <p key={text}>{text}</p>
                  ))}
                </div>
              </article>
              {!stay && (
                <p className="agree">
                  Ao enviar, você declara que pode alugar este imóvel e aceita os{' '}
                  <a href="/termos" target="_blank">
                    Termos de uso
                  </a>
                  .
                </p>
              )}
            </>
          )}
        </section>
        <aside className="ed-side">
          <small className="ed-side-title">Prévia na busca</small>
          <PreviewCard form={form} cover={photos[0]?.url} />
          <small className="ed-side-title">Anúncios completos convencem mais</small>
          <ul className="ed-tips">
            {tips.map(([done, text]) => (
              <li key={text} className={done ? 'done' : ''}>
                {done ? <CircleCheck size={17} /> : <CircleDashed size={17} />} {text}
              </li>
            ))}
          </ul>
        </aside>
      </div>
      <footer className="ed-bar">
        {(alert || error) && (
          <p className="ed-alert" role="alert">
            {error || missing[key]}
          </p>
        )}
        <div>
          <button type="button" disabled={!step || busy} onClick={() => show(step - 1)}>
            <ArrowLeft size={17} /> Anterior
          </button>
          <span>
            {stay && step < steps.length - 1 && (
              <button type="button" className={dirty ? 'strong' : ''} disabled={!dirty || busy} onClick={save}>
                {busy ? 'Salvando…' : 'Salvar alterações'}
              </button>
            )}
            {step < steps.length - 1 ? (
              <button type="button" className={stay ? '' : 'strong'} disabled={busy} onClick={stay ? () => show(step + 1) : next}>
                {stay ? 'Próxima' : 'Continuar'} <ArrowRight size={17} />
              </button>
            ) : (
              <button type="button" className="strong" disabled={busy || (stay && !dirty)} onClick={save}>
                {busy
                  ? 'Enviando…'
                  : stay
                    ? 'Salvar alterações'
                    : user.modules?.includes('imoveis')
                      ? 'Publicar anúncio'
                      : 'Enviar para análise'}
              </button>
            )}
          </span>
        </div>
      </footer>
    </main>
  );
}
