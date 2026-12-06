import { useMemo, useState } from 'react'
import { deleteChallenge, saveChallenge, useChallenges } from '../../hooks/useFitness'
import { useSheetState } from '../../hooks/useSheetState'
import {
  METRIC_TEXT,
  NAMES,
  challengeState,
  challengeTemplates,
  challengeText,
  ranking,
  togetherDays,
  type Challenge,
  type ChallengeMetric,
  type ChallengeMode,
  type ChallengeWorkout,
} from '../../lib/challenges'
import { ymd, type Workout } from '../../lib/fitness'
import { ATHLETES, ATHLETE_NAME, athleteColor, type Athlete as PersonId } from '../../lib/fitness'
import { BottomSheet } from '../BottomSheet'
import { TrashIcon } from '../Icons'

const card = 'rounded-3xl bg-surface p-4 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]'
const shortFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' })
const monthFmt = new Intl.DateTimeFormat('es-ES', { month: 'long' })
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const num = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' } as Intl.NumberFormatOptions)
const color = athleteColor

/** Retos entre vosotros, «entrenando juntos» y el ranking del mes (en Entrenos). */
export function ChallengesSection({ me, workouts, onError }: { me: PersonId; workouts: Workout[]; onError: (m: string) => void }) {
  // Los demás que entrenan (María solo si ya ha apuntado algo).
  const others = ATHLETES.filter((p) => p !== me && (p !== 'maria' || workouts.some((w) => w.owner === p)))
  const { challenges } = useChallenges()
  const [sheet, openSheet, closeSheet] = useSheetState<{ type: 'new' } | { type: 'show'; c: Challenge } | { type: 'ranking' }>()
  const [showOld, setShowOld] = useState(false)
  const today = ymd(new Date())
  const ws = workouts as ChallengeWorkout[]
  const monthFrom = `${today.slice(0, 7)}-01`
  const together = useMemo(() => [...new Set(others.flatMap((o) => togetherDays(ws, me, o, monthFrom, today)))], [ws, me, others.join(), monthFrom, today]) // eslint-disable-line react-hooks/exhaustive-deps
  const mine = challenges.filter((c) => c.people.includes(me))
  const current = mine.filter((c) => c.to >= today)
  const old = mine.filter((c) => c.to < today)

  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between px-1">
        <h2 className="text-xs font-bold uppercase tracking-wider text-muted">Retos</h2>
        <button onClick={() => openSheet({ type: 'new' })} className="text-xs font-bold text-both">
          + Nuevo reto
        </button>
      </div>

      {current.map((c) => (
        <ChallengeCard key={c.id} c={c} workouts={ws} today={today} onOpen={() => openSheet({ type: 'show', c })} />
      ))}
      {current.length === 0 && (
        <button onClick={() => openSheet({ type: 'new' })} className={`${card} flex w-full items-center gap-3 text-left active:scale-[0.99]`}>
          <span className="text-2xl" aria-hidden>
            🏆
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold">Retaos</span>
            <span className="block text-xs text-muted">¿Quién va más días este mes? ¿Llegáis entre los dos a 16? Con premio de broma si queréis</span>
          </span>
        </button>
      )}

      <div className="grid grid-cols-2 gap-2.5">
        <div className={`${card} p-3.5`}>
          <span className="block text-2xl" aria-hidden>
            👫
          </span>
          <span className="mt-1 block text-lg font-extrabold">
            {together.length} {together.length === 1 ? 'día' : 'días'}
          </span>
          <span className="block text-xs text-muted">juntos en {monthFmt.format(parse(today))}</span>
        </div>
        <button onClick={() => openSheet({ type: 'ranking' })} className={`${card} p-3.5 text-left active:scale-[0.98]`}>
          <span className="block text-2xl" aria-hidden>
            🥇
          </span>
          <span className="mt-1 block text-lg font-extrabold">Ranking</span>
          <span className="block text-xs text-muted">del mes: días, minutos, series y cardio</span>
        </button>
      </div>

      {old.length > 0 && (
        <button onClick={() => setShowOld(!showOld)} className="w-full py-1 text-center text-xs font-bold text-muted">
          {showOld ? 'Ocultar retos terminados' : `Retos terminados (${old.length})`}
        </button>
      )}
      {showOld && old.map((c) => <ChallengeCard key={c.id} c={c} workouts={ws} today={today} onOpen={() => openSheet({ type: 'show', c })} />)}

      {sheet?.type === 'new' && <NewChallenge me={me} others={others} today={today} onClose={closeSheet} onError={onError} />}
      {sheet?.type === 'show' && (
        <BottomSheet open onClose={closeSheet} title={`${sheet.c.emoji} ${sheet.c.title}`}>
          <ChallengeDetail c={sheet.c} workouts={ws} today={today} canDelete={sheet.c.createdBy === me} onDelete={() => {
            deleteChallenge(sheet.c.id).catch((e: Error) => onError(e.message))
            closeSheet()
          }} />
        </BottomSheet>
      )}
      {sheet?.type === 'ranking' && (
        <BottomSheet open onClose={closeSheet} title={`Ranking de ${monthFmt.format(parse(today))}`}>
          <Ranking workouts={ws} people={[me, ...others]} from={monthFrom} to={today} />
        </BottomSheet>
      )}
    </section>
  )
}

