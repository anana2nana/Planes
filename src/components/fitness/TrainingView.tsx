import { useEffect, useMemo, useState } from 'react'
import { saveRoutine, saveTrainingPlan, useRoutines, useTrainingPlans, useWorkouts } from '../../hooks/useFitness'
import { DEFAULT_PLAN, catchUp, deloadNow, goalStreak, isDeloadWeek, mondayOf, nextDeload, plannedSessions, rotationOf, weekCount, type TrainingPlan } from '../../lib/training'
import { useSheetState } from '../../hooks/useSheetState'
import {
  DAY_SHORT,
  GROUPS,
  GROUP_ORDER,
  TEMPLATES,
  WEEK_ORDER,
  groupsThisWeek,
  isRecord,
  todayGym,
  routineGroups,
  startFromRoutine,
  weekDates,
  ymd,
  type Routine,
} from '../../lib/fitness'
import { ATHLETES, athleteColor, type Athlete as PersonId, type Workout } from '../../lib/fitness'
import { ATHLETE_META as PEOPLE, AthleteAvatar } from './athletes'
import { BottomSheet } from '../BottomSheet'
import { PlusIcon } from '../Icons'
import { ChallengesSection } from './Challenges'
import { ExerciseLibrary } from './ExercisePicker'
import { ImportView } from './ImportView'
import { ProgressView } from './ProgressView'
import { monthSummary } from '../../lib/progress'
import { RoutineEditor, emptyRoutine, type RoutineDraft } from './RoutineEditor'
import { WorkoutDetail } from './WorkoutDetail'
import { WorkoutLogger, readLive, type WorkoutDraft } from './WorkoutLogger'

const dayFmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const addDaysStr = (s: string, n: number) => {
  const d = parse(s)
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n))
}
const longDay = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
const card = 'rounded-3xl bg-surface p-4 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]'
const daysText = (days: number[]) =>
  days.length
    ? WEEK_ORDER.filter((d) => days.includes(d))
        .map((d) => DAY_SHORT[d])
        .join(' · ')
    : 'Sin día fijo'

