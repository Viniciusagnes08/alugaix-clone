import React, { useEffect, useRef, useState } from 'react';
import { LoaderCircle, MapPin, Search } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { request } from './Store';
import { lang } from './i18n';

const pin = L.divIcon({ className: 'pick-pin', html: '<span></span>', iconSize: [30, 30], iconAnchor: [15, 28] });
const round = (at) => [+at.lat.toFixed(3), +at.wrap().lng.toFixed(3)];

// The public point is rounded to about 100 m, so the exact address stays private.
export default function LocationPicker({ point, setPoint, onPlace, hint }) {
  const box = useRef(),
    map = useRef(),
    marker = useRef(),
    choose = useRef(setPoint);
  choose.current = setPoint;
  const [query, setQuery] = useState(''),
    [rows, setRows] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const m = L.map(box.current, { scrollWheelZoom: false }).setView(point || [5, -30], point ? 14 : 2);
    map.current = m;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(m);
    m.on('click', (e) => choose.current(round(e.latlng)));
    const watch = new ResizeObserver(() => m.invalidateSize());
    watch.observe(box.current);
    return () => {
      watch.disconnect();
      m.remove();
      marker.current = null;
    };
  }, []);
  useEffect(() => {
    if (!point) return;
    if (!marker.current) {
      marker.current = L.marker(point, { icon: pin, draggable: true, keyboard: false }).addTo(map.current);
      marker.current.on('dragend', (e) => choose.current(round(e.target.getLatLng())));
    } else marker.current.setLatLng(point);
  }, [point]);
  async function search() {
    const text = query.trim() || hint;
    if (busy || !text) return;
    if (!query.trim()) setQuery(text);
    setBusy(true);
    setError('');
    setRows(null);
    try {
      setRows((await request('places?lang=' + lang + '&q=' + encodeURIComponent(text))).rows);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function pick(row) {
    setPoint([row.lat, row.lng]);
    map.current.setView([row.lat, row.lng], 15);
    onPlace?.(row);
    setRows(null);
  }
  return (
    <div className="pick-place">
      <div className="pick-search">
        <Search size={18} aria-hidden="true" />
        <input
          type="search"
          aria-label="Buscar endereço"
          placeholder="Rua, bairro ou cidade"
          maxLength={150}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            search();
          }}
        />
        <button type="button" onClick={search} disabled={busy}>
          {busy ? <LoaderCircle size={17} className="spin" aria-label="Buscando" /> : 'Buscar'}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {rows && !rows.length && (
        <p role="status">Nenhum endereço encontrado. Tente só a cidade e ajuste o ponto no mapa.</p>
      )}
      {rows?.length > 0 && (
        <ul className="pick-results">
          {rows.map((row) => (
            <li key={row.label}>
              <button type="button" onClick={() => pick(row)}>
                <MapPin size={17} aria-hidden="true" /> {row.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="pick-map" ref={box} />
      <p className="hint" role="status">
        {point
          ? 'Ponto marcado. Arraste o marcador ou toque no mapa para ajustar.'
          : 'Busque o endereço ou toque no mapa para marcar o ponto.'}
      </p>
    </div>
  );
}
