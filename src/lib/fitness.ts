// Salud: entrenos por grupos musculares y peso corporal. Puro y testeado (tests/fitness.test.ts).

/** Quién entrena: la pareja y María (desde bbs). */
export type Athlete = 'nita' | 'kitos' | 'maria'
export const ATHLETES: Athlete[] = ['nita', 'kitos', 'maria']
export const ATHLETE_NAME: Record<Athlete, string> = { nita: 'Nita', kitos: 'Kitos', maria: 'María' }
/** Color de cada uno para gráficas y barras (María: ámbar, como en bbs). */
export const athleteColor = (a: Athlete) => (a === 'nita' ? 'var(--color-nita)' : a === 'kitos' ? 'var(--color-kitos)' : 'var(--color-amber-500)')
type PersonId = Athlete
import { exerciseKey, findExercise } from './exercises.ts'
import { DEFAULT_PLAN, sessionToday, type TrainingPlan } from './training.ts'

export type MuscleGroup = 'pecho' | 'espalda' | 'pierna' | 'gluteo' | 'hombro' | 'biceps' | 'triceps' | 'core' | 'cardio' | 'otro'

export const GROUPS: Record<MuscleGroup, { label: string; emoji: string }> = {
  pecho: { label: 'Pecho', emoji: '🏋️' },
  espalda: { label: 'Espalda', emoji: '🦅' },
  pierna: { label: 'Pierna', emoji: '🦵' },
  gluteo: { label: 'Glúteo', emoji: '🍑' },
  hombro: { label: 'Hombro', emoji: '🤷' },
  biceps: { label: 'Bíceps', emoji: '💪' },
  triceps: { label: 'Tríceps', emoji: '🦾' },
  core: { label: 'Core', emoji: '🧱' },
  cardio: { label: 'Cardio', emoji: '🏃' },
  otro: { label: 'Otro', emoji: '✨' },
}
export const GROUP_ORDER = Object.keys(GROUPS) as MuscleGroup[]

/** El grupo de un ejercicio de la base (o null si no está: uno escrito a mano). */
export function groupOf(exercise: string): MuscleGroup | null {
  return findExercise(exercise)?.group ?? null
}

export interface SetLog {
  kg: number | null
  /** Repeticiones (o segundos, en los ejercicios por tiempo como la plancha). */
  reps: number | null
  done: boolean
  /** Serie de calentamiento: no cuenta para marcas, resúmenes ni progresión. */
  warmup?: boolean
}
/** ¿Cómo de duro? 1 fácil · 2 justo · 3 muy duro. */
export type Effort = 1 | 2 | 3
export interface Entry {
  name: string
  group: MuscleGroup
  sets: SetLog[]
  /** Solo en cardio (o lo que se mida por tiempo). */
  minutes: number | null
  km: number | null
  /** Cinta: inclinación (%) y velocidad (km/h). */
  incline?: number | null
  speed?: number | null
  effort?: Effort | null
  /** Repeticiones objetivo de la rutina (para la progresión). */
  targetReps?: number | null
  /** Descanso entre series de la rutina (segundos). */
  rest?: number | null
  /** Por tiempo: las «reps» son segundos. */
  timed?: boolean
}
export interface Workout {
  id: string
  owner: PersonId
  date: string
  routineId: string | null
  name: string
  entries: Entry[]
  notes: string
  /** Minutos que duró (del cronómetro). */
  duration: number | null
  /** Hecho en semana de descarga (más suave): no cuenta como «la última vez» para los kilos de la siguiente. */
  deload?: boolean
  /** Entrenando juntos: con quién. */
  with?: PersonId | null
}
export interface RoutineExercise {
  name: string
  group: MuscleGroup
  sets: number
  /** Repeticiones (o segundos si `timed`). */
  reps: number
  /** Kilos de partida de cada serie (solo se usan la primera vez: luego manda la última vez). */
  kgs?: number[]
  /** Cardio: minutos e inclinación de partida. */
  minutes?: number | null
  incline?: number | null
  timed?: boolean
}
export interface Routine {
  id: string
  owner: PersonId
  name: string
  /** Días de la semana (0 = domingo). */
  days: number[]
  exercises: RoutineExercise[]
  /** Descanso entre series en segundos (null = el de siempre). */
  rest?: number | null
}
export interface BodyLog {
  id: string
  owner: PersonId
  date: string
  kg: number | null
  waist: number | null
  chest: number | null
  hip: number | null
  arm: number | null
  thigh: number | null
}
export const MEASURES: {
  key: 'waist' | 'chest' | 'hip' | 'arm' | 'thigh'
  label: string
}[] = [
  { key: 'waist', label: 'Cintura' },
  { key: 'chest', label: 'Pecho' },
  { key: 'hip', label: 'Cadera' },
  { key: 'arm', label: 'Brazo' },
  { key: 'thigh', label: 'Muslo' },
]

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export const DAY_SHORT = ['D', 'L', 'M', 'X', 'J', 'V', 'S']
/** Lunes a domingo, para elegir días. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]

/** Mismo ejercicio aunque se llame distinto («Prensa» = «Prensa de piernas»). */
const norm = (s: string) => exerciseKey(s)
const isCardio = (e: Pick<Entry, 'group'>) => e.group === 'cardio'
/** Series que cuentan: las marcadas como hechas (o, si no se marcó ninguna, las que tienen datos). */
export function doneSets(e: Entry): SetLog[] {
  const work = e.sets.filter((s) => !s.warmup)
  const marked = work.filter((s) => s.done)
  return marked.length ? marked : work.filter((s) => s.reps)
}