/** Entrenos: la semana, lo que toca hoy, rutinas, progreso por ejercicio e historial. */
export function TrainingView({ me, onError }: { me: PersonId; onError: (m: string) => void }) {
  const [whose, setWhose] = useState<PersonId>(me)
  const { routines: allRoutines } = useRoutines()
  const { workouts: all, loading } = useWorkouts()
  const [logger, setLogger] = useState<{
    initial: WorkoutDraft
    startedAt: number | null
  } | null>(null)
  const [sheet, openSheet, closeSheet] = useSheetState<{ type: 'start'; date?: string } | { type: 'routine'; draft: RoutineDraft } | { type: 'plan' }>()
  const [live, setLive] = useState(() => readLive(me))
  const [library, setLibrary] = useState(false)
  const [showTemplates, setShowTemplates] = useState(false)
  const [progress, setProgress] = useState(false)
  const [importing, setImporting] = useState(false)
  const [weekOffset, setWeekOffset] = useState(0)
  const [pastDate, setPastDate] = useState<string | null>(null)
  const [detail, setDetail] = useState<{ w: Workout; saved?: boolean } | null>(null)
  useEffect(() => {
    if (sheet?.type !== 'start') setPastDate(null)
  }, [sheet])
  const today = ymd(new Date())
  const isMe = whose === me
  // Los tres siempre (Nita quiere ver a María aunque aún no haya apuntado nada).
  const people = [me, ...ATHLETES.filter((p) => p !== me)]
  const routines = allRoutines.filter((r) => r.owner === whose)
  const workouts = all.filter((w) => w.owner === whose)
  const plans = useTrainingPlans()
  const plan = plans[whose]
  const gymToday = todayGym(allRoutines, all, whose, today, plan)
  const todayRoutine = gymToday?.routine ?? null
  // La semana que se mira (‹ › para ver las anteriores).
  const weekRef = addDaysStr(today, 7 * weekOffset)
  const week = weekDates(weekRef)
  const groups = groupsThisWeek(workouts, weekRef)
  const goal = plan?.goal ?? 0
  const st = { thisWeek: weekCount(all, whose, weekRef), weeks: goalStreak(all, whose, today, goal) }
  const recover = isMe && !live ? catchUp(plan, allRoutines, all, whose, today) : null
  const recoverRoutine = recover?.routine ? (allRoutines.find((r) => r.id === recover.routine!.id) ?? null) : null
  const upcoming = plannedSessions(plan ?? { ...DEFAULT_PLAN, days: [] }, allRoutines, all, whose, today, addDaysStr(today, 13), today)
  const plannedDays = new Set(upcoming.map((u) => u.date))
  const deload = isDeloadWeek(plan, today)
  // «Juntos»: ese día también entrenó otro de los tres.
  const partnerDays = new Set(all.filter((w) => w.owner !== whose).map((w) => w.date))
  const monthRecords = useMemo(() => monthSummary(workouts, today.slice(0, 7)).records.length, [workouts, today])

  /** Empezar hoy (en directo, con cronómetro) o apuntar uno de otro día (series ya marcadas: quita lo que no hiciste). */
  const start = (r: Routine | null, date = today) => {
    const past = date !== today
    const open = () => {
      const w = startFromRoutine(
        r,
        me,
        date,
        all.filter((x) => x.owner === me && x.date < date),
        isDeloadWeek(plans[me], date),
      )
      setLogger({
        initial: past ? { ...w, entries: w.entries.map((e) => ({ ...e, sets: e.sets.map((x) => ({ ...x, done: true })) })) } : w,
        startedAt: past ? null : Date.now(),
      })
    }
    // Desde la hoja: primero se cierra (vuelve atrás en el historial) y luego se abre el entreno encima.
    if (history.state?.sheet) {
      window.addEventListener('popstate', () => setTimeout(open, 0), {
        once: true,
      })
      closeSheet()
    } else open()
  }
  const resume = () => live && setLogger({ initial: live.workout, startedAt: live.startedAt })
  const openWorkout = (w: Workout) => (w.owner === me ? setLogger({ initial: w, startedAt: null }) : setDetail({ w }))
  // Lo último de los otros (para ver qué han hecho sin cambiar de pestaña).
  const othersRecent = all.filter((w) => w.owner !== me && w.date >= addDaysStr(today, -14)).slice(0, 5)

  return (
    <div className="space-y-5">
      <div className={`grid gap-1 rounded-2xl bg-stone-100 p-1 ${people.length === 3 ? 'grid-cols-3' : 'grid-cols-2'}`} role="tablist" aria-label="De quién">
        {people.map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={whose === p}
            onClick={() => setWhose(p)}
            className={`flex h-10 items-center justify-center gap-2 rounded-xl text-sm font-bold ${whose === p ? 'bg-surface shadow-sm' : 'text-muted'}`}
          >
            <AthleteAvatar who={p} /> {p === me ? 'Los míos' : people.length === 3 ? PEOPLE[p].name : `Los de ${PEOPLE[p].name}`}
          </button>
        ))}
      </div>

      {isMe && live && !logger && (
        <button onClick={resume} className="flex w-full items-center gap-3 rounded-3xl bg-amber-50 p-4 text-left active:scale-[0.99]">
          <span className="text-3xl" aria-hidden>
            ⏸️
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold text-amber-800">Tienes un entreno a medias</span>
            <span className="block truncate text-sm text-amber-800/80">{live.workout.name} · toca para seguir</span>
          </span>
        </button>
      )}

      {/* Esta semana */}
      <section className={card}>
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="flex items-center gap-1 font-extrabold">
            <button onClick={() => setWeekOffset(weekOffset - 1)} aria-label="Semana anterior" className="tap grid size-7 place-items-center rounded-full bg-stone-100 text-sm">
              ‹
            </button>
            <span className="px-1">{weekOffset === 0 ? 'Esta semana' : weekOffset === -1 ? 'La semana pasada' : `Semana del ${dayFmt.format(parse(week[0])).replace(/^\S+ /, '')}`}</span>
            {weekOffset < 0 && (
              <button onClick={() => setWeekOffset(weekOffset + 1)} aria-label="Semana siguiente" className="tap grid size-7 place-items-center rounded-full bg-stone-100 text-sm">
                ›
              </button>
            )}
          </h3>
          <span className="text-xs font-semibold text-muted">
            {goal > 0 ? `${st.thisWeek} de ${goal}${st.thisWeek >= goal ? ' ✅' : ''}` : `${st.thisWeek} ${st.thisWeek === 1 ? 'día' : 'días'}`}
            {weekOffset === 0 && st.weeks > 1 && ` · 🔥 ${st.weeks} semanas seguidas`}
          </span>
        </div>
        {deload && weekOffset === 0 && <p className="mt-1 text-xs font-semibold text-emerald-700">🌿 Semana de descarga: mismos ejercicios, más suave</p>}
        {isMe && weekOffset === 0 && <p className="mt-1 text-[11px] text-muted">Toca un día para apuntar lo que hiciste (o ver lo que apuntaste).</p>}
        <div className="mt-3 grid grid-cols-7 gap-1 text-center">
          {week.map((d) => {
            const ws = workouts.filter((w) => w.date === d)
            const gs = [...new Set(ws.flatMap((w) => w.entries.map((e) => e.group)))]
            const together = ws.length > 0 && (partnerDays.has(d) || ws.some((w) => w.with))
            return (
              <button
                key={d}
                disabled={d > today || (!isMe && !ws.length)}
                onClick={() => (ws.length ? openWorkout(ws[0]) : openSheet({ type: 'start', date: d }))}
                aria-label={`${dayFmt.format(parse(d))}: ${ws.length ? 'ver el entreno' : 'apuntar un entreno'}`}
                className="relative flex flex-col items-center gap-1 active:scale-95 disabled:active:scale-100"
              >
                {together && (
                  <span className="absolute -right-0.5 bottom-0 text-[11px]" title="Juntos" aria-label="Juntos">
                    👫
                  </span>
                )}
                <span className={`text-[10px] font-bold ${d === today ? 'text-ink' : 'text-muted'}`}>{DAY_SHORT[parse(d).getDay()]}</span>
                <span
                  className={`grid size-9 place-items-center rounded-full text-base ${ws.length ? `${PEOPLE[whose].solid} text-white` : plannedDays.has(d) ? 'border-2 border-dashed border-stone-300 text-sm opacity-80' : d === today ? 'ring-2 ring-stone-300' : 'bg-stone-100'}`}
                  title={ws.length ? ws.map((w) => w.name).join(', ') : plannedDays.has(d) ? 'Toca gimnasio' : undefined}
                >
                  {ws.length ? (GROUPS[gs[0]]?.emoji ?? '✓') : plannedDays.has(d) ? '🏋️' : ''}
                </span>
              </button>
            )
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {GROUP_ORDER.filter((g) => g !== 'otro').map((g) => {
            const n = groups.get(g) ?? 0
            return (
              <span key={g} className={`rounded-full px-2.5 py-1 text-xs font-semibold ${n ? `${PEOPLE[whose].soft} text-ink` : 'bg-stone-100 text-muted opacity-60'}`}>
                {GROUPS[g].emoji} {GROUPS[g].label}
                {n > 1 && ` ×${n}`}
              </span>
            )
          })}
        </div>
      </section>

      {/* Plan */}
      <PlanCard plan={plan} isMe={isMe} name={PEOPLE[whose].name} upcoming={upcoming.filter((u) => u.date > today || !isMe).slice(0, 3)} today={today} onEdit={() => openSheet({ type: 'plan' })} />

      {/* Hoy */}
      {isMe && !live && (
        <div className="space-y-2">
          {gymToday && (
            <button
              onClick={() => start(todayRoutine)}
              className="flex w-full items-center gap-3 rounded-3xl bg-gradient-to-br from-violet-500 to-fuchsia-500 p-4 text-left text-white shadow-lg active:scale-[0.99]"
            >
              <span className="text-3xl" aria-hidden>
                {todayRoutine ? GROUPS[routineGroups(todayRoutine)[0] ?? 'otro'].emoji : '🏋️'}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold uppercase tracking-wider opacity-90">Hoy toca</span>
                <span className="block truncate text-lg font-extrabold">{todayRoutine?.name ?? 'Gimnasio'}</span>
                {deload && <span className="block text-xs font-semibold opacity-90">🌿 Descarga: 60 % del peso y una serie menos</span>}
              </span>
              <span className="rounded-full bg-white/25 px-3.5 py-2 text-sm font-bold">Empezar</span>
            </button>
          )}
          {recover && (
            <button
              onClick={() => start(recoverRoutine)}
              className="flex w-full items-center gap-3 rounded-3xl bg-amber-50 p-4 text-left active:scale-[0.99]"
            >
              <span className="text-3xl" aria-hidden>
                🔄
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-bold uppercase tracking-wider text-amber-800/80">¿Recuperas hoy?</span>
                <span className="block truncate text-lg font-extrabold text-amber-900">{recoverRoutine?.name ?? 'Gimnasio'}</span>
                <span className="block text-xs text-amber-800">
                  Te {recover.missing === 1 ? 'falta 1 día' : `faltan ${recover.missing} días`} para tu objetivo y esta semana ya no te toca más
                </span>
              </span>
              <span className="rounded-full bg-amber-800 px-3.5 py-2 text-sm font-bold text-white">Empezar</span>
            </button>
          )}
          <button
            onClick={() => openSheet({ type: 'start' })}
            className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 font-bold active:scale-[0.99] ${gymToday || recover ? 'bg-surface shadow-sm' : 'bg-ink text-cream'}`}
          >
            ▶ {gymToday || recover ? 'Otro entreno' : 'Empezar entreno'}
          </button>
        </div>
      )}

      {/* Rutinas */}
      <section className="space-y-2">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted">Rutinas</h2>
          {isMe && (
            <button onClick={() => openSheet({ type: 'routine', draft: emptyRoutine(me) })} className="tap flex items-center gap-1 text-xs font-bold text-both">
              <PlusIcon className="size-3.5" /> Nueva
            </button>
          )}
        </div>
        {routines.length === 0 ? (
          isMe ? (
            <Templates me={me} onError={onError} />
          ) : (
            <p className="px-1 text-sm text-muted">{PEOPLE[whose].name} aún no tiene rutinas.</p>
          )
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {routines.map((r) => (
              <button key={r.id} disabled={!isMe} onClick={() => openSheet({ type: 'routine', draft: r })} className={`${card} p-3.5 text-left active:scale-[0.98] disabled:active:scale-100`}>
                <span className="block text-lg" aria-hidden>
                  {routineGroups(r)
                    .slice(0, 3)
                    .map((g) => GROUPS[g].emoji)
                    .join('')}
                </span>
                <span className="mt-1 block truncate font-extrabold">{r.name}</span>
                <span className="block text-xs text-muted">
                  {daysText(r.days)} · {r.exercises.length} ej.
                </span>
              </button>
            ))}
          </div>
        )}
        {isMe &&
          routines.length > 0 &&
          (showTemplates ? (
            <Templates me={me} onError={onError} onDone={() => setShowTemplates(false)} />
          ) : (
            <button onClick={() => setShowTemplates(true)} className="w-full py-1 text-center text-xs font-bold text-both">
              📋 Añadir desde una plantilla
            </button>
          ))}
        {isMe && (
          <button onClick={() => setImporting(true)} className="w-full py-1 text-center text-xs font-bold text-both">
            📥 Importar rutina e historial (de ChatGPT u otra app)
          </button>
        )}
        <button onClick={() => setLibrary(true)} className={`${card} flex w-full items-center gap-3 p-3.5 text-left active:scale-[0.99]`}>
          <span className="text-2xl" aria-hidden>
            📚
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold">Ejercicios</span>
            <span className="block text-xs text-muted">Con fotos, por músculo y por máquina · favoritos y los vuestros</span>
          </span>
        </button>
      </section>

      <button onClick={() => setProgress(true)} className={`${card} flex w-full items-center gap-3 text-left active:scale-[0.99]`}>
        <span className="text-2xl" aria-hidden>
          📈
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">{isMe ? 'Tu progreso' : `El progreso de ${PEOPLE[whose].name}`}</span>
          <span className="block text-xs text-muted">
            {monthRecords > 0 ? `🏆 ${monthRecords} ${monthRecords === 1 ? 'récord' : 'récords'} este mes · ` : ''}Gráficas por ejercicio, músculos, récords, tu mes y cardio
          </span>
        </span>
      </button>

      {isMe && othersRecent.length > 0 && (
        <section className="space-y-2">
          <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-muted">👀 Lo último de los demás</h2>
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-3xl bg-surface shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]">
            {othersRecent.map((w) => (
              <li key={w.id}>
                <button onClick={() => setDetail({ w })} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-stone-50">
                  <AthleteAvatar who={w.owner} className="size-8 shrink-0 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">
                      {PEOPLE[w.owner].name} · {w.name}
                      {w.entries.some((e) => isRecord(all.filter((x) => x.owner === w.owner), w, e)) && ' 🏆'}
                    </span>
                    <span className="block truncate text-xs capitalize text-muted">
                      {dayFmt.format(parse(w.date))} · {[...new Set(w.entries.map((e) => GROUPS[e.group].emoji))].join('')} {w.entries.length} {w.entries.length === 1 ? 'ejercicio' : 'ejercicios'}
                      {w.duration ? ` · ${w.duration} min` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ChallengesSection me={me} workouts={all} onError={onError} />

      {/* Historial */}
      <section className="space-y-2">
        <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-muted">Historial</h2>
        {loading ? (
          <div className="h-24 animate-pulse rounded-3xl bg-surface/70" />
        ) : workouts.length === 0 ? (
          <p className="px-1 text-sm text-muted">{isMe ? 'Aquí saldrán tus entrenos. ¡El primero cuenta doble! 💪' : `${PEOPLE[whose].name} aún no ha apuntado entrenos.`}</p>
        ) : (
          <ul className="divide-y divide-stone-100 overflow-hidden rounded-3xl bg-surface shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]">
            {workouts.slice(0, 20).map((w) => (
              <li key={w.id}>
                <button onClick={() => openWorkout(w)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-stone-50">
                  <span className="w-16 shrink-0 text-xs font-bold capitalize text-muted">{dayFmt.format(parse(w.date))}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">
                      {w.name}
                      {w.entries.some((e) => isRecord(workouts, w, e)) && ' 🏆'}
                      {w.deload && ' 🌿'}
                      {w.with && ' 👫'}
                    </span>
                    <span className="block truncate text-xs text-muted">
                      {[...new Set(w.entries.map((e) => GROUPS[e.group].emoji))].join('')} {w.entries.length} {w.entries.length === 1 ? 'ejercicio' : 'ejercicios'}
                      {w.duration ? ` · ${w.duration} min` : ''}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {sheet?.type === 'start' && (
        <BottomSheet open onClose={closeSheet} title={(pastDate ?? sheet.date ?? today) === today ? '¿Qué entrenas?' : `¿Qué entrenaste el ${longDay.format(parse(pastDate ?? sheet.date!))}?`}>
          <div className="space-y-2">
            <label className="flex items-center justify-between gap-2 rounded-2xl bg-stone-50 px-3 py-2 text-sm font-semibold text-muted">
              📅 Día
              <input
                type="date"
                value={pastDate ?? sheet.date ?? today}
                max={today}
                onChange={(e) => e.target.value && setPastDate(e.target.value)}
                aria-label="Día del entreno"
                className="h-9 rounded-lg border border-stone-200 bg-surface px-2 font-bold text-ink"
              />
            </label>
            {(pastDate ?? sheet.date ?? today) !== today && (
              <p className="px-1 text-xs text-muted">Se apunta con las series ya marcadas y los kilos de la vez anterior: cambia lo que no cuadre y quita lo que no hiciste.</p>
            )}
            {routines.map((r) => (
              <button key={r.id} onClick={() => start(r, pastDate ?? sheet.date ?? today)} className="flex w-full items-center gap-3 rounded-2xl bg-stone-50 p-3 text-left active:scale-[0.99]">
                <span className="text-xl" aria-hidden>
                  {routineGroups(r)
                    .slice(0, 2)
                    .map((g) => GROUPS[g].emoji)
                    .join('')}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-bold">{r.name}</span>
                  <span className="block truncate text-xs text-muted">{r.exercises.map((e) => e.name).join(', ')}</span>
                </span>
              </button>
            ))}
            <button onClick={() => start(null, pastDate ?? sheet.date ?? today)} className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-stone-200 p-3 text-left font-bold">
              <span className="text-xl" aria-hidden>
                ✨
              </span>
              Entreno libre (eliges sobre la marcha)
            </button>
          </div>
        </BottomSheet>
      )}
      {sheet?.type === 'plan' && <PlanSheet me={me} plan={plans[me]} routines={allRoutines} onClose={closeSheet} onError={onError} />}
      {sheet?.type === 'routine' && <RoutineEditor draft={sheet.draft} onClose={closeSheet} onError={onError} />}
      {progress && <ProgressView workouts={workouts} name={PEOPLE[whose].name} isMe={isMe} color={athleteColor(whose)} onClose={() => setProgress(false)} />}
      {importing && <ImportView me={me} plan={plans[me]} onClose={() => setImporting(false)} onError={onError} />}
      {library && <ExerciseLibrary me={me} onError={onError} onClose={() => setLibrary(false)} />}
      {logger && (
        <WorkoutLogger
          initial={logger.initial}
          startedAt={logger.startedAt}
          history={all}
          me={me}
          onClose={() => {
            setLogger(null)
            setLive(readLive(me))
          }}
          onFinished={(w) => setDetail({ w, saved: true })}
          onError={onError}
        />
      )}
      {detail && (
        <WorkoutDetail
          workout={all.find((w) => w.id === detail.w.id) ?? detail.w}
          history={all}
          saved={detail.saved}
          onEdit={detail.w.owner === me ? () => {
            const w = all.find((x) => x.id === detail.w.id) ?? detail.w
            window.addEventListener('popstate', () => setTimeout(() => setLogger({ initial: w, startedAt: null }), 0), { once: true })
            history.back()
          } : undefined}
          onClose={() => setDetail(null)}
          onError={onError}
        />
      )}
    </div>
  )
}

/** Plantillas para crear rutinas con un toque (sin rutinas salen solas; si no, con «Añadir desde una plantilla»). */
function Templates({ me, onError, onDone }: { me: PersonId; onError: (m: string) => void; onDone?: () => void }) {
  return (
    <div className={`${card} space-y-2`}>
      <p className="text-sm text-muted">Empieza con una plantilla (luego cambias lo que quieras) o crea la tuya con «+ Nueva».</p>
      {TEMPLATES.map((t) => (
        <button
          key={t.id}
          onClick={() => {
            for (const r of t.routines) saveRoutine({ ...r, owner: me }, onError)
            onError(`🏋️ ${t.routines.length} ${t.routines.length === 1 ? 'rutina creada' : 'rutinas creadas'}`)
            onDone?.()
          }}
          className="w-full rounded-2xl bg-stone-50 p-3 text-left active:scale-[0.99]"
        >
          <span className="block font-bold">{t.name}</span>
          <span className="block text-xs text-muted">
            {t.hint}: {t.routines.map((r) => r.name).join(' · ')}
          </span>
        </button>
      ))}
    </div>
  )
}


/** «🌿 Esta semana es de descarga» / «🌿 Próxima descarga: semana del 22 dic». */
function deloadText(plan: TrainingPlan, today: string): string | null {
  const next = nextDeload(plan, today)
  if (!next) return null
  return next === mondayOf(today) ? '🌿 Esta semana es de descarga (más suave)' : `🌿 Próxima descarga: semana del ${shortDay.format(parse(next))}`
}
const shortDay = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' })

const FULL_DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
const listText = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

/** El plan de cada uno: qué días, cuántos por semana y lo próximo que toca. */
function PlanCard({
  plan,
  isMe,
  name,
  upcoming,
  today,
  onEdit,
}: {
  plan: TrainingPlan | null
  isMe: boolean
  name: string
  upcoming: { date: string; routine: { name: string } | null }[]
  today: string
  onEdit: () => void
}) {
  if (!plan) {
    if (!isMe) return null
    return (
      <button onClick={onEdit} className={`${card} flex w-full items-center gap-3 text-left active:scale-[0.99]`}>
        <span className="text-2xl" aria-hidden>
          📅
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-extrabold">Ponte un plan</span>
          <span className="block text-xs text-muted">Qué días vas, cuántos por semana y te aviso de lo que toca</span>
        </span>
      </button>
    )
  }
  const days = WEEK_ORDER.filter((d) => plan.days.includes(d)).map((d) => FULL_DAYS[d])
  const tomorrow = addDaysStr(today, 1)
  return (
    <button onClick={isMe ? onEdit : undefined} disabled={!isMe} className={`${card} block w-full text-left active:scale-[0.99] disabled:active:scale-100`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="font-extrabold">📅 {isMe ? 'Tu plan' : `El plan de ${name}`}</span>
        {isMe && <span className="text-xs font-bold text-both">Cambiar</span>}
      </span>
      <span className="mt-0.5 block text-sm text-muted">
        {days.length ? `Los ${listText(days)}` : 'Sin días fijos'}
        {plan.goal > 0 && ` · ${plan.goal} ${plan.goal === 1 ? 'vez' : 'veces'} por semana`}
        {!plan.remind && ' · sin avisos'}
      </span>
      {deloadText(plan, today) && <span className="mt-0.5 block text-xs text-emerald-700">{deloadText(plan, today)}</span>}
      {upcoming.length > 0 && (
        <span className="mt-2 flex flex-wrap gap-1.5">
          {upcoming.map((u) => (
            <span key={u.date} className="rounded-full bg-stone-100 px-2.5 py-1 text-xs font-semibold">
              <span className="inline-block first-letter:uppercase">{u.date === today ? 'Hoy' : u.date === tomorrow ? 'Mañana' : dayFmt.format(parse(u.date))}</span>
              {u.routine && <span className="text-muted"> · {u.routine.name}</span>}
            </span>
          ))}
        </span>
      )}
    </button>
  )
}

/** Cambiar el plan: días, objetivo semanal, rutinas que se van alternando y avisos. */
function PlanSheet({ me, plan, routines, onClose, onError }: { me: PersonId; plan: TrainingPlan | null; routines: Routine[]; onClose: () => void; onError: (m: string) => void }) {
  const base = plan ?? DEFAULT_PLAN
  const mine = routines.filter((r) => r.owner === me).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }))
  const [p, setP] = useState<TrainingPlan>(() => ({ ...base, rotation: rotationOf(base, routines, me).map((r) => r.id) }))
  const today = ymd(new Date())
  const toggleDay = (d: number) => setP({ ...p, days: p.days.includes(d) ? p.days.filter((x) => x !== d) : [...p.days, d].sort() })
  const toggleRot = (id: string) => setP({ ...p, rotation: p.rotation.includes(id) ? p.rotation.filter((x) => x !== id) : [...p.rotation, id] })
  const save = () => {
    saveTrainingPlan(me, p, onError)
    onClose()
  }
  return (
    <BottomSheet
      open
      onClose={onClose}
      title="Tu plan de entreno"
      footer={
        <button onClick={save} className="h-13 w-full rounded-2xl bg-ink font-bold text-cream">
          Guardar plan
        </button>
      }
    >
      <div className="space-y-6">
        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">Qué días sueles ir</span>
          <div className="flex gap-1.5">
            {WEEK_ORDER.map((d) => {
              const on = p.days.includes(d)
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  aria-label={FULL_DAYS[d]}
                  onClick={() => toggleDay(d)}
                  className={`size-10 rounded-full text-sm font-bold ${on ? 'bg-ink text-cream' : 'bg-stone-100'}`}
                >
                  {DAY_SHORT[d]}
                </button>
              )
            })}
          </div>
          <span className="mt-1 block text-[11px] text-muted">Esos días salen en la Agenda y en «Hoy toca». Si un día no puedes, no pasa nada: la rutina pasa al siguiente.</span>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">Objetivo semanal</span>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setP({ ...p, goal: Math.max(0, p.goal - 1) })} aria-label="Menos" className="grid size-10 place-items-center rounded-full bg-stone-100 text-lg font-bold">
              −
            </button>
            <span className="min-w-0 flex-1 text-center font-extrabold" aria-live="polite">
              {p.goal === 0 ? 'Sin objetivo' : `${p.goal} ${p.goal === 1 ? 'día' : 'días'} por semana`}
            </span>
            <button type="button" onClick={() => setP({ ...p, goal: Math.min(7, p.goal + 1) })} aria-label="Más" className="grid size-10 place-items-center rounded-full bg-stone-100 text-lg font-bold">
              +
            </button>
          </div>
          <span className="mt-1 block text-[11px] text-muted">Las semanas que lo cumples suman a la racha 🔥</span>
        </div>

        {mine.length > 0 && (
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-muted">Rutinas que vas alternando (en este orden)</span>
            <div className="space-y-1.5">
              {mine.map((r) => {
                const i = p.rotation.indexOf(r.id)
                return (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={i >= 0}
                    onClick={() => toggleRot(r.id)}
                    className={`flex w-full items-center gap-3 rounded-2xl p-2.5 text-left ${i >= 0 ? 'bg-ink/5 ring-2 ring-ink' : 'bg-stone-50'}`}
                  >
                    <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-extrabold ${i >= 0 ? 'bg-ink text-cream' : 'bg-stone-200 text-muted'}`}>{i >= 0 ? i + 1 : ''}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{r.name}</span>
                      {r.days.length > 0 && <span className="block text-[11px] text-muted">Tiene día fijo: {daysText(r.days)}</span>}
                    </span>
                  </button>
                )
              })}
            </div>
            <span className="mt-1 block text-[11px] text-muted">Cada día de gimnasio toca la siguiente a la última que hiciste.</span>
          </div>
        )}

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">🌿 Semana de descarga</span>
          <div className="flex flex-wrap gap-1.5">
            {[0, 4, 5, 6, 8].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={p.deloadEvery === n}
                onClick={() => setP({ ...p, deloadEvery: n, deloadFrom: n ? (p.deloadFrom ?? mondayOf(today)) : p.deloadFrom })}
                className={`rounded-full px-3 py-1.5 text-xs font-bold ${p.deloadEvery === n ? 'bg-ink text-cream' : 'bg-stone-100'}`}
              >
                {n === 0 ? 'Nunca' : `Cada ${n} semanas`}
              </button>
            ))}
          </div>
          <span className="mt-1 block text-[11px] text-muted">
            Una semana más suave (60 % del peso y una serie menos) para recuperar y volver con más fuerza. La última semana de cada bloque.
            {deloadText(p, today) ? ` ${deloadText(p, today)}.` : ''}
          </span>
          {p.deloadWeek !== mondayOf(today) ? (
            <button type="button" onClick={() => setP(deloadNow(p, today))} className="mt-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
              🌿 Esta semana, suave
            </button>
          ) : (
            <button type="button" onClick={() => setP({ ...p, deloadWeek: null })} className="mt-2 rounded-full bg-stone-100 px-3 py-1.5 text-xs font-bold text-muted">
              Quitar la descarga de esta semana
            </button>
          )}
        </div>

        <label className="flex items-start gap-3 rounded-2xl bg-stone-50 p-3">
          <input type="checkbox" checked={p.remind} onChange={(e) => setP({ ...p, remind: e.target.checked })} className="mt-0.5 size-5 accent-[var(--color-both)]" />
          <span className="text-sm">
            <b className="block">Avisarme</b>
            <span className="text-muted">La tarde de antes («mañana toca…»), en el resumen de la mañana y los domingos cómo ha ido la semana.</span>
          </span>
        </label>
      </div>
    </BottomSheet>
  )
}
