// Reads a bank statement (OFX or CSV) in the browser and finds which charges it pays.
// Only the matched lines are sent to the server; the rest of the statement never leaves the computer.
import { validDate, todayISO } from './rules.js';

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tight = (s) => plain(s).replace(/[^a-z0-9]/g, '');
// Central Bank format: E + bank (8) + date and time (12) + 11 characters.
export const endToEnd = (s) => String(s || '').match(/\bE\d{20}[A-Za-z0-9]{11}\b/i)?.[0].toUpperCase() || '';

export function amountToCents(text) {
  const raw = String(text ?? '').replace(/[R$\s]/gi, '');
  const m = raw.match(/^([+-]?)\(?(\d[\d.,]*?)(?:[.,](\d{1,2}))?\)?([-CD]?)$/i);
  if (!m) return NaN;
  const whole = m[2].replace(/[.,]/g, '');
  const cents = Number(whole) * 100 + Number((m[3] || '0').padEnd(2, '0'));
  return m[1] === '-' || /^\(/.test(raw) || /[-D]/i.test(m[4]) ? -cents : cents;
}
export function dateToISO(text) {
  const s = String(text || '').trim();
  let m = s.match(/^(\d{4})-?(\d\d)-?(\d\d)/);
  if (!m) {
    const br = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d\d)\b/);
    if (br) m = [0, br[3].length === 2 ? '20' + br[3] : br[3], br[2].padStart(2, '0'), br[1].padStart(2, '0')];
  }
  const day = m ? `${m[1]}-${m[2]}-${m[3]}` : '';
  return validDate(day) ? day : '';
}
function readOFX(text) {
  const decode = (s) =>
    s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  return text
    .split(/<STMTTRN>/i)
    .slice(1)
    .map((block) => {
      const part = block.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
      const get = (tag) => decode(part.match(new RegExp('<' + tag + '>([^<\\r\\n]*)', 'i'))?.[1] || '').trim();
      return {
        date: dateToISO(get('DTPOSTED')),
        cents: amountToCents(get('TRNAMT')),
        memo: [get('NAME'), get('MEMO')].filter(Boolean).join(' · '),
        code: get('FITID'),
        extra: [get('CHECKNUM'), get('REFNUM')].join(' '),
      };
    });
}
function splitRow(row, mark) {
  const cells = [''];
  let quoted = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === '"') {
      if (quoted && row[i + 1] === '"') cells[cells.length - 1] += row[++i];
      else quoted = !quoted;
    } else if (c === mark && !quoted) cells.push('');
    else cells[cells.length - 1] += c;
  }
  return cells.map((s) => s.trim());
}
function readCSV(text) {
  const rows = text.split(/\r?\n/).filter((r) => r.trim());
  // Banks often print the account data before the column names.
  for (let at = 0; at < Math.min(rows.length, 25); at++)
    for (const mark of [';', ',', '\t']) {
      const head = splitRow(rows[at], mark).map(plain);
      const find = (test) => head.findIndex((h) => test.test(h));
      const date = find(/^(data|date|dt)\b/),
        amount = find(/^(valor|amount|quantia)/),
        credit = find(/^(credito|entrada)/),
        debit = find(/^(debito|saida)/);
      if (date < 0 || (amount < 0 && credit < 0)) continue;
      const code = find(/^(identificador|referencia|id\b|id_|codigo|fitid|documento|doc)/);
      return rows.slice(at + 1).map((row) => {
        const cells = splitRow(row, mark);
        const value =
          amount >= 0 ? amountToCents(cells[amount]) : cells[credit] ? amountToCents(cells[credit]) : -Math.abs(amountToCents(cells[debit]));
        return {
          date: dateToISO(cells[date]),
          cents: value,
          memo: cells.filter((c, i) => c && ![date, amount, credit, debit].includes(i) && !/^saldo/.test(head[i])).join(' · '),
          code: code >= 0 ? cells[code] : '',
          extra: '',
        };
      });
    }
  throw Error('Não encontrei as colunas de data e valor. Baixe o extrato em OFX ou CSV no site do banco.');
}
export function readStatement(text) {
  const lines = /<STMTTRN>/i.test(text) ? readOFX(text) : readCSV(text);
  const today = todayISO(),
    seen = new Map();
  const good = lines
    .filter((l) => l.date && l.date <= today && Number.isSafeInteger(l.cents) && l.cents)
    .map((l) => {
      const pix = endToEnd(l.memo + ' ' + l.code + ' ' + l.extra);
      // The same line gets the same reference in every import, so it is never counted twice.
      const base = [l.date, l.cents, l.code || tight(l.memo).slice(0, 60)].join(' ').slice(0, 105);
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      return { date: l.date, cents: l.cents, memo: l.memo, ref: pix || base + (n > 1 ? ' /' + n : ''), text: tight([l.memo, l.code, l.extra].join(' ')) };
    });
  if (!good.length) throw Error('Nenhuma movimentação encontrada neste arquivo.');
  return good.slice(0, 2000);
}

const named = (line, who) => {
  const parts = plain(who).split(/[^a-z]+/).filter((p) => p.length > 2);
  return parts.length > 1 && line.text.includes(parts[0]) && line.text.includes(parts.at(-1));
};
// Certain: the line carries the code of the charge. The others need a person to look at them.
export function matchStatement(lines, targets, known = new Set()) {
  const taken = new Set();
  const fits = (l, t) => !taken.has(t) && t.cents === l.cents && l.date >= t.from;
  const out = lines.map((line) => ({ line, target: null, level: known.has(line.ref) ? 'usada' : '' }));
  for (const row of out) {
    if (row.level) continue;
    const near = (t) => fits(row.line, t) || (t.flex && !taken.has(t) && row.line.cents > 0 && row.line.cents <= t.cents * 2 && row.line.date >= t.from);
    const t = targets.find((t) => near(t) && t.keys.some((k) => tight(k).length >= 6 && (row.line.text.includes(tight(k)) || tight(row.line.ref) === tight(k))));
    if (!t) continue;
    taken.add(t);
    Object.assign(row, { target: t, level: t.type === 'closed' ? 'encerrada' : 'certa' });
  }
  const open = out.filter((r) => !r.level);
  const rest = targets.filter((t) => t.type !== 'closed');
  for (const row of open) {
    const list = rest.filter((t) => fits(row.line, t) && named(row.line, t.who));
    if (list.length !== 1) continue;
    taken.add(list[0]);
    Object.assign(row, { target: list[0], level: 'nome' });
  }
  for (const row of open) {
    if (row.level) continue;
    const list = rest.filter((t) => fits(row.line, t));
    const rivals = open.filter((r) => !r.level && r.line.cents === row.line.cents);
    if (list.length !== 1 || rivals.length !== 1) continue;
    taken.add(list[0]);
    Object.assign(row, { target: list[0], level: 'valor' });
  }
  return out;
}