function Bars({ c, workouts, today }: { c: Challenge; workouts: ChallengeWorkout[]; today: string }) {
  const st = challengeState(c, workouts, today)
  const max = c.mode === 'together' ? (c.target ?? st.total) : Math.max(c.target ?? 0, ...st.scores.map((s) => s.value), 1)
  if (c.mode === 'together') {
    return (
      <div>
        <div className="flex h-3 overflow-hidden rounded-full bg-stone-100" role="img" aria-label={challengeText(c, st)}>
          {st.scores.map((s) => (
            <div key={s.who} style={{ width: `${Math.min(100, (s.value / Math.max(max, 1)) * 100)}%`, background: color(s.who as PersonId) }} />
          ))}
        </div>
        <p className="mt-1 flex justify-between text-[11px] text-muted">
          <span>{st.scores.map((s) => `${NAMES[s.who]} ${num(s.value)}`).join(' + ')}</span>
          <span className="tabular font-bold">
            {num(st.total)} / {num(c.target ?? 0)}
          </span>
        </p>
      </div>
    )
  }
  return (
    <div className="space-y-1.5">
      {st.scores.map((s) => (
        <div key={s.who} className="flex items-center gap-2">
          <span className="w-11 shrink-0 text-xs font-bold">{NAMES[s.who]}</span>
          <div className="h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-stone-100">
            <div className="h-full rounded-full" style={{ width: `${Math.min(100, (s.value / max) * 100)}%`, background: color(s.who as PersonId) }} />
          </div>
          <span className="tabular w-12 shrink-0 text-right text-xs font-bold">
            {num(s.value)}
            {c.target ? <span className="font-normal text-muted">/{num(c.target)}</span> : null}
          </span>
        </div>
      ))}
    </div>
  )
}

function ChallengeCard({ c, workouts, today, onOpen }: { c: Challenge; workouts: ChallengeWorkout[]; today: string; onOpen: () => void }) {
  const st = challengeState(c, workouts, today)
  const when = st.phase === 'upcoming' ? `Empieza el ${shortFmt.format(parse(c.from))}` : st.phase === 'over' ? `Terminó el ${shortFmt.format(parse(c.to))}` : st.daysLeft === 0 ? 'Último día' : `Quedan ${st.daysLeft} ${st.daysLeft === 1 ? 'día' : 'días'}`
  return (
    <button onClick={onOpen} className={`${card} block w-full space-y-2.5 text-left active:scale-[0.99] ${st.phase === 'over' ? 'opacity-80' : ''}`}>
      <span className="flex items-start gap-2">
        <span className="text-2xl" aria-hidden>
          {c.emoji}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold leading-tight">{c.title}</span>
          <span className="block text-xs text-muted">
            {challengeText(c, st)} · {when}
          </span>
        </span>
      </span>
      <Bars c={c} workouts={workouts} today={today} />
      {c.prize && <span className="block text-xs text-muted">🎁 {c.prize}</span>}
    </button>
  )
}

