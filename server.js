import express from 'express';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { createApi } from './api.js';
const base = resolve(
  process.env.NOSTAY_DATA ||
    resolve(process.env.LOCALAPPDATA || resolve(homedir(), '.local/share'), 'NoStay'),
);
mkdirSync(base, { recursive: true, mode: 0o700 });
const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});
const { api, run } = createApi(resolve(base, 'stay.sqlite'));
app.use('/api', api);
const dev = process.argv.includes('--dev');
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
  app.use(express.static(dist));
  app.get('/{*path}', (req, res) => res.sendFile(resolve(dist, 'index.html')));
}
app.listen(port, host, () => {
  console.log('Nó Stay em http://' + host + ':' + port);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await run();
    } catch {
      console.error('Falha no ciclo de automações. Confira o painel.');
    } finally {
      running = false;
    }
  };
  tick();
  setInterval(tick, 60000).unref();
});
