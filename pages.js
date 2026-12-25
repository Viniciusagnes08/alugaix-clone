// What search engines and link previews read before the site runs: title, description, photo and structured data.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { countryName, countryOf, placeName } from './src/places.js';
import { houseOf } from './src/policies.js';

const languages = ['pt', 'en', 'es'],
  tags = { pt: 'pt-BR', en: 'en', es: 'es' },
  ogLocales = { pt: 'pt_BR', en: 'en_US', es: 'es_ES' };
const words = {
  pt: {
    '/': ['Estadias para se sentir em casa', 'Encontre ou anuncie casas e apartamentos para alugar por temporada, em qualquer lugar do mundo.'],
    '/buscar': ['Buscar estadias', 'Compare casas e apartamentos por temporada, com o valor total da estadia e a regra de cancelamento em cada anúncio.'],
    '/proprietarios': ['Para anfitriões', 'Anuncie seu imóvel por temporada: preços por período, calendário sincronizado, mensagens e repasses em um só painel.'],
    '/assinatura': ['Aluguel de curta temporada', 'Escolha um imóvel, informe as datas e confira o valor total da estadia antes de confirmar.'],
    '/contato': ['Fale com a equipe', 'Dúvidas sobre hospedagem, reservas, anúncios ou seus dados: escreva para a equipe do Vemora Host.'],
    '/privacidade': ['Privacidade', 'Quais dados o Vemora Host usa, para quê, por quanto tempo e como pedir uma cópia ou a exclusão.'],
    '/termos': ['Termos de uso', 'As regras de uso do Vemora Host para viajantes e anfitriões, com pagamentos, cancelamento e devolução.'],
    '/sobre': ['Sobre', 'O Vemora Host conecta viajantes e anfitriões para aluguéis de curta temporada.'],
    '/aplicativo': ['Aplicativo', 'Instale o Vemora Host no celular direto do navegador e receba avisos de reservas, mensagens e pagamentos.'],
    shortcuts: ['Buscar estadias', 'Minhas viagens', 'Painel do anfitrião'],
    in: 'Estadias em {0}', stays: 'Casas e apartamentos por temporada em {0}, com o valor total antes de reservar.', guests: 'Até {0} hóspedes, {1} quartos.', home: 'Início', missing: 'Página não encontrada',
  },
  en: {
    '/': ['Stays that feel like home', 'Find or list houses and apartments for short stays, anywhere in the world.'],
    '/buscar': ['Find stays', 'Compare houses and apartments for short stays, with the total price and the cancellation rule on every listing.'],
    '/proprietarios': ['For hosts', 'List your place for short stays: prices by period, synced calendar, messages and payouts in one dashboard.'],
    '/assinatura': ['Short-term rentals', 'Choose a place, enter your dates and check the total price of the stay before you confirm.'],
    '/contato': ['Contact our team', 'Questions about stays, bookings, listings or your data: write to the Vemora Host team.'],
    '/privacidade': ['Privacy', 'Which data Vemora Host uses, what for, for how long, and how to ask for a copy or deletion.'],
    '/termos': ['Terms of use', 'The rules of Vemora Host for travelers and hosts, including payments, cancellation and refunds.'],
    '/sobre': ['About', 'Vemora Host connects travelers and hosts for short-term rentals.'],
    '/aplicativo': ['App', 'Install Vemora Host on your phone straight from the browser and get updates about bookings, messages and payments.'],
    shortcuts: ['Find stays', 'My trips', 'Host dashboard'],
    in: 'Stays in {0}', stays: 'Houses and apartments for short stays in {0}, with the total price before you book.', guests: 'Up to {0} guests, {1} bedrooms.', home: 'Home', missing: 'Page not found',
  },
  es: {
    '/': ['Estadías para sentirte en casa', 'Encuentra o anuncia casas y apartamentos por temporada, en cualquier lugar del mundo.'],
    '/buscar': ['Buscar estadías', 'Compara casas y apartamentos por temporada, con el valor total de la estadía y la regla de cancelación en cada anuncio.'],
    '/proprietarios': ['Para anfitriones', 'Anuncia tu alojamiento por temporada: precios por período, calendario sincronizado, mensajes y pagos en un solo panel.'],
    '/assinatura': ['Alquiler de corta temporada', 'Elige un alojamiento, indica las fechas y revisa el valor total de la estadía antes de confirmar.'],
    '/contato': ['Habla con el equipo', 'Dudas sobre estadías, reservas, anuncios o tus datos: escribe al equipo de Vemora Host.'],
    '/privacidade': ['Privacidad', 'Qué datos usa Vemora Host, para qué, por cuánto tiempo y cómo pedir una copia o la eliminación.'],
    '/termos': ['Términos de uso', 'Las reglas de Vemora Host para viajeros y anfitriones, con pagos, cancelación y devolución.'],
    '/sobre': ['Acerca de', 'Vemora Host conecta a viajeros y anfitriones para alquileres de corta temporada.'],
    '/aplicativo': ['Aplicación', 'Instala Vemora Host en el celular directo desde el navegador y recibe avisos de reservas, mensajes y pagos.'],
    shortcuts: ['Buscar estadías', 'Mis viajes', 'Panel del anfitrión'],
    in: 'Estadías en {0}', stays: 'Casas y apartamentos por temporada en {0}, con el valor total antes de reservar.', guests: 'Hasta {0} huéspedes, {1} habitaciones.', home: 'Inicio', missing: 'Página no encontrada',
  },
};
const isPrivate = /^\/(admin|entrar|viajante|anfitriao|anunciar|anunciar\/novo|anunciar\/editar\/\d+|viagens|estadia|favoritos|pagar\/[\w-]+|recibo\/[\w-]+)$/;
const open = Object.keys(words.pt).filter((k) => k.startsWith('/'));
const put = (text, ...values) => text.replace(/\{(\d)\}/g, (_, i) => values[i]);
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const data = (value) => `<script type="application/ld+json">${JSON.stringify(value).replace(/</g, '\\u003c')}</script>`;
const short = (text, max) => {
  const line = String(text).replace(/\s+/g, ' ').trim();
  return line.length <= max ? line : line.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
};
// Amenity names that search engines understand.
const features = { 'Ar-condicionado': 'ac', Piscina: 'pool', 'Cozinha equipada': 'kitchen', 'Aceita pets': 'petsAllowed', 'Wi-Fi': 'wifi', TV: 'tv' };