/** Lo último que hizo esa persona en un ejercicio (antes de `before`, si se da). */
export function lastTime(workouts: Workout[], exercise: string, before?: string): { date: string; entry: Entry } | null {
  const n = norm(exercise)
  const sorted = [...workouts].filter((w) => !before || w.date < before).sort((a, b) => b.date.localeCompare(a.date))
  for (const w of sorted) {
    const e = w.entries.find((x) => norm(x.name) === n && (doneSets(x).length || x.minutes))
    if (e) return { date: w.date, entry: e }
  }
  return null
}

/** "3×10 · 40 kg", "10, 8, 6 · 40–50 kg", "30 min · 5 km". */
export function summarize(e: Entry): string {
  if (isCardio(e) || (!e.sets.length && e.minutes)) {
    return [e.minutes ? `${fmt(e.minutes)} min` : '', e.km ? `${fmt(e.km)} km` : '', e.incline ? `${fmt(e.incline)} %` : '', e.speed ? `${fmt(e.speed)} km/h` : ''].filter(Boolean).join(' · ')
  }
  const sets = doneSets(e)
  if (!sets.length) return ''
  const reps = sets.map((s) => s.reps ?? 0)
  const kgs = sets.map((s) => s.kg).filter((k): k is number => k !== null && k > 0)
  const u = e.timed ? ' s' : ''
  const repsText = reps.every((r) => r === reps[0]) ? `${sets.length}×${reps[0]}${u}` : reps.join(', ') + u
  const lo = Math.min(...kgs)
  const hi = Math.max(...kgs)
  const kgText = kgs.length ? (lo === hi ? `${fmt(hi)} kg` : `${fmt(lo)}–${fmt(hi)} kg`) : ''
  return [repsText, kgText].filter(Boolean).join(' · ')
}

const fmt = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 2 })

/** Mejor marca de un ejercicio: el mayor peso movido (con sus repeticiones). */
export function bestSet(workouts: Workout[], exercise: string): { kg: number; reps: number; date: string } | null {
  const n = norm(exercise)
  let best: { kg: number; reps: number; date: string } | null = null
  for (const w of workouts)
    for (const e of w.entries)
      if (norm(e.name) === n)
        for (const s of doneSets(e)) if (s.kg && (!best || s.kg > best.kg || (s.kg === best.kg && (s.reps ?? 0) > best.reps))) best = { kg: s.kg, reps: s.reps ?? 0, date: w.date }
  return best
}

