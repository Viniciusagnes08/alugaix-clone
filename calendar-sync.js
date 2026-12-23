import ICAL from 'ical.js';
import { lookup } from 'node:dns/promises';
import https from 'node:https';
import ipaddr from 'ipaddr.js';
import { randomBytes, randomUUID } from 'node:crypto';
import { record, tokenHash } from './admin.js';
import { todayISO, validDate, addDays } from './src/rules.js';

export function migrateCalendar(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS calendar_sources(
 id TEXT PRIMARY KEY,stay INTEGER NOT NULL REFERENCES listings,name TEXT NOT NULL,url TEXT,checked INTEGER,lastOk INTEGER,error TEXT,UNIQUE(stay,name));
 CREATE TABLE IF NOT EXISTS external_nights(source TEXT REFERENCES calendar_sources ON DELETE CASCADE,start TEXT,end TEXT,PRIMARY KEY(source,start,end));
 CREATE TABLE IF NOT EXISTS calendar_shares(stay INTEGER PRIMARY KEY REFERENCES listings,digest TEXT UNIQUE NOT NULL);
 CREATE INDEX IF NOT EXISTS external_dates ON external_nights(end);`);
}
function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { status: 400 });
}
const limit = 1024 * 1024;
export function parseCalendar(text, today = todayISO()) {
  check(
    typeof text === 'string' && Buffer.byteLength(text) <= limit,
    'Use um arquivo .ics de até 1 MB.',
  );
  const content = text.trim();
  check(
    /^BEGIN:VCALENDAR[\r\n]/i.test(content) && /END:VCALENDAR$/i.test(content),
    'Arquivo iCal inválido.',
  );
  const ranges = new Map();
  try {
    const root = new ICAL.Component(ICAL.parse(content));
    check(
      root.name === 'vcalendar' && root.getFirstPropertyValue('version') === '2.0',
      'Use um calendário iCal 2.0 válido.',
    );
    const events = root.getAllSubcomponents('vevent');
    check(events.length <= 2500, 'Máximo de 2.500 eventos por fonte.');
    const horizon = addDays(today, 730);
    for (const component of events) {
      if (
        component.getFirstPropertyValue('status') === 'CANCELLED' ||
        component.getFirstPropertyValue('transp') === 'TRANSPARENT'
      )
        continue;
      check(
        !['rrule', 'rdate', 'recurrence-id', 'exdate'].some((name) => component.hasProperty(name)),
        'Exporte as ocorrências recorrentes como eventos separados.',
      );
      // Validate the original dates before ICAL.Time can normalize an impossible day into another month.
      for (const prop of ['dtstart', 'dtend']) {
        const dates = component.getAllProperties(prop);
        if (!dates.length && prop === 'dtend') continue;
        check(
          dates.length === 1 && validDate(dates[0].toJSON()[3]?.slice(0, 10)),
          'Confira as datas do arquivo.',
        );
      }
      const ev = new ICAL.Event(component);
      const day = (t) => t.toString().slice(0, 10);
      let start = day(ev.startDate),
        end = day(ev.endDate);
      check(validDate(start) && validDate(end) && end >= start, 'Confira as datas do arquivo.');
      if (start === end) end = addDays(start, 1);
      if (end > today && start < horizon) ranges.set(start + end, { start, end });
    }
  } catch (e) {
    if (e.status === 400) throw e;
    check(false, 'Não foi possível interpretar o calendário. A importação anterior foi mantida.');
  }
  return [...ranges.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export function calendarUrl(raw, env = process.env) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    check(false, 'Confira o link iCal.');
  }
  const allowed = (
    env.NOSTAY_ICAL_HOSTS || 'www.airbnb.com,www.airbnb.com.br,ical.booking.com,admin.booking.com'
  )
    .toLowerCase()
    .split(',')
    .map((s) => s.trim());
  check(
    url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      !url.password &&
      allowed.includes(url.hostname) &&
      !ipaddr.isValid(url.hostname) &&
      url.href.length <= 3000,
    'Use um endereço HTTPS de um domínio autorizado em NOSTAY_ICAL_HOSTS.',
  );
  return url;
}
async function download(url) {
  const ips = await lookup(url.hostname, { all: true, verbatim: false });
  check(
    ips.length > 0 && ips.every((x) => ipaddr.process(x.address).range() === 'unicast'),
    'Endereço de calendário não permitido.',
  );
  const { address, family } = ips[0];
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        agent: false,
        family,
        lookup: (_name, opts, cb) =>
          opts.all ? cb(null, [{ address, family }]) : cb(null, address, family),
        signal: AbortSignal.timeout(15000),
        headers: { Accept: 'text/calendar', 'User-Agent': 'NoStay/1.0' },
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.destroy();
          reject(new Error());
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('error', reject);
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > limit) res.destroy(new Error());
          else chunks.push(chunk);
        });
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      },
    );
    req.on('error', reject);
  });
}
export function exportCalendar(db, stay) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '') + 'Z';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NoStay//Availability//PT',
    'CALSCALE:GREGORIAN',
  ];
  for (const r of db
    .prepare('SELECT id,start,end FROM bookings WHERE stayId=? AND cancelled=0 AND end>? ORDER BY start')
    .all(stay, todayISO())) {
    lines.push(
      'BEGIN:VEVENT',
      'UID:' + tokenHash(r.id).slice(0, 32) + '@nostay',
      'DTSTAMP:' + stamp,
      'DTSTART;VALUE=DATE:' + r.start.replaceAll('-', ''),
      'DTEND;VALUE=DATE:' + r.end.replaceAll('-', ''),
      'SUMMARY:Indisponível',
      'END:VEVENT',
    );
  }
  return [...lines, 'END:VCALENDAR', ''].join('\r\n');
}
export function calendars({
  db,
  transaction,
  env = process.env,
  fetchCalendar = download,
  clock = Date.now,
}) {
  const busy = new Set();
  const get = (id) =>
    typeof id === 'string' && db.prepare('SELECT * FROM calendar_sources WHERE id=?').get(id);
  const read = () => ({
    sources: db
      .prepare(
        'SELECT id,stay,name,url IS NOT NULL AS remote,checked,lastOk,error,(SELECT count(*) FROM external_nights WHERE source=s.id) AS events FROM calendar_sources s ORDER BY name',
      )
      .all(),
    shares: db
      .prepare('SELECT stay FROM calendar_shares')
      .all()
      .map((s) => s.stay),
    conflicts: db
      .prepare(
        `SELECT DISTINCT s.id AS source,b.id AS booking,b.start,b.end FROM external_nights e JOIN calendar_sources s ON s.id=e.source JOIN bookings b ON b.stayId=s.stay AND b.user IS NOT NULL AND b.cancelled=0 AND b.start<e.end AND b.end>e.start WHERE b.end>?`,
      )
      .all(todayISO()),
  });
  async function update(source, content, actor, create = false) {
    check(!busy.has(source.id), 'Sincronização em andamento.');
    busy.add(source.id);
    try {
      let text = content;
      if (source.url) text = await fetchCalendar(calendarUrl(source.url, env));
      const ranges = parseCalendar(text);
      transaction(() => {
        if (create)
          db.prepare('INSERT INTO calendar_sources(id,stay,name,url) VALUES(?,?,?,?)').run(
            source.id,
            source.stay,
            source.name,
            source.url,
          );
        else check(get(source.id), 'Fonte removida.');
        db.prepare('DELETE FROM external_nights WHERE source=?').run(source.id);
        const add = db.prepare('INSERT INTO external_nights VALUES(?,?,?)');
        for (const r of ranges) add.run(source.id, r.start, r.end);
        db.prepare('UPDATE calendar_sources SET checked=?,lastOk=?,error=NULL WHERE id=?').run(
          clock(),
          clock(),
          source.id,
        );
        if (actor)
          record(
            db,
            actor,
            'Calendário importado',
            source.name + ' · #' + source.stay,
            ranges.length + ' eventos',
          );
      });
    } catch (e) {
      const error =
        e.status === 400
          ? e.message
          : 'Falha ao importar. Confira o link ou arquivo. Os bloqueios anteriores foram preservados.';
      if (!create)
        db.prepare('UPDATE calendar_sources SET checked=?,error=? WHERE id=?').run(
          clock(),
          error,
          source.id,
        );
      check(false, error);
    } finally {
      busy.delete(source.id);
    }
  }
  async function action(b, actor) {
    const stay = b.stay;
    check(
      Number.isSafeInteger(stay) && db.prepare('SELECT id FROM listings WHERE id=?').get(stay),
      'Imóvel inválido.',
    );
    if (b.action === 'rotate' || b.action === 'revoke') {
      const token = randomBytes(32).toString('hex');
      transaction(() => {
        db.prepare('DELETE FROM calendar_shares WHERE stay=?').run(stay);
        if (b.action === 'rotate')
          db.prepare('INSERT INTO calendar_shares VALUES(?,?)').run(stay, tokenHash(token));
        record(
          db,
          actor,
          b.action === 'rotate' ? 'Link iCal criado' : 'Link iCal revogado',
          'Imóvel #' + stay,
        );
      });
      return b.action === 'rotate' ? { path: '/api/calendar/' + token + '.ics' } : {};
    }
    if (b.action === 'source') {
      const name = typeof b.name === 'string' ? b.name.trim().slice(0, 65) : '';
      check(
        name && !db.prepare('SELECT id FROM calendar_sources WHERE stay=? AND name=?').get(stay, name),
        'Use um nome diferente para cada fonte deste imóvel.',
      );
      const url = b.url ? calendarUrl(b.url, env).href : null;
      await update({ id: randomUUID(), stay, name, url }, b.content, actor, true);
    } else {
      const source = get(b.id);
      check(source && source.stay === stay, 'Fonte não encontrada.');
      if (b.action === 'disconnect') {
        transaction(() => {
          db.prepare('DELETE FROM calendar_sources WHERE id=?').run(source.id);
          record(db, actor, 'Calendário desconectado', source.name + ' · #' + stay);
        });
      } else {
        check(b.action === 'sync', 'Ação inválida.');
        await update(source, b.content, actor);
      }
    }
    return {};
  }
  return {
    read,
    action,
    async poll() {
      for (const s of db
        .prepare(
          'SELECT * FROM calendar_sources WHERE url IS NOT NULL AND checked<=? ORDER BY checked LIMIT 10',
        )
        .all(clock() - 900000)) {
        if (!busy.has(s.id)) await update(s, null, null).catch(() => {});
      }
    },
    serve(req, res) {
      const row = db
        .prepare('SELECT stay FROM calendar_shares WHERE digest=?')
        .get(tokenHash(req.params.token));
      if (!row) return res.sendStatus(404);
      res
        .type('text/calendar')
        .set('Cache-Control', 'private, no-store')
        .set('Referrer-Policy', 'no-referrer')
        .send(exportCalendar(db, row.stay));
    },
  };
}