function ChallengeDetail({ c, workouts, today, canDelete, onDelete }: { c: Challenge; workouts: ChallengeWorkout[]; today: string; canDelete: boolean; onDelete: () => void }) {
  const st = challengeState(c, workouts, today)
  const [sure, setSure] = useState(false)
  const m = METRIC_TEXT[c.metric]
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        {m.emoji} {m.label} · del {shortFmt.format(parse(c.from))} al {shortFmt.format(parse(c.to))}
        {c.mode === 'together' && c.target ? ` · meta entre los dos: ${num(c.target)}` : ''}
        {c.mode === 'each' && c.target ? ` · meta de cada uno: ${num(c.target)}` : ''}
        {c.mode === 'versus' ? ' · gana quien más' : ''}
      </p>
      <p className="text-lg font-extrabold">{challengeText(c, st)}</p>
      <Bars c={c} workouts={workouts} today={today} />
      {c.prize && <p className="rounded-2xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">🎁 {c.prize}</p>}
      <p className="text-xs text-muted">Cuentan los entrenos apuntados en Entrenos. Cuando acabe, os aviso a los dos de cómo ha quedado.</p>
      {canDelete &&
        (sure ? (
          <div className="flex items-center gap-2 rounded-2xl bg-rose-50 p-3">
            <p className="flex-1 text-sm font-semibold text-rose-700">¿Borrar este reto?</p>
            <button onClick={() => setSure(false)} className="px-2 text-sm font-semibold text-muted">
              No
            </button>
            <button onClick={onDelete} className="rounded-xl bg-rose-600 px-3 py-2 text-sm font-bold text-white">
              Sí
            </button>
          </div>
        ) : (
          <button onClick={() => setSure(true)} className="flex items-center gap-1 text-xs font-bold text-rose-600">
            <TrashIcon className="size-3.5" /> Borrar reto
          </button>
        ))}
    </div>
  )
}

const MODES: { v: ChallengeMode; label: string; hint: string }[] = [
  { v: 'versus', label: '🥊 Quién más', hint: 'Gana quien sume más' },
  { v: 'together', label: '🤝 Entre los dos', hint: 'Sumáis para llegar a una meta' },
  { v: 'each', label: '🎯 Cada uno', hint: 'Los dos tenéis que llegar a la meta' },
]
const METRICS: ChallengeMetric[] = ['days', 'minutes', 'sets', 'cardio', 'km']