/** Si en este entreno se ha superado la mejor marca anterior. */
export function isRecord(workouts: Workout[], w: Workout, e: Entry): boolean {
  const before = bestSet(
    workouts.filter((x) => x.id !== w.id && x.date <= w.date),
    e.name,
  )
  const top = Math.max(0, ...doneSets(e).map((s) => s.kg ?? 0))
  return before !== null && top > before.kg
}

/** Un entreno nuevo a partir de una rutina, con los kilos y repeticiones de la última vez. */
export function startFromRoutine(
  routine: (Pick<Routine, 'id' | 'name' | 'exercises'> & { rest?: number | null }) | null,
  owner: PersonId,
  date: string,
  history: Workout[],
  deload = false,
): Omit<Workout, 'id'> {
  const entries = (routine?.exercises ?? []).map((x) => newEntry(x.name, x.group, history, x.sets, x.reps, { ...x, rest: routine?.rest ?? null }))
  return {
    owner,
    date,
    routineId: routine?.id ?? null,
    name: routine?.name ?? 'Entreno libre',
    entries: deload ? entries.map(deloadEntry) : entries,
    notes: '',
    duration: null,
    deload,
    with: null,
  }
}

/** Versión suave para la semana de descarga: ~60 % del peso (redondeado al salto) y una serie menos; cardio, un poco menos. */
export function deloadEntry(e: Entry): Entry {
  if (e.group === 'cardio') return { ...e, minutes: e.minutes ? Math.max(5, Math.round(e.minutes * 0.7)) : e.minutes, incline: e.incline ? Math.round(e.incline * 0.6 * 2) / 2 : (e.incline ?? null) }
  const work = e.sets.filter((x) => !x.warmup)
  const keep = Math.max(1, work.length - 1)
  const step = kgStep(e.name) || 2.5
  return {
    ...e,
    sets: work.slice(0, keep).map((x) => ({ ...x, kg: x.kg ? Math.max(step, Math.floor((x.kg * 0.6) / step + 1e-9) * step) : x.kg, done: false })),
  }
}

export interface EntryOptions {
  kgs?: number[]
  minutes?: number | null
  incline?: number | null
  timed?: boolean
  rest?: number | null
}

/** Un ejercicio para el entreno: series prellenadas con lo de la última vez (o, la primera vez, con los kilos de la rutina). */
export function newEntry(name: string, group: MuscleGroup, history: Workout[], sets = 3, reps = 10, opts: EntryOptions = {}): Entry {
  // Lo de la semana de descarga no cuenta: la siguiente vuelve a los kilos de antes.
  const last = lastTime(history.filter((w) => !w.deload), name)?.entry
  const base = { name, group, effort: null, rest: opts.rest ?? null, timed: !!(opts.timed ?? findExercise(name)?.measure === 'time') }
  if (group === 'cardio') {
    return {
      ...base,
      timed: false,
      sets: [],
      minutes: last?.minutes ?? opts.minutes ?? null,
      km: last?.km ?? null,
      incline: last?.incline ?? opts.incline ?? null,
      speed: last?.speed ?? null,
      targetReps: null,
    }
  }
  const prev = last ? doneSets(last) : []
  const kgs = opts.kgs ?? []
  const n = Math.max(sets, prev.length || 0) || 3
  return {
    ...base,
    sets: Array.from({ length: n }, (_, i) => {
      const p = prev[i] ?? prev[prev.length - 1]
      return { kg: p ? (p.kg ?? null) : (kgs[i] ?? kgs[kgs.length - 1] ?? null), reps: p?.reps ?? reps, done: false }
    }),
    minutes: null,
    km: null,
    incline: null,
    speed: null,
    targetReps: reps,
  }
}

// ─── Progresión: qué probar hoy ───

/** Cuánto se sube de cada vez según el material (0 = sin peso: se suben repeticiones). */
export function kgStep(name: string, kg: number | null = null): number {
  const eq = findExercise(name)?.equipment
  if (eq === 'corporal' || eq === 'banda' || eq === 'fitball') return kg ? 2.5 : 0
  if (eq === 'mancuernas') return kg !== null && kg >= 10 ? 2 : 1
  if (eq === 'kettlebell') return 4
  return 2.5
}

