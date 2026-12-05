import { useMemo, useState } from 'react'
import { useLayer } from '../../hooks/useLayer'
import { GROUPS, summarize, ymd, type Workout } from '../../lib/fitness'
import { METRICS, allRecords, cardioWeeks, exerciseSeries, exercisesDone, metricsFor, monthSummary, muscleWeeks, nextMonth, prevMonth, type Metric } from '../../lib/progress'
import { exerciseKey } from '../../lib/exercises'
import { CloseIcon } from '../Icons'
import { BarChart, LineChart } from '../home/Charts'

const shortFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' })
const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' })
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d || 1)
}
const n1 = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as Intl.NumberFormatOptions)
const card = 'rounded-3xl bg-surface p-4 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]'
const daysAgo = (date: string, today: string) => Math.round((parse(today).getTime() - parse(date).getTime()) / 86_400_000)
const valueText = (v: number, m: Metric) => (m === 'reps' ? `${n1(v)} rep.` : `${n1(v)} ${METRICS[m].unit}`)
const hoursText = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`)

type Tab = 'ejercicios' | 'musculos' | 'records' | 'mes' | 'cardio'
const TABS: { id: Tab; label: string }[] = [
  { id: 'ejercicios', label: '📈 Ejercicios' },
  { id: 'musculos', label: '💪 Músculos' },
  { id: 'records', label: '🏆 Récords' },
  { id: 'mes', label: '🗓️ Mes' },
  { id: 'cardio', label: '🏃 Cardio' },
]

/** Seguimiento a pantalla completa: evolución por ejercicio, músculos por semana, récords, resumen del mes y cardio. */
export function ProgressView({ workouts, name, isMe, color, onClose }: { workouts: Workout[]; name: string; isMe: boolean; color: string; onClose: () => void }) {
  const close = useLayer('progress', onClose)
  const [tab, setTab] = useState<Tab>('ejercicios')
  const today = ymd(new Date())
  return (
    <div className="fixed inset-0 z-[45] overflow-y-auto bg-cream animate-fade-in" role="dialog" aria-label="Progreso">
      <div className="pt-safe sticky top-0 z-10 bg-cream/90 px-3 pb-2 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <button onClick={close} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full bg-surface shadow-sm">
            <CloseIcon className="size-4" />
          </button>
          <h2 className="flex-1 text-lg font-extrabold">📈 {isMe ? 'Tu progreso' : `El progreso de ${name}`}</h2>
        </div>
        <div className="no-scrollbar -mx-3 mt-2 flex gap-1.5 overflow-x-auto px-3" role="tablist">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-bold ${tab === t.id ? 'bg-ink text-cream' : 'bg-surface shadow-sm'}`}>
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-16 pt-2">
        {workouts.length === 0 ? (
          <p className={`${card} text-center text-sm text-muted`}>Aún no hay entrenos. Cuando apuntes alguno, aquí verás cómo vas 💪</p>
        ) : tab === 'ejercicios' ? (
          <Exercises workouts={workouts} color={color} />
        ) : tab === 'musculos' ? (
          <Muscles workouts={workouts} today={today} color={color} />
        ) : tab === 'records' ? (
          <Records workouts={workouts} today={today} />
        ) : tab === 'mes' ? (
          <Month workouts={workouts} today={today} />
        ) : (
          <Cardio workouts={workouts} today={today} color={color} />
        )}
      </main>
    </div>
  )
}

