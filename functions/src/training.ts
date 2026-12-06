// Plan de entreno de cada uno: qué días va al gimnasio, cuántos quiere por semana y qué rutinas va
// alternando (Día 1, Día 2…). De aquí salen «hoy toca», los días en la Agenda, la racha y los avisos.
// Puro y testeado (tests/training.test.ts).
// ⚠️ Copia exacta en functions/src/training.ts (avisos). Un test comprueba que son iguales.

export type Who = 'nita' | 'kitos' | 'maria'
export const WHO: Who[] = ['nita', 'kitos', 'maria']

export interface TrainingPlan {
  /** Días de la semana que suele ir (0 = domingo). */
  days: number[]
  /** Entrenos por semana que se propone (0 = sin objetivo). */
  goal: number
  /** Rutinas que va alternando, en orden (ids). Vacío = las de «Día…» (o todas las que no tienen día fijo). */
  rotation: string[]
  /** Avisos: la víspera («mañana toca»), en el resumen de la mañana y el resumen del domingo. */
  remind: boolean
  /** Semana de descarga (más suave) cada N semanas: 0 = nunca. La última semana de cada bloque. */
  deloadEvery: number
  /** Lunes desde el que se cuentan los bloques. */
  deloadFrom: string | null
  /** Lunes de una semana de descarga puesta a mano («esta semana, suave»). */
  deloadWeek: string | null
}
export const DEFAULT_PLAN: TrainingPlan = { days: [], goal: 2, rotation: [], remind: true, deloadEvery: 0, deloadFrom: null, deloadWeek: null }

export interface RoutineLite {
  id: string
  owner: Who
  name: string
  /** Días fijos de esa rutina (si los tiene, ese día toca esa, aparte de la rotación). */
  days: number[]
}
export interface WorkoutLite {
  owner: Who
  date: string
  routineId: string | null
}
export interface Session {
  date: string
  routine: RoutineLite | null
}

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const addDays = (s: string, n: number) => {
  const d = parse(s)
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n))
}
const dow = (s: string) => parse(s).getDay()
const byName = (a: RoutineLite, b: RoutineLite) => a.name.localeCompare(b.name, 'es', { numeric: true })

export function parsePlan(x: unknown): TrainingPlan {
  const o = (x ?? {}) as Record<string, unknown>
  const days = Array.isArray(o.days) ? [...new Set(o.days.filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6))].sort() : []
  const goal = typeof o.goal === 'number' && o.goal >= 0 && o.goal <= 7 ? Math.round(o.goal) : DEFAULT_PLAN.goal
  const rotation = Array.isArray(o.rotation) ? o.rotation.filter((r): r is string => typeof r === 'string') : []
  const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null)
  const deloadEvery = typeof o.deloadEvery === 'number' && o.deloadEvery >= 2 && o.deloadEvery <= 12 ? Math.round(o.deloadEvery) : 0
  return { days, goal, rotation, remind: o.remind !== false, deloadEvery, deloadFrom: date(o.deloadFrom), deloadWeek: date(o.deloadWeek) }
}

/** ¿La semana de `date` es de descarga? (puesta a mano, o la última de cada bloque de `deloadEvery` semanas). */
export function isDeloadWeek(plan: TrainingPlan | null, date: string): boolean {
  if (!plan) return false
  const mon = mondayOf(date)
  if (plan.deloadWeek === mon) return true
  if (!plan.deloadEvery || !plan.deloadFrom) return false
  const from = mondayOf(plan.deloadFrom)
  if (mon < from) return false
  const weeks = Math.round((parse(mon).getTime() - parse(from).getTime()) / (7 * 86_400_000))
  return weeks % plan.deloadEvery === plan.deloadEvery - 1
}

/** La próxima semana de descarga desde la de `date` (incluida), como lunes; null si no hay. */
export function nextDeload(plan: TrainingPlan | null, date: string): string | null {
  if (!plan) return null
  for (let i = 0, d = mondayOf(date); i < 26; i++, d = addDays(d, 7)) if (isDeloadWeek(plan, d)) return d
  return null
}

