import React, { useState } from 'react';
import {
  ArrowUpRight,
  ArrowDownLeft,
  CalendarDays,
  DoorOpen,
  Wallet,
  CalendarCheck2,
  Printer,
  Download,
  ChevronRight,
} from 'lucide-react';
import { useAdmin } from './Admin';
import { br, occupancy, csvText, status } from './reports';
import { money } from './data';
import { todayISO } from './rules';

const cash = (c) => money(c / 100);
const avg = (r) => (r.arrivals ? cash(r.cents / r.arrivals) : '—');
const decimal = (c) => (c / 100).toFixed(2).replace('.', ',');
export function Export({ name, rows }) {
  function download() {
    const url = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nostay-' + name + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <button onClick={download}>
      <Download size={15} />
      Baixar CSV
    </button>
  );
}
function Cards({ finance = false }) {
  const {
    report: { totals: t },
    go,
  } = useAdmin();
  const cards = finance
    ? [
        ['Valor contratado', cash(t.cents), t.arrivals + ' reservas por entrada', Wallet, 'reservas'],
        ['Ticket médio', avg(t), 'Por reserva válida', CalendarCheck2, 'relatorios'],
        ['Valor cancelado', cash(t.voidCents), t.cancelled + ' cancelamentos', CalendarDays, 'reservas'],
        [
          'Valor bruto',
          cash(t.cents + t.voidCents),
          'Antes de cancelamentos',
          ArrowUpRight,
          'relatorios',
        ],
      ]
    : [
        [
          'Ocupação',
          occupancy(t),
          t.occupied + ' de ' + (t.capacity - t.blocked) + ' noites livres de bloqueio',
          DoorOpen,
          'ocupacao',
        ],
        ['Reservas', t.arrivals, t.cancelled + ' canceladas à parte', CalendarCheck2, 'reservas'],
        ['Valor contratado', cash(t.cents), 'Por data de entrada', Wallet, 'faturamento'],
        ['Noites disponíveis', t.free, t.blocked + ' bloqueadas', CalendarDays, 'ocupacao'],
      ];
  return (
    <div className="kpis">
      {cards.map(([title, value, detail, Icon, link]) => (
        <button key={title} onClick={() => go(link)}>
          <span>
            <Icon size={17} />
            {title}
          </span>
          <strong>{value}</strong>
          <small>{detail}</small>
        </button>
      ))}
    </div>
  );
}
function Trend({ finance = false }) {
  const {
    report: { days, rows, totals },
  } = useAdmin();
  const [focus, setFocus] = useState(null);
  const max = finance ? Math.max(1, ...days.map((d) => d.cents)) : Math.max(1, rows.length);
  const d = days[focus] || days.find((d) => d.date === todayISO()) || days[0];
  const size = Math.max(1, Math.ceil(days.length / 6));
  return (
    <section className="box trend">
      <header>
        <h2>{finance ? 'Valores por entrada' : 'Ocupação diária'}</h2>
        <span className="muted">
          {br(days[0].date)} – {br(days.at(-1).date)}
        </span>
      </header>
      <div className="key">
        {finance ? (
          <b>{cash(totals.cents)} contratados</b>
        ) : (
          <>
            <span>Reservadas</span>
            <span>Bloqueadas</span>
            <span>Livres</span>
          </>
        )}
      </div>
      <div className="chartwindow">
        <div className="plot" style={{ minWidth: days.length * 6 }} onMouseLeave={() => setFocus(null)}>
          {days.map((day, i) => {
            const label =
              br(day.date) +
              ' · ' +
              (finance ? cash(day.cents) : day.occupied + ' reservadas, ' + day.blocked + ' bloqueadas');
            return (
              <button
                key={day.date}
                title={label}
                aria-label={label}
                onClick={() => setFocus(i)}
                onFocus={() => setFocus(i)}
                onMouseEnter={() => setFocus(i)}
                className={day === d ? 'picked' : ''}
              >
                <i style={{ height: (100 * (finance ? day.cents : day.occupied)) / max + '%' }} />
                {!finance && <i style={{ height: (100 * day.blocked) / max + '%' }} />}
                {i % size === 0 && (days.length - i > size * 0.45 || i === 0) && (
                  <span>{br(day.date).slice(0, 5)}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className="chartline">
        <b>{br(d.date)}</b> ·{' '}
        {finance
          ? cash(d.cents)
          : d.occupied +
            ' reservadas · ' +
            d.blocked +
            ' bloqueadas · ' +
            (rows.length - d.occupied - d.blocked) +
            ' livres'}
      </div>
    </section>
  );
}
function Handoffs() {
  const {
    data,
    report: { rows, start, last },
    users,
    stays,
    open,
    go,
  } = useAdmin();
  const list = data.bookings
    .filter((r) => r.user && !r.cancelled && rows.some((x) => x.stay.id === r.stayId))
    .flatMap((r) => [
      [r.start, 'Entrada', r],
      [r.end, 'Saída', r],
    ])
    .filter(([date]) => date >= start && date <= last)
    .sort(([a], [b]) => a.localeCompare(b));
  return (
    <section className="box">
      <header>
        <h2>Entradas e saídas</h2>
        <button className="link" onClick={() => go('reservas')}>
          Reservas
          <ChevronRight size={16} />
        </button>
      </header>
      <div className="handoff">
        {list.map(([date, type, r]) => (
          <button key={type + r.id} onClick={() => open({ type: 'detail', id: r.id })}>
            {type === 'Entrada' ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}
            <span>
              <b>{users[r.user].name}</b>
              <small>
                {type} · {stays[r.stayId].name}
              </small>
            </span>
            <b>{br(date).slice(0, 5)}</b>
          </button>
        ))}
        {!list.length && (
          <div className="quiet">
            <CalendarDays />
            <b>Sem entradas ou saídas</b>
            <span>Escolha outro período ou registre uma reserva.</span>
            <button onClick={() => open({ type: 'booking' })}>Nova reserva</button>
          </div>
        )}
      </div>
    </section>
  );
}
function splitRows(rows, finance) {
  return rows.map((r) =>
    finance
      ? [
          r.stay.name,
          r.arrivals,
          r.cancelled,
          decimal(r.voidCents),
          decimal(r.cents),
          r.arrivals ? decimal(r.cents / r.arrivals) : '',
        ]
      : [r.stay.name, r.occupied, r.blocked, r.free, occupancy(r), r.arrivals, decimal(r.cents)],
  );
}
const headers = [
  'Imóvel',
  'Reservadas',
  'Bloqueadas',
  'Livres',
  'Ocupação',
  'Reservas',
  'Contratado (R$)',
];
const finHeaders = [
  'Imóvel',
  'Reservas',
  'Canceladas',
  'Cancelado (R$)',
  'Contratado (R$)',
  'Ticket médio (R$)',
];
function Breakdown({ finance = false }) {
  const {
    report: { rows, totals },
    open,
  } = useAdmin();
  const cols = finance ? finHeaders : headers;
  return (
    <section className="box">
      <header>
        <h2>{finance ? 'Valores por imóvel' : 'Desempenho por imóvel'}</h2>
      </header>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...rows, { ...totals, stay: { name: 'Total' } }].map((r) => (
              <tr key={r.stay.id || 'total'}>
                <td>
                  {r.stay.id ? (
                    <button className="rowname" onClick={() => open({ type: 'listing', id: r.stay.id })}>
                      <img alt="" src={r.stay.image} />
                      {r.stay.name}
                    </button>
                  ) : (
                    <b>Total</b>
                  )}
                </td>
                {finance ? (
                  <>
                    <td>{r.arrivals}</td>
                    <td>{r.cancelled}</td>
                    <td>{cash(r.voidCents)}</td>
                    <td>{cash(r.cents)}</td>
                    <td>{avg(r)}</td>
                  </>
                ) : (
                  <>
                    <td>{r.occupied}</td>
                    <td>{r.blocked}</td>
                    <td>{r.free}</td>
                    <td>
                      <div className="meter">
                        <i
                          style={{
                            width: (r.occupied / Math.max(1, r.capacity - r.blocked)) * 100 + '%',
                          }}
                        />
                      </div>
                      {occupancy(r)}
                    </td>
                    <td>{r.arrivals}</td>
                    <td>{cash(r.cents)}</td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
function Method() {
  return (
    <p className="method">
      Ocupação divide noites reservadas pela capacidade do período, descontando bloqueios. Imóveis
      pausados permanecem no inventário. Reservas e valores usam a data prevista de entrada e incluem
      limpeza. Cancelamentos ficam separados. Valores contratados não comprovam pagamento.
    </p>
  );
}
export function Overview() {
  return (
    <>
      <Cards />
      <div className="two-panels">
        <Trend />
        <Handoffs />
      </div>
      <Breakdown />
      <Method />
    </>
  );
}
export function Finance() {
  return (
    <>
      <Cards finance />
      <Trend finance />
      <Breakdown finance />
      <Method />
    </>
  );
}
export function Calendar() {
  const {
    report: { rows, days },
    open,
  } = useAdmin();
  return (
    <>
      <Cards />
      <section className="box">
        <header>
          <h2>Mapa de noites</h2>
          <div className="key">
            <span>Reservadas</span>
            <span>Bloqueadas</span>
            <span>Livres</span>
          </div>
        </header>
        <p className="muted">
          R indica reserva, B indica bloqueio local e E indica calendário externo. Selecione uma noite
          para ver detalhes ou ajustar a tarifa.
        </p>
        <div className="scroll">
          <table className="timeline">
            <thead>
              <tr>
                <th>Imóvel</th>
                {days.map(({ date }) => (
                  <th key={date}>{br(date).slice(0, 5)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ stay, entries }) => (
                <tr key={stay.id}>
                  <td>
                    <button className="rowname" onClick={() => open({ type: 'schedule', id: stay.id })}>
                      {stay.name}
                    </button>
                  </td>
                  {days.map(({ date }) => {
                    const r = entries.find((r) => !r.cancelled && r.start <= date && r.end > date);
                    const label =
                      br(date) +
                      ' · ' +
                      (r
                        ? r.user
                          ? 'Reservada'
                          : r.external
                            ? 'Calendário externo'
                            : 'Bloqueada'
                        : 'Livre');
                    return (
                      <td key={date}>
                        <button
                          aria-label={label + ' · ' + stay.name}
                          title={label}
                          className={r ? (r.user ? 'taken' : 'locked') : ''}
                          onClick={() =>
                            open(
                              r?.user
                                ? { type: 'detail', id: r.id }
                                : { type: 'schedule', id: stay.id, date },
                            )
                          }
                        >
                          {r ? (r.user ? 'R' : r.external ? 'E' : 'B') : '·'}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Method />
    </>
  );
}
export function Reports() {
  const {
    report: { entries, rows, days, start, last },
    stays,
    users,
    scope,
    property,
  } = useAdmin();
  const [kind, setKind] = useState('imoveis');
  const options = {
    imoveis: ['Desempenho por imóvel', [headers, ...splitRows(rows, false)]],
    valores: ['Faturamento contratado', [finHeaders, ...splitRows(rows, true)]],
    reservas: [
      'Reservas no período',
      [
        ['Código', 'Hóspede', 'Imóvel', 'Entrada', 'Saída', 'Pessoas', 'Situação', 'Total (R$)'],
        ...entries.map((r) => [
          r.id,
          users[r.user].name,
          stays[r.stayId].name,
          br(r.start),
          br(r.end),
          r.guests,
          status(r),
          decimal(Math.round(r.total * 100)),
        ]),
      ],
    ],
    noites: [
      'Ocupação por dia',
      [
        ['Dia', 'Reservadas', 'Bloqueadas', 'Livres', 'Contratado (R$)'],
        ...days.map((d) => [
          br(d.date),
          d.occupied,
          d.blocked,
          rows.length - d.occupied - d.blocked,
          decimal(d.cents),
        ]),
      ],
    ],
  };
  const [title, [cols, ...items]] = options[kind];
  return (
    <>
      <section className="box">
        <header>
          <h2>{title}</h2>
          <div className="controls">
            <select
              aria-label="Tipo de relatório"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              {Object.entries(options).map(([k, [v]]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <Export
              rows={[cols, ...items]}
              name={[kind, scope, property || 'todos', start, last].join('-')}
            />
            <button onClick={() => window.print()}>
              <Printer size={16} />
              Imprimir
            </button>
          </div>
        </header>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {cols.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td key={j}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!items.length && <p>Sem registros no período.</p>}
      </section>
      {kind === 'reservas' && (
        <p>
          Inclui estadias que cruzam o intervalo e cancelamentos. O total de cada linha corresponde à
          reserva inteira.
        </p>
      )}
      <Method />
    </>
  );
}