function Exercises({ workouts, color }: { workouts: Workout[]; color: string }) {
  const list = useMemo(() => exercisesDone(workouts), [workouts])
  const [pick, setPick] = useState<string | null>(null)
  const [metric, setMetric] = useState<Metric | null>(null)
  const name = pick && list.some((e) => e.name === pick) ? pick : list[0]?.name
  if (!name) return null
  const metrics = metricsFor(workouts, name)
  const m = metric && metrics.includes(metric) ? metric : metrics[0]
  const points = exerciseSeries(workouts, name, m)
  const first = points[0]
  const last = points[points.length - 1]
  const best = points.reduce((a, p) => (p.y > a.y ? p : a), points[0] ?? { x: '', y: 0 })
  const k = exerciseKey(name)
  const sessions = workouts
    .flatMap((w) => w.entries.filter((e) => exerciseKey(e.name) === k).map((e) => ({ date: w.date, e })))
    .filter((x) => summarize(x.e))
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 8)
  const diff = first && last && points.length > 1 ? last.y - first.y : 0
  return (
    <>
      <section className={card}>
        <label className="block text-xs font-semibold text-muted">
          Ejercicio
          <select
            value={name}
            onChange={(e) => {
              setPick(e.target.value)
              setMetric(null)
            }}
            className="mt-1 h-11 w-full rounded-xl border border-stone-200 bg-surface px-3 text-base font-bold text-ink"
          >
            {list.map((e) => (
              <option key={e.name} value={e.name}>
                {e.name} ({e.count})
              </option>
            ))}
          </select>
        </label>
        {metrics.length > 1 && (
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Qué medir">
            {metrics.map((x) => (
              <button key={x} aria-pressed={x === m} onClick={() => setMetric(x)} className={`rounded-full px-3 py-1.5 text-xs font-bold ${x === m ? 'bg-ink text-cream' : 'bg-stone-100'}`}>
                {METRICS[x].label}
              </button>
            ))}
          </div>
        )}
        <div className="mt-3">
          {points.length >= 2 ? (
            <LineChart title={`${name}: ${METRICS[m].label.toLowerCase()}`} points={points} color={color} formatY={(v) => valueText(v, m)} formatX={(x) => shortFmt.format(parse(x))} zeroBased={false} height={150} />
          ) : (
            <p className="text-sm text-muted">Con otro entreno de este ejercicio verás la evolución.</p>
          )}
        </div>
        {m === 'e1rm' && <p className="mt-2 text-[11px] text-muted">La 1RM estimada es lo que podrías levantar una sola vez, calculado con tus series (no hace falta probarlo).</p>}
        {m === 'volume' && <p className="mt-2 text-[11px] text-muted">Volumen = kilos × repeticiones de todas las series (sin el calentamiento).</p>}
      </section>

      {points.length > 0 && (
        <div className="grid grid-cols-2 gap-3">
          <div className={card}>
            <p className="text-xs font-semibold text-muted">Tu mejor marca</p>
            <p className="tabular text-2xl font-extrabold">{valueText(best.y, m)}</p>
            <p className="text-xs text-muted">{shortFmt.format(parse(best.x))}</p>
          </div>
          <div className={card}>
            <p className="text-xs font-semibold text-muted">Desde el principio</p>
            <p className="tabular text-2xl font-extrabold">{points.length > 1 ? `${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${valueText(Math.abs(diff), m)}` : '—'}</p>
            <p className="text-xs text-muted">{points.length > 1 && first.y > 0 && diff !== 0 ? `${diff > 0 ? '+' : '−'}${Math.round((Math.abs(diff) / first.y) * 100)} % desde el ${shortFmt.format(parse(first.x))}` : `${points.length} ${points.length === 1 ? 'día' : 'días'}`}</p>
          </div>
        </div>
      )}

      <section className="space-y-2">
        <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-muted">Últimas veces</h3>
        <ul className="divide-y divide-stone-100 overflow-hidden rounded-3xl bg-surface shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]">
          {sessions.map((s, i) => (
            <li key={`${s.date}-${i}`} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="w-16 shrink-0 text-xs font-bold text-muted">{shortFmt.format(parse(s.date))}</span>
              <span className="min-w-0 flex-1 font-semibold">{summarize(s.e)}</span>
              {s.e.effort ? <span aria-label={['', 'Fácil', 'Justo', 'Muy duro'][s.e.effort]}>{['', '😌', '💪', '🥵'][s.e.effort]}</span> : null}
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

function Muscles({ workouts, today, color }: { workouts: Workout[]; today: string; color: string }) {
  const { weeks, rows } = useMemo(() => muscleWeeks(workouts, today, 8), [workouts, today])
  const max = Math.max(1, ...rows.flatMap((r) => r.counts))
  // Una sola tinta: de muy clara a la de la persona (como mucho 70 %, para que el número se lea).
  const bg = (n: number) => (n ? `color-mix(in oklab, ${color} ${Math.round(12 + (n / max) * 58)}%, var(--color-surface))` : undefined)
  const thisWeek = rows.map((r) => ({ group: r.group, n: r.counts[r.counts.length - 1] })).filter((x) => x.n > 0)
  return (
    <>
      <section className={card}>
        <h3 className="font-extrabold">Series por músculo y semana</h3>
        <p className="mb-3 text-xs text-muted">Más color = más series. Para empezar van bien unas 6–10 series a la semana de cada músculo.</p>
        {rows.length === 0 ? (
          <p className="text-sm text-muted">En estas 8 semanas no hay ejercicios de fuerza apuntados.</p>
        ) : (
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full border-separate text-center text-xs" style={{ borderSpacing: 2 }}>
              <thead>
                <tr>
                  <th className="text-left font-semibold text-muted">
                    <span className="sr-only">Músculo</span>
                  </th>
                  {weeks.map((w, i) => (
                    <th key={w} scope="col" className={`px-0.5 pb-1 text-[10px] font-semibold ${i === weeks.length - 1 ? 'text-ink' : 'text-muted'}`}>
                      {i === weeks.length - 1 ? 'Esta' : shortFmt.format(parse(w)).replace('.', '')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.group}>
                    <th scope="row" className="whitespace-nowrap pr-1 text-left font-bold">
                      {GROUPS[r.group].emoji} {GROUPS[r.group].label}
                    </th>
                    {r.counts.map((n, i) => (
                      <td key={i} className={`tabular h-9 min-w-8 rounded-md font-bold ${n ? 'text-ink' : 'bg-stone-100 text-transparent'}`} style={{ background: bg(n) }} title={`${GROUPS[r.group].label}, semana del ${shortFmt.format(parse(weeks[i]))}: ${n} series`}>
                        {n || '·'}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {thisWeek.length > 0 && (
        <p className="px-1 text-sm text-muted">
          Esta semana: {thisWeek.map((x) => `${GROUPS[x.group].emoji} ${x.n}`).join(' · ')}
        </p>
      )}
    </>
  )
}

function Records({ workouts, today }: { workouts: Workout[]; today: string }) {
  const records = useMemo(() => allRecords(workouts), [workouts])
  const recent = records.filter((r) => r.lastImproved && daysAgo(r.lastImproved, today) <= 30).length
  return (
    <>
      <section className={`${card} flex items-center gap-4`}>
        <span className="text-4xl" aria-hidden>
          🏆
        </span>
        <div>
          <p className="tabular text-3xl font-extrabold">{recent}</p>
          <p className="text-sm text-muted">{recent === 1 ? 'marca mejorada' : 'marcas mejoradas'} en los últimos 30 días</p>
        </div>
      </section>
      <ul className="divide-y divide-stone-100 overflow-hidden rounded-3xl bg-surface shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]">
        {records.map((r) => {
          const isNew = r.lastImproved && daysAgo(r.lastImproved, today) <= 30
          return (
            <li key={r.name} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{r.name}</span>
                <span className="block text-xs text-muted">
                  {shortFmt.format(parse(r.best.date))}
                  {r.e1rm && r.e1rm.value > r.best.value && ` · 1RM estimada ${n1(r.e1rm.value)} kg`}
                </span>
              </span>
              <span className="tabular text-right text-sm font-extrabold">
                {r.cardio ? `${n1(r.best.value)} min` : r.best.reps !== null ? `${n1(r.best.value)} kg × ${r.best.reps}` : `${r.best.value} rep.`}
              </span>
              {isNew && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">Nuevo</span>}
            </li>
          )
        })}
      </ul>
    </>
  )
}

function Month({ workouts, today }: { workouts: Workout[]; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const s = useMemo(() => monthSummary(workouts, month), [workouts, month])
  const prev = useMemo(() => monthSummary(workouts, prevMonth(month)), [workouts, month])
  const first = workouts.reduce((a, w) => (w.date < a ? w.date : a), today).slice(0, 7)
  const delta = s.days - prev.days
  const tile = (label: string, value: string, sub?: string) => (
    <div className={card}>
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="tabular text-2xl font-extrabold">{value}</p>
      {sub && <p className="text-xs text-muted">{sub}</p>}
    </div>
  )
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <button onClick={() => setMonth(prevMonth(month))} disabled={month <= first} aria-label="Mes anterior" className="grid size-10 place-items-center rounded-full bg-surface text-lg font-bold shadow-sm disabled:opacity-30">
          ‹
        </button>
        <h3 className="text-lg font-extrabold first-letter:uppercase">{monthFmt.format(parse(month))}</h3>
        <button onClick={() => setMonth(nextMonth(month))} disabled={month >= today.slice(0, 7)} aria-label="Mes siguiente" className="grid size-10 place-items-center rounded-full bg-surface text-lg font-bold shadow-sm disabled:opacity-30">
          ›
        </button>
      </div>
      {s.sessions === 0 ? (
        <p className={`${card} text-center text-sm text-muted`}>Este mes no hay entrenos apuntados.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {tile('Días entrenados', String(s.days), prev.sessions ? (delta === 0 ? 'Igual que el mes anterior' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)} que el mes anterior`) : undefined)}
            {tile('Tiempo', s.minutes ? hoursText(s.minutes) : '—', s.days ? `Unos ${Math.round(s.minutes / Math.max(1, s.sessions))} min por entreno` : undefined)}
            {tile('Series', String(s.sets))}
            {tile('Kilos movidos', s.volume >= 1000 ? `${n1(s.volume / 1000)} t` : `${n1(s.volume)} kg`, 'Kilos × repeticiones')}
            {(s.cardioMinutes > 0 || s.cardioKm > 0) && tile('Cardio', `${n1(s.cardioMinutes)} min`, s.cardioKm ? `${n1(s.cardioKm)} km` : undefined)}
            {tile('Récords', String(s.records.length), s.records.length ? '🏆 ¡Bien!' : undefined)}
          </div>
          {s.groups.length > 0 && (
            <section className={card}>
              <p className="mb-2 text-xs font-semibold text-muted">Lo que más has trabajado</p>
              <div className="flex flex-wrap gap-1.5">
                {s.groups.map((g) => (
                  <span key={g.group} className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold">
                    {GROUPS[g.group].emoji} {GROUPS[g.group].label} · {g.sets}
                  </span>
                ))}
              </div>
            </section>
          )}
          {s.records.length > 0 && (
            <section className={card}>
              <p className="mb-1 text-xs font-semibold text-muted">🏆 Has mejorado en</p>
              <p className="text-sm font-semibold">{s.records.join(' · ')}</p>
            </section>
          )}
        </>
      )}
    </>
  )
}

function Cardio({ workouts, today, color }: { workouts: Workout[]; today: string; color: string }) {
  const weeks = useMemo(() => cardioWeeks(workouts, today, 12), [workouts, today])
  const list = useMemo(() => exercisesDone(workouts).filter((e) => e.cardio), [workouts])
  const totals = (name: string) => {
    const k = exerciseKey(name)
    let min = 0
    let km = 0
    for (const w of workouts)
      for (const e of w.entries)
        if (exerciseKey(e.name) === k) {
          min += e.minutes ?? 0
          km += e.km ?? 0
        }
    return { min, km }
  }
  const total = weeks.reduce((a, w) => a + w.minutes, 0)
  if (!list.length) return <p className={`${card} text-center text-sm text-muted`}>Aún no hay cardio apuntado (cinta, bici, escalera…).</p>
  return (
    <>
      <section className={card}>
        <h3 className="font-extrabold">Minutos de cardio por semana</h3>
        <p className="mb-2 text-xs text-muted">Últimas 12 semanas: {hoursText(Math.round(total))} en total</p>
        <BarChart title="Minutos de cardio por semana" points={weeks.map((w) => ({ x: w.week, y: w.minutes }))} color={color} formatY={(v) => `${n1(v)} min`} formatX={(x) => `sem. ${shortFmt.format(parse(x))}`} />
      </section>
      <ul className="divide-y divide-stone-100 overflow-hidden rounded-3xl bg-surface shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]">
        {list.map((e) => {
          const t = totals(e.name)
          return (
            <li key={e.name} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{e.name}</span>
                <span className="block text-xs text-muted">
                  {e.count} {e.count === 1 ? 'vez' : 'veces'} · la última el {shortFmt.format(parse(e.last))}
                </span>
              </span>
              <span className="tabular text-right text-sm font-extrabold">
                {hoursText(Math.round(t.min))}
                {t.km > 0 && <span className="block text-xs font-semibold text-muted">{n1(t.km)} km</span>}
              </span>
            </li>
          )
        })}
      </ul>
    </>
  )
}
