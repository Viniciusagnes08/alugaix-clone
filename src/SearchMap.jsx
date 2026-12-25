import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import { readFilters } from './booking';
import { quote } from './rules';

export default function MapPanel({ items, active, setActive, navigate, query, visible }) {
  const f = readFilters(query);
  const el = useRef(),
    map = useRef(),
    group = useRef(),
    pins = useRef({});
  useEffect(() => {
    const m = L.map(el.current, { scrollWheelZoom: false, zoomControl: false }).setView(
      [15, -20],
      2,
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
          html: 'R$ ' + (quote(s, f.start, f.end, { guests: f.guests || 1 })?.total ?? s.price).toLocaleString('pt-BR'),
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