/** «Esta semana, descarga»: la pone a mano y los bloques vuelven a contar desde la siguiente. */
export function deloadNow(plan: TrainingPlan, date: string): TrainingPlan {
  const mon = mondayOf(date)
  return { ...plan, deloadWeek: mon, deloadFrom: plan.deloadEvery ? addDays(mon, 7) : plan.deloadFrom }
}

/** Las rutinas que va alternando, en orden. */
export function rotationOf(plan: TrainingPlan, routines: RoutineLite[], owner: Who): RoutineLite[] {
  const mine = routines.filter((r) => r.owner === owner)
  const chosen = plan.rotation.map((id) => mine.find((r) => r.id === id)).filter((r): r is RoutineLite => !!r)
  if (chosen.length) return chosen
  const free = mine.filter((r) => !r.days.length).sort(byName)
  const dias = free.filter((r) => /^d[ií]a\b/i.test(r.name.trim()))
  return dias.length ? dias : free
}

/** La que toca después de la última hecha de la rotación (antes de `before`, si se da). */
export function nextInRotation(rot: RoutineLite[], workouts: WorkoutLite[], owner: Who, before?: string): RoutineLite | null {
  if (!rot.length) return null
  const ids = rot.map((r) => r.id)
  const last = workouts
    .filter((w) => w.owner === owner && w.routineId && ids.includes(w.routineId) && (!before || w.date < before))
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  return last ? rot[(ids.indexOf(last.routineId!) + 1) % rot.length] : rot[0]
}

/**
 * Días de gimnasio previstos entre `from` y `to` (desde hoy: lo pasado ya está en el historial).
 * Un día es de gimnasio si es de los del plan o si alguna rutina tiene ese día fijo. Hoy no cuenta si ya entrenó.
 */
export function plannedSessions(plan: TrainingPlan, routines: RoutineLite[], workouts: WorkoutLite[], owner: Who, from: string, to: string, today: string): Session[] {
  const mine = routines.filter((r) => r.owner === owner)
  const rot = rotationOf(plan, routines, owner)
  const trainedToday = workouts.some((w) => w.owner === owner && w.date === today)
  let next = nextInRotation(rot, workouts, owner)
  const out: Session[] = []
  const start = from > today ? from : today
  for (let d = start, i = 0; d <= to && i < 400; d = addDays(d, 1), i++) {
    if (d === today && trainedToday) continue
    const fixed = mine.filter((r) => r.days.includes(dow(d))).sort(byName)[0]
    if (fixed) {
      out.push({ date: d, routine: fixed })
      continue
    }
    if (!plan.days.includes(dow(d))) continue
    out.push({ date: d, routine: next })
    if (next && rot.length) next = rot[(rot.indexOf(next) + 1) % rot.length]
  }
  return out
}

/** Lo que toca hoy (null si hoy no es día de gimnasio o ya entrenó). */
export function sessionToday(plan: TrainingPlan, routines: RoutineLite[], workouts: WorkoutLite[], owner: Who, today: string): Session | null {
  return plannedSessions(plan, routines, workouts, owner, today, today, today)[0] ?? null
}

/**
 * Recuperar: hoy no es día de gimnasio, pero con los días que quedan del plan esta semana no llega al
 * objetivo (p. ej. faltó el martes y es sábado). Propone la que toca de la rotación (null si no hace falta).
 */
export function catchUp(plan: TrainingPlan | null, routines: RoutineLite[], workouts: WorkoutLite[], owner: Who, today: string): { routine: RoutineLite | null; missing: number } | null {
  if (!plan || plan.goal <= 0) return null
  if (workouts.some((w) => w.owner === owner && w.date === today)) return null
  if (sessionToday(plan, routines, workouts, owner, today)) return null
  const missing = plan.goal - weekCount(workouts, owner, today)
  if (missing <= 0) return null
  const sunday = addDays(mondayOf(today), 6)
  const left = plannedSessions(plan, routines, workouts, owner, addDays(today, 1), sunday, today).length
  if (left >= missing) return null
  return { routine: nextInRotation(rotationOf(plan, routines, owner), workouts, owner), missing }
}

export function mondayOf(date: string): string {
  return addDays(date, -((dow(date) + 6) % 7))
}