export interface Suggestion {
  kind: 'up' | 'reps' | 'keep'
  /** Kilos para cada serie (si sube peso). */
  kgs: (number | null)[]
  reps: number | null
  text: string
}

/**
 * Doble progresión: si la última vez llegaste a las repeticiones en todas las series y no fue muy duro,
 * hoy sube un poco (dos saltos si fue fácil); si no llegaste, mantén el peso; si fue muy duro, mantén.
 */
export function suggestNext(last: Entry | null, targetReps: number | null, step: number): Suggestion | null {
  if (!last || last.group === 'cardio') return null
  const sets = doneSets(last).filter((s) => s.done)
  if (!sets.length) return null
  const target = targetReps ?? Math.max(...sets.map((s) => s.reps ?? 0))
  const reached = sets.every((s) => (s.reps ?? 0) >= target)
  const kgs = sets.map((s) => s.kg)
  const top = Math.max(0, ...kgs.map((k) => k ?? 0))
  const u = last.timed ? ' segundos' : ' repeticiones'
  if (last.effort === 3) return { kind: 'keep', kgs, reps: null, text: top ? `Mantén ${kgText(kgs)}: la última vez fue muy duro` : 'Igual que la última vez: fue muy duro' }
  if (!reached) return { kind: 'keep', kgs, reps: target, text: `Mantén ${top ? kgText(kgs) : 'lo mismo'} hasta hacer ${target}${u} en todas las series` }
  if (!top || !step) {
    const more = target + (last.timed ? 10 : 2)
    return { kind: 'reps', kgs, reps: more, text: `Hoy prueba ${more}${u}` }
  }
  const inc = last.effort === 1 ? step * 2 : step
  const next = kgs.map((k) => (k ? Math.round((k + inc) * 100) / 100 : k))
  return { kind: 'up', kgs: next, reps: target, text: `Hoy prueba ${kgText(next)}` }
}
const kgText = (kgs: (number | null)[]) => {
  const ks = kgs.filter((k): k is number => k !== null && k > 0)
  if (!ks.length) return ''
  return (ks.every((k) => k === ks[0]) ? fmt(ks[0]) : ks.map(fmt).join(' / ')) + ' kg'
}

/** Kilos de cada serie escritos a mano: «20, 20, 30», «7,5 / 10 / 10» o «20 20 30». */
export function parseKgs(text: string): number[] {
  return text
    .replace(/,\s+/g, ' ')
    .split(/[\s/;+]+/)
    .flatMap((t) => (t.split(',').length > 2 ? t.split(',') : [t]))
    .map((t) => t.replace(',', '.').replace(/kg$/i, ''))
    .filter((t) => t !== '')
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0)
    .slice(0, 10)
}
export const kgsText = (kgs: number[] | undefined) => (kgs ?? []).map(fmt).join(' / ')

/** Serie de calentamiento: la mitad del peso de trabajo, redondeada hacia abajo al salto del material. */
export function warmupKg(workKg: number | null, step: number): number | null {
  if (!workKg) return null
  const s = step || 2.5
  return Math.max(s, Math.floor((workKg * 0.5) / s + 1e-9) * s)
}

/** Discos por lado para cargar una barra (la olímpica pesa 20 kg). `left` = lo que no se puede poner. */
export function platesPerSide(total: number, bar = 20, plates = [20, 15, 10, 5, 2.5, 1.25]): { plates: number[]; left: number } | null {
  let side = (total - bar) / 2
  if (side < 0) return null
  const out: number[] = []
  for (const p of plates)
    while (side >= p - 1e-9) {
      out.push(p)
      side -= p
    }
  return { plates: out, left: Math.round(side * 2 * 100) / 100 }
}

/** Lunes de la semana de una fecha. */
export function mondayOf(date: string): string {
  const d = parse(date)
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)))
}
export function weekDates(date: string): string[] {
  const m = parse(mondayOf(date))
  return Array.from({ length: 7 }, (_, i) => ymd(new Date(m.getFullYear(), m.getMonth(), m.getDate() + i)))
}

