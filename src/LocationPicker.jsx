import React, { useEffect, useRef } from 'react';
import { MapPin } from 'lucide-react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export default function Location({ point, setPoint }) {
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
      else pin = L.circleMarker(coords, { color: '#c2502e', fillOpacity: 1 }).addTo(map);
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