export function sitePages({ db, base, fail, stays, reviews }) {
  // Only what anyone may open: neither under review nor, for searches, a sample.
  const find = (id) => stays().find((s) => s.id === id);
  const shareImage = (stay) => `${base}/api/share/${stay.id}.jpg?v=${createHash('sha256').update(stay.photos[0]).digest('hex').slice(0, 10)}`;
  const address = (path, lang) => base + path + (lang ? (path.includes('?') ? '&' : '?') + 'lang=' + lang : '');

  function readLanguage(query, header) {
    if (languages.includes(query.get('lang'))) return query.get('lang');
    const asked = String(header || '').slice(0, 2).toLowerCase();
    return languages.includes(asked) ? asked : 'pt';
  }
  function rental(stay, lang, url) {
    // Google asks for at least eight photos in this kind of record.
    if (stay.photos.length < 8) return [];
    const house = houseOf(stay.house),
      notes = reviews.page(stay.id, undefined, 5);
    return [
      {
        '@context': 'https://schema.org',
        '@type': 'VacationRental',
        identifier: String(stay.id),
        name: stay.name,
        description: short(stay.description, 900),
        url,
        image: stay.photos.map((p) => base + p),
        latitude: stay.lat,
        longitude: stay.lng,
        checkinTime: house.checkin,
        checkoutTime: house.checkout,
        address: { '@type': 'PostalAddress', addressLocality: stay.city, addressCountry: countryOf(stay) },
        containsPlace: {
          '@type': 'Accommodation',
          additionalType: 'EntirePlace',
          occupancy: { '@type': 'QuantitativeValue', value: stay.guests },
          numberOfBedrooms: stay.rooms,
          numberOfBathroomsTotal: stay.baths,
          bed: [{ '@type': 'BedDetails', numberOfBeds: stay.beds }],
          amenityFeature: stay.features.filter((f) => features[f]).map((f) => ({ '@type': 'LocationFeatureSpecification', name: features[f], value: true })),
        },
        ...(notes.total && {
          aggregateRating: { '@type': 'AggregateRating', ratingValue: notes.average, reviewCount: notes.total, bestRating: 5 },
          review: notes.list.map((r) => ({
            '@type': 'Review',
            author: { '@type': 'Person', name: r.name },
            datePublished: r.day,
            reviewBody: r.text,
            reviewRating: { '@type': 'Rating', ratingValue: r.score, bestRating: 5 },
          })),
        }),
      },
    ];
  }
  function describe(path, query, lang) {
    const w = words[lang];
    const id = path.match(/^\/imovel\/(\d+)$/)?.[1];
    if (id) {
      const stay = find(Number(id));
      if (!stay) return { status: 404, title: w.missing, hidden: true };
      const place = placeName(stay, tags[lang]);
      return {
        title: `${stay.name}, ${stay.city}`,
        text: short(`${short(stay.description, 110)} ${put(w.guests, stay.guests, stay.rooms)} ${place}.`, 200),
        image: base && shareImage(stay),
        alt: stay.name,
        path,
        hidden: stay.demo,
        records: (url) =>
          stay.demo
            ? []
            : [
                ...rental(stay, lang, url),
                {
                  '@context': 'https://schema.org',
                  '@type': 'BreadcrumbList',
                  itemListElement: [
                    [w.home, '/'],
                    [put(w.in, stay.city), '/buscar?' + new URLSearchParams({ cidade: stay.city, pais: countryOf(stay) })],
                    [stay.name, path],
                  ].map(([name, to], i) => ({ '@type': 'ListItem', position: i + 1, name, item: base + to })),
                },
              ],
      };
    }
    if (open.includes(path)) {
      const city = path === '/buscar' && query.get('cidade')?.slice(0, 80),
        country = query.get('pais');
      const known = city && stays().find((s) => s.city === city && (!country || countryOf(s) === country));
      if (known) {
        const place = `${city}, ${countryName(countryOf(known), tags[lang])}`;
        return { title: put(w.in, place), text: put(w.stays, place), path: '/buscar?' + new URLSearchParams({ cidade: city, pais: countryOf(known) }), records: () => [] };
      }
      return {
        title: w[path][0],
        text: w[path][1],
        path,
        records: () =>
          path === '/'
            ? [
                { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Vemora Host', url: base + '/' },
                { '@context': 'https://schema.org', '@type': 'Organization', name: 'Vemora Host', url: base + '/', logo: base + '/icons/icon-512.png' },
              ]
            : [],
      };
    }
    if (isPrivate.test(path)) return { title: 'Vemora Host', bare: true, hidden: true };
    return { status: 404, title: w.missing, hidden: true };
  }
  function head(page, lang, query) {
    const title = page.bare ? page.title : `${page.title} · Vemora Host`,
      out = [`<title>${escape(title)}</title>`];
    const add = (kind, name, content) => content && out.push(`<meta ${kind}="${name}" content="${escape(content)}" />`);
    if (page.hidden) add('name', 'robots', 'noindex');
    if (!page.text) return out.join('\n    ');
    add('name', 'description', page.text);
    const url = base && address(page.path, languages.includes(query.get('lang')) && query.get('lang'));
    if (base) {
      out.push(`<link rel="canonical" href="${escape(url)}" />`);
      for (const l of languages) out.push(`<link rel="alternate" hreflang="${tags[l]}" href="${escape(address(page.path, l))}" />`);
      out.push(`<link rel="alternate" hreflang="x-default" href="${escape(address(page.path))}" />`);
    }
    add('property', 'og:site_name', 'Vemora Host');
    add('property', 'og:type', 'website');
    add('property', 'og:locale', ogLocales[lang]);
    add('property', 'og:title', page.title);
    add('property', 'og:description', page.text);
    add('property', 'og:url', url);
    if (base) {
      add('property', 'og:image', page.image || base + '/images/share.jpg');
      add('property', 'og:image:width', '1200');
      add('property', 'og:image:height', '630');
      add('property', 'og:image:alt', page.alt || 'Vemora Host');
      add('name', 'twitter:card', 'summary_large_image');
      for (const record of page.records?.(url) || []) out.push(data(record));
    }
    return out.join('\n    ');
  }
  function sitemap() {
    const listed = stays().filter((s) => !s.demo && !s.paused);
    const cities = [...new Set(listed.map((s) => '/buscar?' + new URLSearchParams({ cidade: s.city, pais: countryOf(s) })))];
    const row = (path) =>
      `<url><loc>${escape(address(path))}</loc>${languages.map((l) => `<xhtml:link rel="alternate" hreflang="${tags[l]}" href="${escape(address(path, l))}"/>`).join('')}<xhtml:link rel="alternate" hreflang="x-default" href="${escape(address(path))}"/></url>`;
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${[...open, ...cities, ...listed.map((s) => '/imovel/' + s.id)].map(row).join('\n')}\n</urlset>\n`;
  }
  // The photo of the listing in the size that messages and social networks show.
  const ready = new Map();
  async function picture(stay) {
    const [first] = stay.photos;
    if (ready.has(first)) return ready.get(first);
    const source = first.startsWith('/api/photos/')
      ? db.prepare('SELECT content FROM photos WHERE id=?').get(first.slice(12))?.content
      : readFileSync(new URL('./public' + first, import.meta.url));
    if (!source) return null;
    const file = await sharp(Buffer.from(source)).resize(1200, 630, { fit: 'cover', position: 'attention' }).flatten({ background: 'white' }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
    if (ready.size >= 80) ready.delete(ready.keys().next().value);
    ready.set(first, file);
    return file;
  }
  return {
    open(api) {
      api.get('/share/:file', async (req, res) => {
        const id = req.params.file.match(/^(\d+)\.jpg$/)?.[1],
          stay = id && find(Number(id)),
          file = stay && (await picture(stay));
        if (!file) fail('Foto não encontrada.', 404);
        res.removeHeader('X-Robots-Tag');
        res.type('jpeg').set('Cache-Control', 'public, max-age=86400').send(file);
      });
    },
    install(app, { html }) {
      const template = html.replace(/<!--head-->[\s\S]*<!--\/head-->/, '<!--head-->');
      app.get('/robots.txt', (req, res) => {
        res.type('text/plain').send(['User-agent: *', 'Disallow: /admin', 'Disallow: /pagar/', 'Disallow: /recibo/', 'Disallow: /api/avisos/', ...(base ? ['', `Sitemap: ${base}/sitemap.xml`] : []), ''].join('\n'));
      });
      app.get('/sitemap.xml', (req, res) => (base ? res.type('application/xml').send(sitemap()) : res.status(404).end()));
      app.get('/manifest.webmanifest', (req, res) => {
        const lang = readLanguage(new URLSearchParams(), req.get('accept-language')),
          w = words[lang];
        const icon = (src, sizes, purpose = 'any') => ({ src: '/icons/' + src + '.png', sizes, type: 'image/png', purpose });
        res.type('application/manifest+json').set({ 'Cache-Control': 'no-cache', Vary: 'Accept-Language' }).send(
          JSON.stringify({
            id: '/',
            name: 'Vemora Host',
            short_name: 'Vemora Host',
            description: w['/'][1],
            lang: tags[lang],
            start_url: '/',
            scope: '/',
            display: 'standalone',
            background_color: '#ffffff',
            theme_color: '#ffffff',
            categories: ['travel'],
            icons: [icon('icon-192', '192x192'), icon('icon-512', '512x512'), icon('maskable-512', '512x512', 'maskable')],
            shortcuts: ['/buscar', '/viagens', '/anfitriao'].map((url, i) => ({ name: w.shortcuts[i], url })),
          }),
        );
      });
      app.get('/{*path}', (req, res) => {
        const query = new URLSearchParams(req.originalUrl.split('?')[1]),
          path = req.path.length > 1 ? req.path.replace(/\/+$/, '') || '/' : '/';
        const lang = readLanguage(query, req.get('accept-language')),
          page = describe(path, query, lang);
        res
          .status(page.status || 200)
          .type('html')
          .set({ 'Cache-Control': 'no-cache', Vary: 'Accept-Language' })
          .send(template.replace('lang="pt-BR"', () => `lang="${tags[lang]}"`).replace('<!--head-->', () => head(page, lang, query)));
      });
    },
  };
}
