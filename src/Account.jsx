import { GoogleLogin } from './GoogleLogin';
import React, { useState, useEffect, useRef } from 'react';
import { useSite, request } from './Store';
import { amenities, addDays, todayISO } from './rules';
import { money } from './data';
import { Compass, House, MapPin, ImagePlus, ArrowLeft, ArrowRight, Trash2 } from 'lucide-react';
import L from 'leaflet';
export const loginFor = (path) => '/entrar?voltar=' + encodeURIComponent(path);
export function Login({ navigate, path }) {
  const { user, refresh } = useSite();
  const [invited, setInvited] = useState(() => new URLSearchParams(path.split('?')[1]).has('convite'));
  const [join, setJoin] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const back = new URLSearchParams(path.split('?')[1]).get('voltar');
  const next = /^\/(imovel\/\d+|anunciar|viajante|viagens|buscar|admin)(\?|$)/.test(back) ? back : '/viagens';
  async function finish() {
    const updated = await refresh();
    const mode = updated?.user?.marketMode;
    if (mode || updated?.user?.admin || invited)
      navigate(back ? next : mode === 'host' ? '/anfitriao' : '/viajante');
  }
  async function choose(mode) {
    setBusy(true);
    setError('');
    try {
      await request('market-mode', {mode});
      await refresh();
      navigate(mode === 'host' ? '/anfitriao' : back && next !== '/anunciar' ? next : '/viajante');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request(
        invited ? 'accept' : join ? 'register' : 'login',
        Object.fromEntries(new FormData(e.currentTarget)),
      );
      await finish();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (user && (!user.marketMode || path.includes('modo=escolher')))
    return (
      <main className="container simple-page mode-chooser">
        <span className="eyebrow">Vemora Host</span>
        <h1>Como você quer começar?</h1>
        <p className="intro">Você pode mudar de modo pelo menu do perfil usando a mesma conta.</p>
        <div className="mode-grid">
          <button disabled={busy} onClick={()=>choose('traveler')}>
            <Compass aria-hidden="true"/><strong>Quero viajar</strong>
            <span>{back?.startsWith('/imovel/') ? 'Voltar ao imóvel e revisar as datas da reserva.' : 'Buscar imóveis por temporada e acompanhar minhas viagens.'}</span>
          </button>
          <button disabled={busy} onClick={()=>choose('host')}>
            <House aria-hidden="true"/><strong>Quero anunciar</strong>
            <span>Publicar meu imóvel, definir o preço da diária e organizar meu calendário.</span>
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
      </main>
    );
  if (user)
    return (
      <main className="container simple-page">
        <h1>Olá, {user.name}</h1>
        <button className="black-button" onClick={() => navigate(next)}>
          Continuar
        </button>
      </main>
    );
  return (
    <main className="auth-page">
      <div className="login-card">
        <h1>{invited ? 'Aceitar convite' : join ? 'Criar conta' : 'Entrar na conta'}</h1>
        <p>
          {back?.startsWith('/imovel/')
            ? 'Suas datas estão guardadas. Entre para revisar a reserva.'
            : 'Entre para reservar por temporada ou anunciar seu imóvel.'}
        </p>
        {!invited && <GoogleLogin done={finish} />}
        <form onSubmit={submit}>
          {invited && (
            <label>
              Código do convite
              <input name="code" type="password" required autoComplete="off" />
            </label>
          )}
          {join && (
            <label>
              Nome
              <input name="name" minLength="2" maxLength="70" required autoComplete="name" />
            </label>
          )}
          <label>
            E-mail
            <input required type="email" name="email" autoComplete="email" maxLength="254" />
          </label>
          <label>
            Senha
            <input
              required
              type="password"
              name="password"
              minLength="10"
              maxLength="128"
              autoComplete={invited || join ? 'new-password' : 'current-password'}
              placeholder="Pelo menos 10 caracteres"
            />
          </label>
          {error && <span role="alert">{error}</span>}
          <button className="black-button" disabled={busy}>
            {busy ? 'Aguarde…' : invited ? 'Definir senha e entrar' : join ? 'Criar conta' : 'Entrar'}
          </button>
        </form>
        <button
          className="plain"
          onClick={() => {
            setInvited(false);
            setJoin(!invited && !join);
            setError('');
          }}
        >
          {invited || join ? 'Já tenho uma conta' : 'Criar uma conta'}
        </button>
        {!invited && (
          <button
            className="plain"
            onClick={() => {
              setJoin(false);
              setInvited(true);
              setError('');
            }}
          >
            Tenho um convite
          </button>
        )}
      </div>
    </main>
  );
}
function Location({ point, setPoint }) {
  const ref = useRef();
  useEffect(() => {
    const map = L.map(ref.current).setView([-24.73, -53.74], 10);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap',
    }).addTo(map);
    let pin;
    map.on('click', (e) => {
      const coords = [+e.latlng.lat.toFixed(3), +e.latlng.wrap().lng.toFixed(3)];
      if (pin) pin.setLatLng(coords);
      else pin = L.circleMarker(coords, { color: '#111', fillOpacity: 1 }).addTo(map);
      setPoint(coords);
    });
    return () => map.remove();
  }, []);
  return (
    <>
      <h2>
        <MapPin /> Localização aproximada
      </h2>
      <p>Toque no mapa para escolher uma referência do bairro. O ponto ficará público.</p>
      <div className="pick-map" ref={ref} />
      <p role="status">{point?.join(', ') || 'Selecione um ponto'}</p>
    </>
  );
}
const asURL = (file) =>
  new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(reader.result);
    reader.onerror = () => fail(new Error('Erro de leitura da imagem'));
    reader.readAsDataURL(file);
  });