/** Grupos trabajados en la semana de `date`, con cuántas veces. */
export function groupsThisWeek(workouts: Workout[], date: string): Map<MuscleGroup, number> {
  const days = weekDates(date)
  const out = new Map<MuscleGroup, number>()
  for (const w of workouts) {
    if (w.date < days[0] || w.date > days[6]) continue
    for (const g of new Set(w.entries.filter((e) => doneSets(e).length || e.minutes).map((e) => e.group))) out.set(g, (out.get(g) ?? 0) + 1)
  }
  return out
}

/**
 * Lo que toca hoy (null si no es día de gimnasio o ya se ha entrenado hoy): con plan, sus días alternando
 * las rutinas; sin plan, solo las rutinas con ese día fijo. `routine` puede ser null (día de gimnasio sin rutinas).
 */
export function todayGym(routines: Routine[], workouts: Workout[], owner: PersonId, date: string, plan: TrainingPlan | null = null): { routine: Routine | null } | null {
  const s = sessionToday(plan ?? { ...DEFAULT_PLAN, days: [] }, routines, workouts, owner, date)
  return s ? { routine: routines.find((r) => r.id === s.routine?.id) ?? null } : null
}
export const routineForToday = (routines: Routine[], workouts: Workout[], owner: PersonId, date: string, plan: TrainingPlan | null = null) =>
  todayGym(routines, workouts, owner, date, plan)?.routine ?? null

/** Grupos que trabaja una rutina, en orden. */
export const routineGroups = (r: Pick<Routine, 'exercises'>) => [...new Set(r.exercises.map((e) => e.group))]

/** Peso: el último, y cuánto ha cambiado desde hace ~30 días. */
export function weightTrend(
  logs: BodyLog[],
  today: string,
): {
  last: { date: string; kg: number } | null
  change: number | null
  since: string | null
} {
  const ws = logs.filter((l) => l.kg !== null).sort((a, b) => a.date.localeCompare(b.date)) as (BodyLog & {
    kg: number
  })[]
  if (!ws.length) return { last: null, change: null, since: null }
  const last = ws[ws.length - 1]
  const t = parse(today)
  const limit = ymd(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 30))
  const ref = [...ws].reverse().find((w) => w.date <= limit) ?? (ws[0] !== last ? ws[0] : null)
  return {
    last: { date: last.date, kg: last.kg },
    change: ref ? Math.round((last.kg - ref.kg) * 10) / 10 : null,
    since: ref?.date ?? null,
  }
}

/** Entrenos de la semana y racha de semanas seguidas con al menos uno. */
export function streak(workouts: Workout[], today: string): { thisWeek: number; weeks: number } {
  const weeks = new Set(workouts.map((w) => mondayOf(w.date)))
  const thisMonday = mondayOf(today)
  const thisWeek = workouts.filter((w) => mondayOf(w.date) === thisMonday).length
  let n = 0
  let m = parse(thisMonday)
  // La semana en curso cuenta si ya hay entreno; si no, empieza a contar desde la anterior.
  if (!weeks.has(thisMonday)) m = new Date(m.getFullYear(), m.getMonth(), m.getDate() - 7)
  while (weeks.has(ymd(m))) {
    n++
    m = new Date(m.getFullYear(), m.getMonth(), m.getDate() - 7)
  }
  return { thisWeek, weeks: n }
}

