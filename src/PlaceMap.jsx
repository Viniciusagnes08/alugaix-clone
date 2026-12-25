import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// The exact address is never public, so the map draws an area and not a pin.
export default function PlaceMap({ lat, lng }) {
  const el = useRef();
  useEffect(() => {
    const map = L.map(el.current, { scrollWheelZoom: false, zoomControl: false }).setView([lat, lng], 14);
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenStreetMap' }).addTo(map);
    L.circle([lat, lng], { radius: 550, color: '#14264f', weight: 2, fillColor: '#2546b8', fillOpacity: 0.16, interactive: false }).addTo(map);
    return () => map.remove();
  }, [lat, lng]);
  return <div ref={el} className="place-map" role="region" aria-label="Mapa com a localização aproximada" />;
}