export function Listing({ navigate }) {
  const { user, refresh, list } = useSite();
  const [photos, setPhotos] = useState([]),
    [point, setPoint] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  if (!user)
    return (
      <main className="container simple-page">
        <h1>Anuncie seu imóvel</h1>
        <p>Entre ou crie uma conta para cadastrar fotos, valores e localização.</p>
        <button className="black-button" onClick={() => navigate(loginFor('/anunciar'))}>
          Entrar ou criar conta
        </button>
      </main>
    );
  async function upload(e) {
    const files = [...e.target.files];
    e.target.value = '';
    if (
      files.length + photos.length > 10 ||
      files.reduce((n, f) => n + f.size, 0) + photos.reduce((n, f) => n + f.size, 0) > 12 * 1024 * 1024
    )
      return setError('Envie até 10 fotos e 12 MB no total.');
    setBusy(true);
    setError('');
    try {
      const next = await Promise.all(files.map(async (f) => ({ url: await asURL(f), size: f.size })));
      setPhotos(photos.concat(next));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  function move(i, to) {
    const next = [...photos];
    next.splice(to, 0, next.splice(i, 1)[0]);
    setPhotos(next);
  }
  async function submit(e) {
    e.preventDefault();
    if (!photos.length || !point)
      return setError('Adicione pelo menos uma foto e marque a localização.');
    const form = new FormData(e.currentTarget),
      payload = Object.fromEntries(form);
    for (const key of ['price', 'cleaning', 'guests', 'rooms', 'beds', 'baths'])
      payload[key] = Number(payload[key]);
    setBusy(true);
    setError('');
    try {
      const { id } = await request('listings', {
        ...payload,
        features: form.getAll('feature'),
        photos: photos.map((f) => f.url),
        lat: point[0],
        lng: point[1],
      });
      await refresh();
      navigate('/anfitriao?aba=imoveis&imovel=' + id);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="editor container">
      <a href="/anfitriao?aba=imoveis">← Painel do anfitrião</a>
      <h1>Novo anúncio</h1>
      <form onSubmit={submit}>
        <h2>Cadastrar imóvel</h2>
        <label>
          Nome do anúncio
          <input name="name" required minLength="2" maxLength="100" />
        </label>
        <div className="pair">
          <label>
            Cidade
            <input name="city" required minLength="2" maxLength="100" />
          </label>
          <label>
            Bairro
            <input name="area" required minLength="2" maxLength="100" />
          </label>
        </div>
        <label>
          Sobre o espaço
          <textarea name="description" required minLength="2" maxLength="2500" rows="4" />
        </label>
        <div className="pair">
          {[
            ['guests', 'Hóspedes'],
            ['rooms', 'Quartos'],
            ['beds', 'Camas'],
            ['baths', 'Banheiros'],
            ['price', 'Diária (R$)'],
            ['cleaning', 'Limpeza (R$)'],
          ].map(([key, label], i) => (
            <label key={key}>
              {label}
              <input
                name={key}
                type="number"
                required
                defaultValue={i < 4 ? 1 : i === 5 ? 0 : ''}
                min={i < 4 ? 1 : i === 5 ? 0 : 0.01}
                step={i < 4 ? 1 : 0.01}
                max={i === 0 ? 16 : i < 4 ? 40 : 100000}
              />
            </label>
          ))}
        </div>
        <h2>Comodidades</h2>
        <div className="options">
          {amenities.map((x) => (
            <label key={x}>
              <input name="feature" type="checkbox" value={x} />
              {x}
            </label>
          ))}
        </div>
        <h2>
          <ImagePlus /> Fotos do imóvel
        </h2>
        <p>A primeira foto será a capa. Até 10 imagens e 12 MB no total.</p>
        <input
          type="file"
          multiple
          aria-label="Adicionar fotos"
          accept="image/jpeg,image/png,image/webp"
          onChange={upload}
          disabled={busy}
        />
        <div className="uploads">
          {photos.map((p, i) => (
            <div key={i}>
              <img src={p.url} alt={'Foto ' + (i + 1)} />
              <button type="button" aria-label="Anterior" disabled={!i} onClick={() => move(i, i - 1)}>
                <ArrowLeft />
              </button>
              <button
                type="button"
                aria-label="Próxima"
                disabled={i === photos.length - 1}
                onClick={() => move(i, i + 1)}
              >
                <ArrowRight />
              </button>
              <button
                type="button"
                aria-label="Excluir foto"
                onClick={() => setPhotos(photos.filter((_, j) => j !== i))}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </div>
        <Location point={point} setPoint={setPoint} />
        {error && <p role="alert">{error}</p>}
        <button className="black-button" disabled={busy}>
          {busy ? 'Processando…' : 'Publicar imóvel'}
        </button>
      </form>
    </main>
  );
}
const dateLabel = (s) => s.split('-').reverse().join('/');
export function Schedule({ stay, adminData, onRefresh, selectedDay }) {
  const site = useSite();
  const ranges = site.ranges,
    blocks = adminData
      ? adminData.bookings.filter((r) => !r.user && !r.cancelled && !r.external)
      : site.blocks;
  const refresh = onRefresh || site.refresh;
  const [mode, setMode] = useState('block'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState('');
  const today = todayISO(),
    limit = addDays(today, 730);
  const periods = ranges
    .filter((r) => r.stayId === stay.id)
    .sort((a, b) => a.start.localeCompare(b.start));
  const rates = [];
  for (const [date, price] of Object.entries(stay.rates).sort(([a], [b]) => a.localeCompare(b))) {
    if (date < today) continue;
    const prev = rates.at(-1);
    if (prev?.end === date && prev.price === price) prev.end = addDays(date, 1);
    else rates.push({ start: date, end: addDays(date, 1), price });
  }
  async function save(data) {
    setError('');
    setBusy(true);
    setMessage('');
    try {
      await request('listings/' + stay.id + '/calendar', data);
      await refresh();
      setMessage('Calendário atualizado.');
    } catch (e) {
      setError(e.message);
      await refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="schedule">
      <a className="mine" href={'/imovel/' + stay.id}>
        <img src={stay.image} alt="" />
        {stay.name} · {stay.city}
        {stay.paused ? ' · Pausado' : ''}
      </a>
      <details open={adminData ? true : undefined}>
        <summary>Disponibilidade e diárias</summary>
        <p>
          Diária base de {money(stay.price)}. A data de saída não entra no período. Reservas confirmadas
          mantêm o valor original.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            save({ mode, start: f.get('start'), end: f.get('end'), price: Number(f.get('price')) });
          }}
        >
          <label>
            Alteração
            <select
              value={mode}
              onChange={(e) => {
                setMode(e.target.value);
                setMessage('');
                setError('');
              }}
            >
              <option value="block">Bloquear noites</option>
              <option value="rate">Definir diária especial</option>
              <option value="reset">Restaurar diária base</option>
            </select>
          </label>
          <div className="pair">
            <label>
              Entrada
              <input
                required
                name="start"
                defaultValue={selectedDay >= today ? selectedDay : undefined}
                type="date"
                min={today}
                max={addDays(limit, -1)}
              />
            </label>
            <label>
              Saída
              <input
                required
                name="end"
                defaultValue={selectedDay >= today ? addDays(selectedDay, 1) : undefined}
                type="date"
                min={addDays(today, 1)}
                max={limit}
              />
            </label>
          </div>
          {mode === 'rate' && (
            <label>
              Nova diária (R$)
              <input required type="number" min=".01" max="100000" step=".01" name="price" />
            </label>
          )}
          <button className="black-button" disabled={busy}>
            Aplicar ao período
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        <section>
          <strong>Ocupação</strong>
          {periods.length ? (
            <ul>
              {periods.map((r) => {
                const block = blocks.find(
                  (b) => b.stayId === stay.id && b.start === r.start && b.end === r.end,
                );
                return (
                  <li key={r.start}>
                    {dateLabel(r.start)} a {dateLabel(r.end)}
                    {block ? (
                      <button
                        className="plain"
                        disabled={busy}
                        onClick={() => save({ mode: 'release', blockId: block.id })}
                      >
                        Desbloquear noites
                      </button>
                    ) : r.external ? (
                      ' · Calendário externo'
                    ) : (
                      ' · Reservado'
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p>Sem bloqueios ou reservas futuras.</p>
          )}
        </section>
        {rates.length > 0 && (
          <section>
            <strong>Diárias especiais</strong>
            <ul>
              {rates.map((r) => (
                <li key={r.start}>
                  {dateLabel(r.start)} a {dateLabel(r.end)} · {money(r.price)}
                </li>
              ))}
            </ul>
          </section>
        )}
      </details>
    </article>
  );
}