/** Días distintos con entreno en la semana de `date`. */
export function weekCount(workouts: WorkoutLite[], owner: Who, date: string): number {
  const mon = mondayOf(date)
  const sun = addDays(mon, 6)
  return new Set(workouts.filter((w) => w.owner === owner && w.date >= mon && w.date <= sun).map((w) => w.date)).size
}

/**
 * Semanas seguidas cumpliendo el objetivo (o, sin objetivo, entrenando al menos un día).
 * La semana en curso suma si ya se ha cumplido; si no, no rompe la racha (aún hay tiempo).
 */
export function goalStreak(workouts: WorkoutLite[], owner: Who, today: string, goal: number): number {
  const need = Math.max(1, goal)
  let mon = mondayOf(today)
  let n = 0
  if (weekCount(workouts, owner, mon) >= need) n++
  for (let i = 0; i < 520; i++) {
    mon = addDays(mon, -7)
    if (weekCount(workouts, owner, mon) >= need) n++
    else break
  }
  return n
}

export interface TrainingPush {
  to: Who
  title: string
  body: string
  tag: string
}

const NAMES: Record<Who, string> = { nita: 'Nita', kitos: 'Kitos', maria: 'María' }
const entrenos = (n: number) => `${n} ${n === 1 ? 'entreno' : 'entrenos'}`

/** Línea para el resumen de la mañana: «🏋️ Hoy toca gimnasio: Día 1 · Piernas». */
export function todayLine(plan: TrainingPlan | null, routines: RoutineLite[], workouts: WorkoutLite[], owner: Who, today: string): string | null {
  if (!plan || !plan.remind) return null
  const s = sessionToday(plan, routines, workouts, owner, today)
  return s ? `🏋️ Hoy toca gimnasio${s.routine ? `: ${s.routine.name}` : ''}${isDeloadWeek(plan, today) ? ' (descarga: suave 🌿)' : ''}` : null
}

/**
 * Avisos de las 20:00: si mañana toca gimnasio, «Mañana toca…»; los domingos, cómo ha ido la semana.
 * Solo a quien tiene plan con avisos.
 */
export function trainingPushes(plans: Partial<Record<Who, TrainingPlan | null>>, routines: RoutineLite[], workouts: WorkoutLite[], now: Date): TrainingPush[] {
  const today = ymd(now)
  const tomorrow = addDays(today, 1)
  const out: TrainingPush[] = []
  for (const who of WHO) {
    const plan = plans[who] ?? null
    if (!plan || !plan.remind) continue
    const done = weekCount(workouts, who, today)
    if (now.getDay() === 0 && (plan.goal > 0 || done > 0)) {
      const streak = goalStreak(workouts, who, today, plan.goal)
      const met = plan.goal > 0 && done >= plan.goal
      const title = plan.goal > 0 ? `🏋️ Tu semana: ${done} de ${plan.goal} ${met ? '✅' : ''}`.trim() : `🏋️ Tu semana: ${entrenos(done)}`
      const body = met
        ? streak > 1
          ? `🔥 ${streak} semanas seguidas cumpliendo. ¡Sigue así, ${NAMES[who]}!`
          : `¡Objetivo cumplido, ${NAMES[who]}! 💪`
        : done > 0
          ? 'La semana que viene, a por ello 💪'
          : 'Esta semana no ha habido gimnasio. ¡La que viene sí! 💪'
      const next = isDeloadWeek(plan, tomorrow) ? '\n🌿 La semana que viene es de descarga: mismos ejercicios, más suave.' : ''
      out.push({ to: who, title, body: body + next, tag: 'training-week' })
    }
    // Mañana empieza otra semana: no se mezcla con el resumen.
    const s = sessionToday(plan, routines, workouts, who, tomorrow)
    if (s) {
      const left = now.getDay() === 0 ? '' : plan.goal > 0 ? ` · llevas ${done} de ${plan.goal} esta semana` : ''
      const soft = isDeloadWeek(plan, tomorrow) ? '\n🌿 Semana de descarga: hoy suave' : ''
      out.push({ to: who, title: '🏋️ Mañana toca gimnasio', body: `${s.routine ? s.routine.name : 'Tu entreno'}${left}${soft}`, tag: 'training-tomorrow' })
    }
  }
  return out
}
