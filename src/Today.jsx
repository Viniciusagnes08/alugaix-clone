import React, { useState } from 'react';
import { LogIn, LogOut, Brush, CircleAlert, ChevronRight, Check, CalendarDays } from 'lucide-react';
import { useAdmin } from './Admin';
import { Modal, request } from './Store';
import { useFinance, cash } from './Payments';
import { todayISO, zoned } from './rules';
import { br } from './reports';
import { hourText, houseOf } from './policies';
import { arrival, leaving } from './HouseRules';
import { todayAt, zoneOf } from './places';
import './today.css';

const stages = { waiting: 'Pendente', working: 'Em andamento', ready: 'Pronto' };
// Every time on this board is the local time of the place.
const time = (stamp, stay) => new Date(stamp).toLocaleTimeString('pt-BR', { timeZone: zoneOf(stay), hour: '2-digit', minute: '2-digit' });
const localDay = (stamp, stay) => todayISO(new Date(stamp), zoneOf(stay));
const shortDate = (day) => br(day).slice(0, 5);
const at = (b, key) => hourText(houseOf(b.house)[key]);

function Cleaning({ task, stay, next, close }) {
  const { refresh, setNotice } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    try {
      await request('admin/cleaning', { ...task, ...values });
      await refresh();
      setNotice('Limpeza atualizada');
      close();
    } catch (err) {
      setError(err.message);
      await refresh();
      setBusy(false);
    }
  }
  return (
    <Modal title="Limpeza do imóvel" kind="ops editbox" close={() => !busy && close()}>
      <form onSubmit={save}>
        <h2>{stay.name}</h2>
        <p>{next ? 'Próxima entrada em ' + br(next.start) + ' às ' + at(next, 'checkin') : 'Sem próxima entrada agendada'}</p>
        <label>Responsável
          <input name="assignee" required maxLength={80} defaultValue={task.assignee} placeholder="Nome da pessoa ou equipe" />
        </label>
        <label>Prazo (horário do imóvel)
          <input type="datetime-local" name="due" required defaultValue={task.due || todayAt(stay) + 'T14:00'} />
        </label>
        <label>Situação
          <select name="stage" defaultValue={task.stage}>
            {Object.entries(stages).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={busy}>Salvar limpeza</button>
      </form>
    </Modal>
  );
}

function agenda(selected, data, accounts) {
  const bills = new Map(accounts.map((a) => [a.id, a]));
  const tasks = new Map(data.cleaning.map((t) => [t.booking, t]));
  const conflicts = new Set(data.conflicts);
  const rows = [];
  for (const stay of selected) {
    const today = todayAt(stay);
    const bookings = data.bookings.filter((b) => b.stayId === stay.id && b.user);
    const visits = bookings.filter((b) => !b.cancelled).reverse();
    const arrivals = visits.filter((b) => b.start === today);
    const departures = visits.filter((b) => b.departure ? localDay(b.departure, stay) === today :
      b.end === today || (b.arrival && b.end < today));
    const previous = arrivals.length && visits.findLast((b) => b.end <= today && b.departure);
    const jobs = visits.filter((b) => tasks.has(b.id) &&
      (tasks.get(b.id).stage !== 'ready' || departures.includes(b) || b === previous));
    const alerts = [];
    for (const b of bookings) {
      if (conflicts.has(b.id)) alerts.push({ b, label: 'Conflito iCal · ' + shortDate(b.start) });
      if (bills.get(b.id)?.review) alerts.push({ b, label: 'Revisar pagamento' });
    }
    for (const b of jobs) {
      const task = tasks.get(b.id);
      if (task.stage === 'ready') continue;
      const late = task.due && zoned(task.due.slice(0, 10), task.due.slice(11), zoneOf(stay)) < Date.now();
      const turnover = arrivals.some((a) => a.start >= b.end);
      if (late || turnover || !task.assignee)
        alerts.push({ b, task, label: late ? 'Limpeza atrasada' : turnover ? 'Limpeza antes da entrada' : 'Limpeza sem responsável' });
    }
    for (const b of departures) {
      if (!b.departure && (b.end < today || (b.end === today && time(Date.now(), stay) >= houseOf(b.house).checkout))) alerts.push({ b, label: 'Saída atrasada' });
      else if (!b.departure && arrivals.some((a) => a.start >= b.end))
        alerts.push({ b, label: 'Saída pendente · nova entrada hoje' });
    }
    const next = visits.find((b) => !b.departure && b.start > today);
    if (arrivals.length || departures.length || jobs.length || alerts.length)
      rows.push({ stay, arrivals, departures, jobs, alerts, next, bills, tasks });
  }
  return rows.sort((a, b) => b.alerts.length - a.alerts.length);
}

