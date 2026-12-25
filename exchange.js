// Reference exchange rates, only to show approximate prices. Every charge stays in BRL.
const source = 'https://api.frankfurter.dev/v1/latest?base=BRL&symbols=USD,EUR';
const hour = 3600000;
const refreshEvery = 12 * hour;
const retryEvery = hour;
const maxAge = 7 * 24 * hour;
const valid = (n) => Number.isFinite(n) && n > 0.01 && n < 10;

export function installExchange(db, { fetcher = fetch, now = Date.now } = {}) {
  db.exec('CREATE TABLE IF NOT EXISTS exchange(id INTEGER PRIMARY KEY CHECK(id=1),day TEXT NOT NULL,usd REAL NOT NULL,eur REAL NOT NULL,fetched INTEGER NOT NULL)');
  const row = () => db.prepare('SELECT day,usd,eur,fetched FROM exchange WHERE id=1').get();
  let tried = 0;
  return {
    // Old rates are worse than none: visitors then see only the real price.
    current() {
      const r = row();
      return r && now() - Date.parse(r.day) < maxAge ? { date: r.day, USD: r.usd, EUR: r.eur } : null;
    },
    async refresh() {
      const last = row();
      if ((last && now() - last.fetched < refreshEvery) || now() - tried < retryEvery) return false;
      tried = now();
      const res = await fetcher(source, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error('exchange ' + res.status);
      const { base, date, rates } = await res.json();
      if (base !== 'BRL' || !/^\d{4}-\d\d-\d\d$/.test(date) || !valid(rates?.USD) || !valid(rates?.EUR))
        throw new Error('exchange data');
      db.prepare('INSERT INTO exchange(id,day,usd,eur,fetched) VALUES(1,?,?,?,?) ON CONFLICT(id) DO UPDATE SET day=excluded.day,usd=excluded.usd,eur=excluded.eur,fetched=excluded.fetched')
        .run(date, rates.USD, rates.EUR, now());
      return true;
    },
  };
}
