import express from 'express';
import { resolve } from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { createApi } from './api.js';
const base = resolve(
  process.env.NOSTAY_DATA ||
    resolve(process.env.LOCALAPPDATA || resolve(homedir(), '.local/share'), 'NoStay'),
);
mkdirSync(base, { recursive: true, mode: 0o700 });
const app = express();
app.disable('x-powered-by');
// Behind a reverse proxy, trust only the configured hops so rate limits see the real client IP.
const trust = process.env.TRUST_PROXY || (process.env.NOSTAY_ONE_PROXY === '1' ? '1' : '');
if (trust) app.set('trust proxy', /^\d+$/.test(trust) ? Number(trust) : trust);
const dev = process.argv.includes('--dev');
const csp = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style",
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.googleusercontent.com",
  "font-src 'self'",
  "connect-src 'self' https://accounts.google.com/gsi/",
  'frame-src https://accounts.google.com/gsi/ https://accounts.google.com/',
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "manifest-src 'self'",
  "worker-src 'self'",
].join('; ');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (!dev) res.setHeader('Content-Security-Policy', csp);
  if (req.secure || process.env.SECURE_COOKIE === '1')
    res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
const { api, pages, report, run, payHosts, watchBank, watchCard, updateExchange } = createApi(resolve(base, 'stay.sqlite'));
app.use('/api', api);
const args = process.argv;
const param = (key, fallback) => (args.includes(key) ? args[args.indexOf(key) + 1] : fallback);
const port = Number(param('--port', process.env.PORT || 4173));
const host = param('--host', process.env.HOSTNAME_BIND || 'localhost');
if (dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({
    server: {
      middlewareMode: true,
      fs: { deny: ['**/.env*', '**/.git/**', '**/*.sqlite*', '**/*.{pem,crt}'] },
    },
  });
  app.use(vite.middlewares);
} else {
  const dist = resolve(import.meta.dirname, 'dist');
  app.use('/assets', express.static(resolve(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist, { index: false }));
  pages.install(app, { html: readFileSync(resolve(dist, 'index.html'), 'utf8') });
}
// One cycle at a time: a slow provider must not stack overlapping runs.
function every(task, label, key) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await task();
      if (key) report(key, true);
    } catch {
      console.error(label);
      if (key) report(key, false);
    } finally {
      running = false;
    }
  };
  tick();
  setInterval(tick, 60000).unref();
}
app.listen(port, host, () => {
  console.log('Vemora Host em http://' + host + ':' + port);
  every(updateExchange, 'Cotação de câmbio indisponível. Nova tentativa em uma hora.');
  every(watchBank, 'Falha na consulta ao PicPay. Nova tentativa em um minuto.', 'banco');
  every(watchCard, 'Falha na consulta à Stripe. Nova tentativa em um minuto.', 'cartao');
  every(payHosts, 'Falha no ciclo de repasses.', 'repasses');
  every(run, 'Falha no ciclo de automações. Confira o painel.', 'avisos');
});