export default function Today() {
  const { selected, data, users, open, scope } = useAdmin();
  const { data: billing, error, load } = useFinance(true, data);
  const [filter, setFilter] = useState('');
  const [edit, setEdit] = useState(null);
  const [guide, setGuide] = useState(null);
  const rows = agenda(selected, data, billing?.accounts || []);
  const cards = [
    ['departures', 'Saídas', LogOut, (b) => b.departure],
    ['jobs', 'Limpezas', Brush, (b) => data.cleaning.some((t) => t.booking === b.id && t.stage === 'ready')],
    ['arrivals', 'Entradas', LogIn, (b) => b.arrival],
    ['alerts', 'Atenção', CircleAlert],
  ];
  const detail = (b) => open({ type: 'detail', id: b.id });
  const visible = rows.filter((row) => !filter || row[filter].length);
  const clean = (row, b) => setEdit({
    task: row.tasks.get(b.id), stay: row.stay,
    next: row.arrivals.find((a) => a.start >= b.end) || row.next,
  });
  return (
    <section className="today-board">
      {error && <button onClick={load}>Saldos indisponíveis · Tentar novamente</button>}
      <div className="today-cards">
        {cards.map(([key, name, Icon, done]) => {
          const items = rows.flatMap((row) => row[key]);
          return (
            <button key={key} aria-pressed={filter === key} onClick={() => setFilter(filter === key ? '' : key)}>
              <span><Icon size={19} />{name}</span>
              <strong>{items.length}</strong>
              <small>{done ? items.filter(done).length + ' de ' + items.length + ' concluídas' : 'Pendências para revisar'}</small>
            </button>
          );
        })}
      </div>
      <div className="today-panel">
        <header>
          <h2>Agenda por imóvel</h2>
          {scope !== 'reais' && <small>{scope === 'exemplos' ? 'Dados de exemplo' : 'Inclui exemplos'}</small>}
          {filter && <button onClick={() => setFilter('')}>Ver tudo</button>}
        </header>
        <div className="today-grid today-head">
          <span>Imóvel</span><span>Saída</span><span>Limpeza</span><span>Entrada</span>
        </div>
        {!visible.length && <p className="today-empty">Nenhuma atividade para esta seleção.</p>}
        {visible.map((row) => {
          const { stay, departures, jobs, arrivals, next, alerts, bills, tasks } = row;
          const instructions = data.guides.find((g) => g.stay === stay.id);
          return (
            <article key={stay.id} className="today-grid">
              <div className="today-stay">
                <img src={stay.image} alt="" />
                <div><b>{stay.name}</b><small>{stay.area} · {stay.city}</small></div>
              </div>
              <div data-label="Saída">
                {departures.map((b) => (
                  <button key={b.id} onClick={() => detail(b)}>
                    <b>{users[b.user].name}</b>
                    <small>{b.departure ? 'Saiu às ' + time(b.departure, stay) : b.arrival ? 'Até as ' + at(b, 'checkout') + ' · Registrar ›' : 'Sem check-in ›'}</small>
                  </button>
                ))}
                {!departures.length && '—'}
              </div>
              <div data-label="Limpeza">
                {jobs.map((b) => {
                  const task = tasks.get(b.id);
                  const day = task.due.slice(0, 10);
                  return (
                    <button key={b.id} onClick={() => clean(row, b)}>
                      <span className={'today-stage ' + task.stage}>
                        {task.stage === 'ready' && <Check size={13} />}{stages[task.stage]} <ChevronRight size={13} />
                      </span>
                      <small>{task.assignee ? task.assignee + ' · ' + (day === todayAt(stay) ? '' : shortDate(day) + ' ') + task.due.slice(11) : 'Definir responsável'}</small>
                    </button>
                  );
                })}
                {!jobs.length && (departures.some((b) => !b.departure) ? <small>Aguarda saída</small> : '—')}
              </div>
              <div data-label="Entrada">
                {arrivals.map((b) => {
                  const bill = bills.get(b.id);
                  return (
                    <React.Fragment key={b.id}>
                      <button onClick={() => detail(b)}>
                        <b>{users[b.user].name}</b>
                        <small>{b.arrival ? 'Entrou às ' + time(b.arrival, stay) : 'A partir das ' + at(b, 'checkin') + ' · Registrar ›'}</small>
                        {bill && <small>{bill.due ? 'Saldo ' + cash(bill.due) : bill.status}</small>}
                      </button>
                      <button className="today-guide" onClick={() => setGuide({ stay, instructions })}>
                        {instructions ? 'Ver orientações' : 'Sem guia próprio'}
                      </button>
                    </React.Fragment>
                  );
                })}
                {!arrivals.length && (next ? <small><CalendarDays size={14} /> Próxima em {shortDate(next.start)} às {at(next, 'checkin')}</small> : '—')}
              </div>
              {!!alerts.length && <div className="today-alerts">
                {alerts.map(({ b, task, label }) => (
                  <button key={b.id + label} onClick={() => task ? clean(row, b) : detail(b)}>
                    <CircleAlert size={14} />{label}<ChevronRight size={14} />
                  </button>
                ))}
              </div>}
            </article>
          );
        })}
      </div>
      {edit && <Cleaning {...edit} close={() => setEdit(null)} />}
      {guide && <Modal title={guide.stay.name} kind="ops editbox" close={() => setGuide(null)}>
        <p><b>{arrival(houseOf(guide.stay.house))} · {leaving(houseOf(guide.stay.house))}</b></p>
        <p className="guide-copy">{guide.instructions?.body || 'Sem orientações próprias. O hóspede vê os horários e as regras da casa. Escreva o guia em Automações, na aba Check-in.'}</p>
      </Modal>}
    </section>
  );
}
