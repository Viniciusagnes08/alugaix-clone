import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { world } from './world.js';

const html = '<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8" /><!--head--><title>Vemora Host</title><!--/head--></head><body><div id="root"></div></body></html>';
async function site(t, options = {}) {
  const w = await world(t, { extend: (app, store) => store.pages.install(app, { html }), ...options });
  const get = async (path, headers = {}) => {
    const r = await fetch(w.origin + path, { headers: { 'accept-language': '', ...headers }, redirect: 'manual' });
    return { status: r.status, type: r.headers.get('content-type'), headers: r.headers, body: await r.text() };
  };
  const photo = async (n) => {
    const content = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: { r: 20 * n, g: 80, b: 120 } } }).webp().toBuffer();
    w.db.prepare('INSERT OR REPLACE INTO photos VALUES(?,?)').run('foto-' + n, content);
    return '/api/photos/foto-' + n;
  };
  return { ...w, get, photo };
}
const meta = (body, name) => body.match(new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`))?.[1];
const ld = (body) => [...body.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));

test('a página do imóvel já chega com título, descrição e foto para links e buscas', async (t) => {
  const w = await site(t);
  const photos = [];
  for (let n = 1; n <= 8; n++) photos.push(await w.photo(n));
  w.change(1, { name: 'Casa "do" Lago </title><script>', city: 'Toledo', description: 'Casa clara perto do lago.', photos, image: photos[0], rooms: 2, beds: 3, guests: 5, lat: -24.71, lng: -53.74 });
  const { status, body } = await w.get('/imovel/1');
  assert.equal(status, 200);
  assert.ok(!body.includes('<script>'), 'nome do anúncio escapado');
  assert.match(body, /<title>Casa &quot;do&quot; Lago .*Toledo · Vemora Host<\/title>/);
  assert.match(meta(body, 'description'), /^Casa clara perto do lago\./);
  assert.match(meta(body, 'og:image'), /^https:\/\/vemora\.example\/api\/share\/1\.jpg\?v=/);
  assert.equal(meta(body, 'twitter:card'), 'summary_large_image');
  assert.match(body, /<link rel="canonical" href="https:\/\/vemora\.example\/imovel\/1"/);
  for (const lang of ['pt-BR', 'en', 'es', 'x-default']) assert.ok(body.includes(`hreflang="${lang}"`), lang);
  assert.equal(meta(body, 'robots'), undefined);
  const rental = ld(body).find((x) => x['@type'] === 'VacationRental');
  assert.equal(rental.containsPlace.occupancy.value, 5);
  assert.deepEqual([rental.image.length, rental.identifier, rental.latitude, rental.address.addressCountry], [8, '1', -24.71, 'BR']);
  assert.equal(rental.aggregateRating, undefined);
});

test('idioma vem do endereço ou do leitor, com português na falta dos dois', async (t) => {
  const w = await site(t);
  const title = (r) => r.body.match(/<title>(.*?)<\/title>/)[1];
  const [plain, en, es] = [await w.get('/buscar'), await w.get('/buscar?lang=en'), await w.get('/buscar', { 'accept-language': 'es-AR,es;q=0.9' })];
  assert.match(title(plain), /Buscar estadias/);
  assert.match(title(en), /Find stays/);
  assert.match(title(es), /Buscar estadías/);
  assert.match(en.body, /<html lang="en"/);
  assert.match(en.body, /rel="canonical" href="https:\/\/vemora\.example\/buscar\?lang=en"/);
  assert.match(plain.headers.get('vary'), /Accept-Language/i);
  assert.match((await w.get('/buscar?cidade=Toledo&pais=BR&quartos=2')).body, /canonical" href="https:\/\/vemora\.example\/buscar\?cidade=Toledo&amp;pais=BR"/);
});

test('exemplos, páginas privadas e anúncios em análise ficam fora das buscas', async (t) => {
  const w = await site(t);
  assert.match(meta((await w.get('/imovel/2')).body, 'robots'), /noindex/);
  for (const path of ['/admin', '/entrar', '/anfitriao', '/viajante', '/pagar/abc', '/recibo/abc', '/favoritos', '/anunciar/novo']) {
    const r = await w.get(path);
    assert.equal(r.status, 200, path);
    assert.match(meta(r.body, 'robots') || '', /noindex/, path);
  }
  w.change(1, { review: true, name: 'Segredo' });
  const hidden = await w.get('/imovel/1');
  assert.equal(hidden.status, 404);
  assert.ok(!hidden.body.includes('Segredo'));
  assert.equal((await w.get('/imovel/999')).status, 404);
  assert.equal((await w.get('/nao-existe')).status, 404);
  assert.equal((await w.get('/termos')).status, 200);
});

test('sitemap traz só o que é público, e robots aponta para ele', async (t) => {
  const w = await site(t);
  const map = await w.get('/sitemap.xml');
  assert.match(map.type, /xml/);
  assert.match(map.body, /<loc>https:\/\/vemora\.example\/imovel\/1<\/loc>/);
  assert.match(map.body, /hreflang="en" href="https:\/\/vemora\.example\/imovel\/1\?lang=en"/);
  assert.ok(!map.body.includes('/imovel/2<'));
  assert.match(map.body, /\/buscar\?cidade=[^<]+&amp;pais=BR<\/loc>/);
  w.db.prepare('UPDATE listings SET paused=1 WHERE id=1').run();
  assert.ok(!(await w.get('/sitemap.xml')).body.includes('/imovel/1<'));
  const robots = await w.get('/robots.txt');
  assert.match(robots.body, /Sitemap: https:\/\/vemora\.example\/sitemap\.xml/);
  assert.match(robots.body, /Disallow: \/admin/);
  // The pages need the API to be drawn, so it stays open to robots, without entering the results.
  assert.ok(!/Disallow: \/api\/?$/m.test(robots.body));
  assert.match((await w.get('/api/state')).headers.get('x-robots-tag'), /noindex/);
});

test('a foto do link tem 1200 por 630 e só existe para anúncio público', async (t) => {
  const w = await site(t);
  const first = await w.photo(1);
  w.change(1, { photos: [first], image: first });
  const r = await fetch(w.origin + '/api/share/1.jpg');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /public/);
  const picture = await sharp(Buffer.from(await r.arrayBuffer())).metadata();
  assert.deepEqual([picture.format, picture.width, picture.height], ['jpeg', 1200, 630]);
  w.change(1, { review: true });
  assert.equal((await fetch(w.origin + '/api/share/1.jpg')).status, 404);
  assert.equal((await fetch(w.origin + '/api/share/..%2f..%2fapi.js')).status, 404);
});

test('notas e textos reais entram nos dados para buscas', async (t) => {
  const w = await site(t);
  const photos = [];
  for (let n = 1; n <= 8; n++) photos.push(await w.photo(n));
  w.change(1, { photos, image: photos[0] });
  const id = w.book({ start: -6, ago: 20 });
  w.db.prepare('UPDATE bookings SET departure=? WHERE id=?').run(new Date().toISOString(), id);
  await w.guest('guest-center', { action: 'rate', booking: id, score: 4, comment: 'interno', review: 'Muito boa.' });
  const { body } = await w.get('/imovel/1');
  const rental = ld(body).find((x) => x['@type'] === 'VacationRental');
  assert.deepEqual([rental.aggregateRating.ratingValue, rental.aggregateRating.reviewCount, rental.review[0].author.name, rental.review[0].reviewBody], [4, 1, 'Bruno', 'Muito boa.']);
  assert.ok(!body.includes('interno'));
});

test('o manifesto do app segue o idioma e aponta para ícones que existem', async (t) => {
  const { existsSync } = await import('node:fs');
  const w = await site(t);
  const r = await w.get('/manifest.webmanifest', { 'accept-language': 'en-US,en' });
  assert.match(r.type, /application\/manifest\+json/);
  const m = JSON.parse(r.body);
  assert.deepEqual([m.display, m.lang, m.shortcuts[0].name], ['standalone', 'en', 'Find stays']);
  for (const i of m.icons) assert.ok(existsSync(new URL('../public' + i.src, import.meta.url)), i.src);
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
});