function NewChallenge({ me, others, today, onClose, onError }: { me: PersonId; others: PersonId[]; today: string; onClose: () => void; onError: (m: string) => void }) {
  const templates = useMemo(() => challengeTemplates(today), [today])
  const [custom, setCustom] = useState(false)
  const [d, setD] = useState<Omit<Challenge, 'id'>>(() => ({ ...templates[0], people: [me, ...others], createdBy: me }))
  const create = (c: Omit<Challenge, 'id'>) => {
    saveChallenge({ ...c, title: c.title.trim().slice(0, 80) || 'Reto', prize: c.prize.trim().slice(0, 120) }, onError)
    onError('🏆 ¡Reto creado!')
    onClose()
  }
  const needsTarget = d.mode !== 'versus'
  const valid = d.title.trim() && d.from <= d.to && (!needsTarget || (d.target ?? 0) > 0) && d.people.length >= 2
  if (!custom)
    return (
      <BottomSheet open onClose={onClose} title="Nuevo reto">
        <div className="space-y-2">
          {templates.map((t) => (
            <button
              key={t.title}
              onClick={() => {
                setD({ ...t, people: [me, ...others], createdBy: me })
                setCustom(true)
              }}
              className="flex w-full items-center gap-3 rounded-2xl bg-stone-50 p-3 text-left active:scale-[0.99]"
            >
              <span className="text-2xl" aria-hidden>
                {t.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-bold">{t.title}</span>
                <span className="block text-xs text-muted">Hasta el {shortFmt.format(parse(t.to))}</span>
              </span>
            </button>
          ))}
          <button onClick={() => setCustom(true)} className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-stone-200 p-3 text-left font-bold">
            <span className="text-2xl" aria-hidden>
              ✨
            </span>
            Uno a vuestra medida
          </button>
        </div>
      </BottomSheet>
    )
  const field = 'h-11 w-full rounded-xl border border-stone-200 bg-surface px-3 font-semibold text-ink outline-none focus:border-both'
  return (
    <BottomSheet
      open
      onClose={onClose}
      title="Nuevo reto"
      footer={
        <button onClick={() => create(d)} disabled={!valid} className="h-13 w-full rounded-2xl bg-ink font-bold text-cream disabled:opacity-30">
          Crear reto
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-2">
          <input value={d.emoji} onChange={(e) => setD({ ...d, emoji: [...e.target.value].slice(-2).join('') || '🏆' })} aria-label="Emoji" className={`${field} w-14 text-center text-xl`} />
          <input value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} maxLength={80} aria-label="Nombre del reto" placeholder="Nombre del reto" className={field} />
        </div>
        {others.length > 1 && (
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-muted">Quién juega</span>
            <div className="flex flex-wrap gap-1.5">
              {[me, ...others].map((p) => {
                const on = d.people.includes(p)
                return (
                  <button
                    key={p}
                    aria-pressed={on}
                    disabled={p === me}
                    onClick={() => setD({ ...d, people: on ? d.people.filter((x) => x !== p) : [...d.people, p] })}
                    className={`rounded-full px-3 py-1.5 text-xs font-bold ${on ? 'bg-ink text-cream' : 'bg-stone-100'}`}
                  >
                    {p === me ? 'Tú' : ATHLETE_NAME[p]}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">Cómo se gana</span>
          <div className="grid grid-cols-3 gap-1.5">
            {MODES.map((x) => (
              <button
                key={x.v}
                aria-pressed={d.mode === x.v}
                onClick={() => setD({ ...d, mode: x.v, target: x.v === 'versus' ? null : (d.target ?? 10) })}
                className={`rounded-xl px-1 py-2 text-xs font-bold ${d.mode === x.v ? 'bg-ink text-cream' : 'bg-stone-100'}`}
              >
                {x.label}
              </button>
            ))}
          </div>
          <span className="mt-1 block text-[11px] text-muted">{MODES.find((x) => x.v === d.mode)!.hint}</span>
        </div>
        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">Qué se cuenta</span>
          <div className="flex flex-wrap gap-1.5">
            {METRICS.map((m) => (
              <button key={m} aria-pressed={d.metric === m} onClick={() => setD({ ...d, metric: m })} className={`rounded-full px-3 py-1.5 text-xs font-bold ${d.metric === m ? 'bg-ink text-cream' : 'bg-stone-100'}`}>
                {METRIC_TEXT[m].emoji} {METRIC_TEXT[m].label}
              </button>
            ))}
          </div>
        </div>
        {needsTarget && (
          <label className="block text-xs font-semibold text-muted">
            Meta ({METRIC_TEXT[d.metric].unit(2)}){d.mode === 'together' ? ' entre los dos' : ' de cada uno'}
            <input
              inputMode="decimal"
              value={d.target ?? ''}
              onChange={(e) => {
                const n = Number(e.target.value.replace(',', '.'))
                setD({ ...d, target: Number.isFinite(n) && n > 0 ? n : null })
              }}
              className={field}
            />
          </label>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs font-semibold text-muted">
            Desde
            <input type="date" value={d.from} onChange={(e) => e.target.value && setD({ ...d, from: e.target.value })} className={field} />
          </label>
          <label className="text-xs font-semibold text-muted">
            Hasta
            <input type="date" value={d.to} min={d.from} onChange={(e) => e.target.value && setD({ ...d, to: e.target.value })} className={field} />
          </label>
        </div>
        <label className="block text-xs font-semibold text-muted">
          Premio o castigo (opcional)
          <input value={d.prize} onChange={(e) => setD({ ...d, prize: e.target.value })} maxLength={120} placeholder="Quien pierda hace la cena 🍝" className={field} />
        </label>
      </div>
    </BottomSheet>
  )
}

function Ranking({ workouts, people, from, to }: { workouts: ChallengeWorkout[]; people: PersonId[]; from: string; to: string }) {
  const rows = ranking(workouts, people, from, to)
  return (
    <div className="space-y-4">
      {rows.map(({ metric, rows }) => {
        const max = Math.max(1, ...rows.map((r) => r.value))
        const top = rows[0]
        const tie = rows.length > 1 && rows[1].value === top.value
        return (
          <div key={metric}>
            <p className="mb-1.5 flex justify-between text-sm font-bold">
              <span>
                {METRIC_TEXT[metric].emoji} {METRIC_TEXT[metric].label}
              </span>
              <span className="text-xs font-semibold text-muted">{top.value === 0 ? 'Aún nada' : tie ? 'Empate' : `🥇 ${NAMES[top.who]}`}</span>
            </p>
            <div className="space-y-1.5">
              {rows.map((r) => (
                <div key={r.who} className="flex items-center gap-2">
                  <span className="w-11 shrink-0 text-xs font-bold">{NAMES[r.who]}</span>
                  <div className="h-3 min-w-0 flex-1 overflow-hidden rounded-full bg-stone-100">
                    <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: color(r.who as PersonId) }} />
                  </div>
                  <span className="tabular w-14 shrink-0 text-right text-xs font-bold">{num(r.value)}</span>
                </div>
              ))}
            </div>
          </div>
        )
      })}
      <p className="text-xs text-muted">Desde el día 1 del mes hasta hoy.</p>
    </div>
  )
}