/** Plantillas para empezar rápido (luego se cambia todo). */
export const TEMPLATES: {
  id: string
  name: string
  hint: string
  routines: Omit<Routine, 'id' | 'owner'>[]
}[] = [
  {
    id: 'synergym',
    name: 'Mi rutina de Synergym (2 días)',
    hint: 'La de Nita, con sus kilos y 60 s de descanso',
    routines: [
      {
        name: 'Día 1 · Piernas y abdomen',
        days: [],
        rest: 60,
        exercises: [
          cardio('Cinta andando', 10, 7),
          ex('Prensa de piernas', 'pierna', 3, 12, [20, 20, 30]),
          ex('Curl femoral tumbado', 'pierna', 3, 12, [10, 10, 10]),
          ex('Extensión de cuádriceps', 'pierna', 3, 12, [10, 10, 12.5]),
          ex('Gemelos de pie', 'pierna', 3, 15),
          ex('Crunch abdominal en máquina', 'core', 3, 20, [7.5, 12.5, 12.5]),
          cardio('Escalera mecánica', 10),
        ],
      },
      {
        name: 'Día 2 · Tren superior',
        days: [],
        rest: 60,
        exercises: [
          cardio('Cinta andando', 10),
          ex('Press de pecho en máquina', 'pecho', 3, 10, [7.5, 10, 10]),
          ex('Remo en polea baja', 'espalda', 3, 10, [10, 10, 12.5]),
          ex('Elevaciones laterales sentada', 'hombro', 3, 12, [2, 2, 2]),
          ex('Curl de bíceps con mancuernas', 'biceps', 3, 12, [3, 4, 4]),
          ex('Extensión de tríceps en polea', 'triceps', 3, 12, [5, 5, 7.5]),
          ex('Abdominales (crunch)', 'core', 3, 15),
          cardio('Bicicleta estática', 15),
        ],
      },
    ],
  },
  {
    id: 'tonifica2',
    name: 'Tonificación 2 días',
    hint: 'Día 1 cuerpo entero, día 2 glúteos y abdominales (la de la app del gimnasio)',
    routines: [
      {
        name: 'Día 1 · Full body',
        days: [],
        rest: 60,
        exercises: [
          cardio('Cardio libre', 10),
          ex('Peso muerto piernas rígidas con barra', 'pierna', 3, 15),
          ex('Zancadas', 'pierna', 3, 15),
          ex('Hip thrust', 'gluteo', 3, 15),
          ex('Abducción en máquina', 'gluteo', 3, 15),
          ex('Prensa de piernas', 'pierna', 3, 15),
          ex('Crunch con peso', 'core', 3, 15),
          ex('Abdominales (crunch)', 'core', 3, 15),
          ex('Plancha', 'core', 3, 60),
        ],
      },
      {
        name: 'Día 2 · Glúteos y abdominales',
        days: [],
        rest: 60,
        exercises: [
          cardio('Cardio libre', 10),
          ex('Sentadilla con barra', 'pierna', 3, 15),
          ex('Peso muerto', 'espalda', 3, 15),
          ex('Press inclinado con barra', 'pecho', 3, 15),
          ex('Remo con barra agarre supino', 'espalda', 3, 10),
          ex('Curl de bíceps con mancuernas', 'biceps', 3, 15),
          ex('Extensión de tríceps con mancuerna sobre la cabeza', 'triceps', 3, 15),
          ex('Plancha', 'core', 3, 60),
          ex('Abdominales en V', 'core', 3, 15),
        ],
      },
    ],
  },
  {
    id: 'hiit30',
    name: 'HIIT 30 min',
    hint: 'Sin máquinas: 35 min con poco descanso, para casa o el gimnasio',
    routines: [
      {
        name: 'HIIT 30 min',
        days: [],
        rest: 30,
        exercises: [
          cardio('Skipping rápido', 2),
          ex('Abdominales (crunch)', 'core', 4, 10),
          ex('Sentadilla sumo', 'gluteo', 4, 10),
          ex('Crunch con peso', 'core', 4, 10),
          ex('Flexiones de rodillas', 'pecho', 4, 10),
          { ...ex('Superman', 'core', 4, 10), timed: false },
          ex('Crunch inverso', 'core', 4, 10),
          ex('Burpees', 'otro', 4, 10),
        ],
      },
    ],
  },
  {
    id: 'cinta',
    name: 'Día de cardio en cinta',
    hint: 'Andar con inclinación, sin correr',
    routines: [{ name: 'Cardio · Cinta inclinada', days: [], exercises: [cardio('Cinta andando', 35, 8)] }],
  },
  {
    id: 'gluteos',
    name: 'Glúteos (para empezar)',
    hint: 'Para el día extra: un poco de cinta y glúteo',
    routines: [
      {
        name: 'Glúteos',
        days: [],
        rest: 60,
        exercises: [
          cardio('Cinta andando', 10, 7),
          ex('Hip thrust', 'gluteo', 3, 12),
          ex('Abducción en máquina', 'gluteo', 3, 15),
          ex('Patada de glúteo en polea', 'gluteo', 3, 12),
          ex('Peso muerto rumano con mancuernas', 'pierna', 3, 12),
          ex('Sentadilla goblet', 'pierna', 3, 12),
        ],
      },
    ],
  },
  {
    id: 'grupos5',
    name: 'Por grupos, 5 días',
    hint: 'Un grupo muscular cada día y cardio libre',
    routines: [
      {
        name: 'Pecho y tríceps',
        days: [1],
        exercises: [ex('Press banca', 'pecho', 4, 8), ex('Press inclinado con mancuernas', 'pecho'), ex('Aperturas', 'pecho'), ex('Press francés', 'triceps'), ex('Extensión en polea', 'triceps')],
      },
      {
        name: 'Espalda y bíceps',
        days: [2],
        exercises: [ex('Dominadas', 'espalda', 4, 8), ex('Remo con barra', 'espalda'), ex('Jalón al pecho', 'espalda'), ex('Curl con barra', 'biceps'), ex('Curl martillo', 'biceps')],
      },
      {
        name: 'Pierna',
        days: [3],
        exercises: [ex('Sentadilla', 'pierna', 4, 8), ex('Prensa', 'pierna'), ex('Curl femoral', 'pierna'), ex('Extensión de cuádriceps', 'pierna'), ex('Gemelos', 'pierna', 4, 15)],
      },
      {
        name: 'Hombro y core',
        days: [4],
        exercises: [
          ex('Press militar', 'hombro', 4, 8),
          ex('Elevaciones laterales', 'hombro', 3, 12),
          ex('Pájaros', 'hombro', 3, 12),
          ex('Plancha', 'core', 3, 30),
          ex('Elevación de piernas', 'core', 3, 12),
        ],
      },
      { name: 'Cardio', days: [5], exercises: [cardio('Cinta', 30)] },
    ],
  },
  {
    id: 'grupos3',
    name: 'Por grupos, 3 días',
    hint: 'Torso, pierna y brazos: lo mismo con menos días',
    routines: [
      {
        name: 'Torso',
        days: [1],
        exercises: [ex('Press banca', 'pecho'), ex('Remo con mancuerna', 'espalda'), ex('Jalón al pecho', 'espalda'), ex('Press militar', 'hombro'), ex('Elevaciones laterales', 'hombro', 3, 12)],
      },
      {
        name: 'Pierna y glúteo',
        days: [3],
        exercises: [ex('Sentadilla', 'pierna'), ex('Hip thrust', 'gluteo'), ex('Peso muerto rumano', 'pierna'), ex('Abducción en máquina', 'gluteo', 3, 15), ex('Zancadas', 'pierna')],
      },
      {
        name: 'Brazos, core y cardio',
        days: [5],
        exercises: [ex('Curl con mancuernas', 'biceps'), ex('Extensión en polea', 'triceps'), ex('Plancha', 'core', 3, 30), ex('Crunch', 'core', 3, 15), cardio('Elíptica', 30)],
      },
    ],
  },
  {
    id: 'full2',
    name: 'Cuerpo completo, 2 días',
    hint: 'Todo el cuerpo cada día: ideal para empezar',
    routines: [
      {
        name: 'Cuerpo completo',
        days: [2, 4],
        exercises: [
          ex('Sentadilla', 'pierna'),
          ex('Press banca', 'pecho'),
          ex('Remo en polea baja', 'espalda'),
          ex('Hip thrust', 'gluteo'),
          ex('Press militar', 'hombro'),
          ex('Plancha', 'core', 3, 30),
        ],
      },
    ],
  },
]
function ex(name: string, group: MuscleGroup, sets = 3, reps = 10, kgs: number[] = []): RoutineExercise {
  return { name, group, sets, reps, kgs, minutes: null, incline: null, timed: findExercise(name)?.measure === 'time' }
}
function cardio(name: string, minutes: number, incline: number | null = null): RoutineExercise {
  return { name, group: 'cardio', sets: 1, reps: 1, kgs: [], minutes, incline, timed: false }
}
