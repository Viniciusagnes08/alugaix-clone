import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useSite, Modal } from './Store';
import { readFilters, searchURL, filterStays, formatDate } from './booking';
import { tr } from './i18n';
import { amenities, quote } from './rules';
import { countryName } from './places';
import { forgetCoupon, savedCoupon } from './coupon';
import Waitlist from './Waitlist';
const MapPanel = React.lazy(() => import('./SearchMap'));
import { SlidersHorizontal, Map as MapIcon, List, TicketPercent, X } from 'lucide-react';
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
              {tr(x)}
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
                country: f.country,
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
export default function Results({ path, navigate, Card, Link }) {
  const { list, ranges } = useSite();
  const [active, setActive] = useState(null),
    [panel, setPanel] = useState(false),
    [visible, setVisible] = useState(false),
    [coupon, setCoupon] = useState(savedCoupon);
  const f = useMemo(() => readFilters(path), [path]);
  const items = useMemo(() => filterStays(list, f, ranges), [list, ranges, f]);
  const query = path.includes('?') ? path.slice(path.indexOf('?')) : '';
  const tags = {
    city: f.city && [f.city, f.country && countryName(f.country)].filter(Boolean).join(', '),
    country: !f.city && f.country && countryName(f.country),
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
        {coupon && (
          <p className="coupon-kept" role="status">
            <TicketPercent size={18} aria-hidden="true" />
            <span>Cupom {coupon} guardado. O desconto aparece quando você escolher o imóvel e as datas.</span>
            <button
              aria-label={`Remover cupom ${coupon}`}
              onClick={() => {
                forgetCoupon();
                setCoupon('');
              }}
            >
              <X size={16} />
            </button>
          </p>
        )}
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
                  navigate(searchURL({ ...f, [key]: '', ...(key === 'city' ? { country: '' } : {}), end: key === 'start' ? '' : f.end }))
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
              {tr(x)}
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
                price={quote(s, f.start, f.end, { guests: f.guests || 1 })}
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
        {!items.some((s) => !s.demo) && (
          <Waitlist key={f.city + f.country + f.query} city={f.city || f.query} country={f.country} samples={items.length > 0} />
        )}
      </div>
      {items.length > 0 && (
        <React.Suspense fallback={<aside className="map-panel"><div className="map loading" /></aside>}>
        <MapPanel
          items={items}
          active={active}
          setActive={setActive}
          visible={visible}
          query={query}
          navigate={navigate}
        />
        </React.Suspense>
      )}
      {panel && <Filters filters={f} navigate={navigate} close={() => setPanel(false)} />}
    </main>
  );
}
