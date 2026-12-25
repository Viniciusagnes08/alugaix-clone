// Address search for the listing form, through OpenStreetMap's Nominatim.
// Its policy asks for one request per second at most, an identified client and cached answers.
const source = 'https://nominatim.openstreetmap.org/search';
const pause = 1100;
const pick = (a, keys) => keys.map((k) => a[k]).find((v) => typeof v === 'string' && v) || '';

export function geocoder({ fetcher = fetch, agent = 'VemoraHost/1.0', wait = pause } = {}) {
  const cache = new Map();
  let queue = Promise.resolve(),
    waiting = 0;
  async function ask(query, language) {
    const params = new URLSearchParams({ q: query, format: 'jsonv2', addressdetails: '1', limit: '5' });
    const res = await fetcher(source + '?' + params, {
      headers: { 'User-Agent': agent, 'Accept-Language': language },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error('geo ' + res.status);
    const rows = await res.json();
    if (!Array.isArray(rows)) throw new Error('geo data');
    return rows
      .map((r) => ({
        label: String(r.display_name || '').slice(0, 200),
        lat: +Number(r.lat).toFixed(3),
        lng: +Number(r.lon).toFixed(3),
        country: String(r.address?.country_code || '').toUpperCase().slice(0, 2),
        city: pick(r.address || {}, ['city', 'town', 'village', 'municipality', 'county']).slice(0, 100),
        area: pick(r.address || {}, ['suburb', 'neighbourhood', 'quarter', 'city_district', 'hamlet']).slice(0, 100),
      }))
      .filter((r) => r.label && Math.abs(r.lat) <= 85 && Math.abs(r.lng) <= 180);
  }
  return function search(query, language = 'pt') {
    const key = language + '|' + query.toLowerCase();
    if (cache.has(key)) return cache.get(key);
    if (waiting >= 5) return Promise.reject(new Error('geo busy'));
    waiting++;
    const answer = queue.then(() => ask(query, language));
    queue = answer.catch(() => {}).then(() => new Promise((ok) => setTimeout(ok, wait)));
    if (cache.size >= 500) cache.delete(cache.keys().next().value);
    cache.set(key, answer);
    answer.catch(() => cache.delete(key)).finally(() => waiting--);
    return answer;
  };
}
