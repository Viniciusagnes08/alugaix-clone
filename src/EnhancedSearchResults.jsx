import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSite, Modal } from './Store';
import { readFilters, searchURL, filterStays, formatDate } from './booking';
import { amenities, quote } from './rules';
import { SlidersHorizontal, Map as MapIcon, List, X } from 'lucide-react';
import L from 'leaflet';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
function Filters({ filters, close, navigate }) {
  const [f, set] = useState(filters),
    { list, ranges } = useSite();
  const count = filterStays(list, f, ranges).length;
  const invalid = !!(f.min && f.max && Number(f.min) > Number(f.max));
  return (
    <Modal title="Filtros" close={close} kind="filters">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          navigate(searchURL(f));
          close();
        }}
      >
        <h3>Diária base</h3>
        <div className="pair">
          {[
            ['min', 'Mínimo (R$)'],
            ['max', 'Máximo (R$)'],
          ].map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min="0"
                step=".01"
                placeholder={key === 'max' ? 'Sem limite' : '0'}
                value={f[key]}
                onChange={(e) => set({ ...f, [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        {invalid && <p role="alert">O valor máximo deve ser maior ou igual ao mínimo.</p>}
        <h3>Estrutura</h3>
        {[
          ['rooms', 'Quartos'],
          ['beds', 'Camas'],
          ['baths', 'Banheiros'],
        ].map(([key, label]) => (
          <div className="guest-row" key={key}>
            {label}
            <div className="stepper">
              <button
                type="button"
                disabled={!+f[key]}
                aria-label={'Menos ' + label}
                onClick={() => set({ ...f, [key]: +f[key] - 1 })}
              >
                −
              </button>
              <span>{+f[key] ? f[key] + '+' : 'Todos'}</span>
              <button
                type="button"
                aria-label={'Mais ' + label}
                onClick={() => set({ ...f, [key]: +f[key] + 1 })}
              >
                +
              </button>
            </div>
          </div>
        ))}
        <h3>Comodidades</h3>
        <div className="options">
          {amenities.map((x) => (
            <label key={x}>
              <input
                type="checkbox"
                checked={f.features.includes(x)}
                onChange={(e) =>
                  set({
                    ...f,
                    features: e.target.checked ? [...f.features, x] : f.features.filter((y) => y !== x),
                  })
                }
              />
              {x}
            </label>
          ))}
        </div>
        <div className="sheet-actions">
          <button
            type="button"
            className="plain"
            onClick={() =>
              set({
                ...readFilters(''),
                city: f.city,
                start: f.start,
                end: f.end,
                query: f.query,
                guests: f.guests,
              })
            }
          >
            Redefinir
          </button>
          <button className="black-button" disabled={invalid}>
            Ver {count} {count === 1 ? 'imóvel' : 'imóveis'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
function MapPanel({ items, active, setActive, navigate, query, visible }) {
  const f = readFilters(query);
  const el = useRef(),
    map = useRef(),
    group = useRef(),
    pins = useRef({});
  useEffect(() => {
    const m = L.map(el.current, { scrollWheelZoom: false, zoomControl: false }).setView(
      [-24.73, -53.75],
      11,
    );
    L.control.zoom({ position: 'topright' }).addTo(m);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap',
    }).addTo(m);
    map.current = m;
    return () => m.remove();
  }, []);
  useEffect(() => {
    const m = map.current;
    m.invalidateSize();
    const layer = L.markerClusterGroup({
      maxClusterRadius: 65,
      showCoverageOnHover: false,
      iconCreateFunction: (c) =>
        L.divIcon({ className: 'price-pin', html: c.getChildCount() + ' imóveis', iconSize: [86, 32] }),
    });
    group.current = layer;
    pins.current = {};
    items.forEach((s) => {
      const pin = L.marker([s.lat, s.lng], {
        title: s.name,
        icon: L.divIcon({
          className: 'price-pin',
          html: 'R$ ' + (quote(s, f.start, f.end)?.total ?? s.price).toLocaleString('pt-BR'),
          iconSize: [102, 32],
        }),
      });
      pins.current[s.id] = pin;
      const popup = document.createElement('button');
      popup.className = 'popup-stay';
      popup.textContent = s.name + ' →';
      popup.onclick = () => navigate('/imovel/' + s.id + query);
      pin
        .bindPopup(popup)
        .on('mouseover', () => setActive(s.id))
        .on('mouseout', () => setActive(null));
      layer.addLayer(pin);
    });
    m.addLayer(layer);
    if (items.length) m.fitBounds(layer.getBounds(), { padding: [55, 60], maxZoom: 15 });
    return () => m.removeLayer(layer);
  }, [items, visible, query]);
  useEffect(() => {
    if (!active || !pins.current[active]) return;
    const node = group.current.getVisibleParent(pins.current[active])?.getElement();
    node?.classList.add('hot');
    return () => node?.classList.remove('hot');
  }, [active]);
  return (
    <aside className="map-panel">
      <div ref={el} className="map" role="region" aria-label="Mapa dos imóveis" />
      <div className="map-note">Localização aproximada</div>
    </aside>
  );
}
export default function Results({ path, navigate, Card, Link }) {
  const { list, ranges } = useSite();
  const [active, setActive] = useState(null),
    [panel, setPanel] = useState(false),
    [visible, setVisible] = useState(false);
  const f = useMemo(() => readFilters(path), [path]);
  const items = useMemo(() => filterStays(list, f, ranges), [list, ranges, f]);
  const query = path.includes('?') ? path.slice(path.indexOf('?')) : '';
  const tags = {
    city: f.city,
    query: f.query,
    start: f.start && formatDate(f.start) + ' – ' + formatDate(f.end),
    guests: f.guests && f.guests + (f.guests === 1 ? ' pessoa' : ' pessoas'),
    min: f.min && 'A partir de R$ ' + f.min,
    max: f.max && 'Até R$ ' + f.max,
    rooms: f.rooms && f.rooms + '+ quartos',
    beds: f.beds && f.beds + '+ camas',
    baths: f.baths && f.baths + '+ banheiros',
  };
  return (
    <main className={'results ' + (visible ? 'show-map' : '')}>
      <div className="result-content">
        <div className="results-topline">
          <h1>Encontre sua estadia</h1>
          {query && (
            <Link to="/buscar" navigate={navigate}>
              Limpar filtros
            </Link>
          )}
        </div>
        <div className="tools">
          <button onClick={() => setPanel(true)}>
            <SlidersHorizontal size={16} />
            Filtros
          </button>
          <select
            value={f.order}
            aria-label="Ordenar por"
            onChange={(e) => navigate(searchURL({ ...f, order: e.target.value }))}
          >
            <option value="">Relevância</option>
            <option value="menor">Menor preço</option>
            <option value="maior">Maior preço</option>
            <option value="nota">Avaliação</option>
          </select>
          <button className="map-switch" onClick={() => setVisible(!visible)}>
            {visible ? (
              <>
                <List size={16} />
                Lista
              </>
            ) : (
              <>
                <MapIcon size={16} />
                Mapa
              </>
            )}
          </button>
        </div>
        <div className="filter-summary">
          {Object.entries(tags)
            .filter(([, value]) => value)
            .map(([key, val]) => (
              <button
                key={key}
                onClick={() =>
                  navigate(searchURL({ ...f, [key]: '', end: key === 'start' ? '' : f.end }))
                }
              >
                {val}
                <X size={13} />
              </button>
            ))}
          {f.features.map((x) => (
            <button
              key={x}
              onClick={() => navigate(searchURL({ ...f, features: f.features.filter((t) => t !== x) }))}
            >
              {x}
              <X size={13} />
            </button>
          ))}
        </div>
        <p className="result-count" role="status">
          {items.length} {items.length === 1 ? 'imóvel disponível' : 'imóveis disponíveis'}
          {f.start ? ' · valor total para o período' : ''}
        </p>
        {items.length ? (
          <div className="cards-grid results-grid">
            {items.map((s) => (
              <Card
                key={s.id}
                stay={s}
                navigate={navigate}
                query={query}
                price={quote(s, f.start, f.end)}
                active={active === s.id}
                onHover={setActive}
              />
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <h2>Nenhuma estadia com esses filtros</h2>
            <p>Experimente outro período ou remova uma das condições.</p>
            {f.start ? (
              <Link
                to={searchURL({ ...f, start: '', end: '' })}
                navigate={navigate}
                className="black-button"
              >
                Buscar sem datas
              </Link>
            ) : (
              <Link to="/buscar" navigate={navigate} className="black-button">
                Ver todos
              </Link>
            )}
          </div>
        )}
      </div>
      {items.length > 0 && (
        <MapPanel
          items={items}
          active={active}
          setActive={setActive}
          visible={visible}
          query={query}
          navigate={navigate}
        />
      )}
      {panel && <Filters filters={f} navigate={navigate} close={() => setPanel(false)} />}
    </main>
  );
}
