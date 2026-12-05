// Seguimiento de los entrenos: evolución por ejercicio, récords, músculos por semana, resumen del mes y cardio.
// Puro y testeado (tests/progress.test.ts). Todo se calcula con los entrenos de una persona.

import { exerciseKey } from './exercises.ts'
import { GROUP_ORDER, doneSets, mondayOf, type Entry, type MuscleGroup, type Workout } from './fitness.ts'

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
const round1 = (n: number) => Math.round(n * 10) / 10

/** 1RM estimada (Epley): lo que podrías levantar una sola vez. Con más de 12 repeticiones ya no es fiable. */
export function e1rm(kg: number, reps: number): number {
  if (!kg || !reps) return 0
  return round1(reps === 1 ? kg : kg * (1 + Math.min(reps, 12) / 30))
}

const isCardio = (e: Entry) => e.group === 'cardio'
const sameExercise = (name: string) => {
  const k = exerciseKey(name)
  return (e: Entry) => exerciseKey(e.name) === k
}

export type Metric = 'kg' | 'e1rm' | 'volume' | 'reps' | 'minutes' | 'km'
export const METRICS: Record<Metric, { label: string; unit: string }> = {
  kg: { label: 'Peso máximo', unit: 'kg' },
  e1rm: { label: '1RM estimada', unit: 'kg' },
  volume: { label: 'Volumen', unit: 'kg' },
  reps: { label: 'Repeticiones', unit: '' },
  minutes: { label: 'Minutos', unit: 'min' },
  km: { label: 'Kilómetros', unit: 'km' },
}

/** Qué medidas tienen sentido para un ejercicio, según lo que se ha apuntado. */
export function metricsFor(workouts: Workout[], name: string): Metric[] {
  const es = workouts.flatMap((w) => w.entries.filter(sameExercise(name)))
  if (es.some(isCardio)) return [es.some((e) => e.minutes) && 'minutes', es.some((e) => e.km) && 'km'].filter(Boolean) as Metric[]
  const withKg = es.some((e) => doneSets(e).some((s) => s.kg))
  return withKg ? ['kg', 'e1rm', 'volume'] : ['reps']
}

function entryValue(e: Entry, m: Metric): number {
  const sets = doneSets(e)
  switch (m) {
    case 'kg':
      return Math.max(0, ...sets.map((s) => s.kg ?? 0))
    case 'e1rm':
      return Math.max(0, ...sets.map((s) => e1rm(s.kg ?? 0, s.reps ?? 0)))
    case 'volume':
      return sets.reduce((a, s) => a + (s.kg ?? 0) * (s.reps ?? 0), 0)
    case 'reps':
      return Math.max(0, ...sets.map((s) => s.reps ?? 0))
    case 'minutes':
      return e.minutes ?? 0
    case 'km':
      return e.km ?? 0
  }
}

/** Un punto por día (el mejor del día si hubo dos entrenos; el volumen y el cardio se suman). */
export function exerciseSeries(workouts: Workout[], name: string, m: Metric): { x: string; y: number }[] {
  const match = sameExercise(name)
  const byDay = new Map<string, number>()
  const sum = m === 'volume' || m === 'minutes' || m === 'km'
  for (const w of workouts)
    for (const e of w.entries.filter(match)) {
      const v = entryValue(e, m)
      if (v <= 0) continue
      const prev = byDay.get(w.date) ?? 0
      byDay.set(w.date, sum ? prev + v : Math.max(prev, v))
    }
  return [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([x, y]) => ({ x, y: round1(y) }))
}

/** Ejercicios que ha hecho, de más a menos veces (con el último nombre usado). */
export function exercisesDone(workouts: Workout[]): { name: string; count: number; cardio: boolean; last: string }[] {
  const map = new Map<string, { name: string; count: number; cardio: boolean; last: string }>()
  for (const w of [...workouts].sort((a, b) => a.date.localeCompare(b.date)))
    for (const e of w.entries) {
      if (!doneSets(e).length && !e.minutes && !e.km) continue
      const k = exerciseKey(e.name)
      const x = map.get(k)
      map.set(k, { name: e.name, count: (x?.count ?? 0) + 1, cardio: isCardio(e), last: w.date })
    }
  return [...map.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
}

export interface ExerciseRecord {
  name: string
  cardio: boolean
  /** Peso máximo (fuerza) o minutos más largos (cardio). */
  best: { value: number; reps: number | null; date: string }
  e1rm: { value: number; date: string } | null
  /** Cuántas veces ha mejorado la marca. */
  improvements: number
  /** Fecha en que la mejoró por primera vez después de la primera vez (para «récord nuevo»). */
  lastImproved: string | null
}

/** Mejor marca de cada ejercicio (en orden: los récords más recientes primero). */
export function allRecords(workouts: Workout[]): ExerciseRecord[] {
  const sorted = [...workouts].sort((a, b) => a.date.localeCompare(b.date))
  const map = new Map<string, ExerciseRecord>()
  for (const w of sorted)
    for (const e of w.entries) {
      const cardio = isCardio(e)
      const k = exerciseKey(e.name)
      let value = 0
      let reps: number | null = null
      if (cardio) value = e.minutes ?? 0
      else
        for (const s of doneSets(e))
          if ((s.kg ?? 0) > value || ((s.kg ?? 0) === value && value > 0 && (s.reps ?? 0) > (reps ?? 0))) {
            value = s.kg ?? 0
            reps = s.reps
          }
      if (!value && !cardio) {
        // Sin peso: la marca son las repeticiones.
        const r = Math.max(0, ...doneSets(e).map((s) => s.reps ?? 0))
        if (r) {
          value = r
          reps = null
        }
      }
      if (!value) continue
      const one = cardio ? 0 : Math.max(0, ...doneSets(e).map((s) => e1rm(s.kg ?? 0, s.reps ?? 0)))
      const prev = map.get(k)
      if (!prev) {
        map.set(k, { name: e.name, cardio, best: { value, reps, date: w.date }, e1rm: one ? { value: one, date: w.date } : null, improvements: 0, lastImproved: null })
        continue
      }
      prev.name = e.name
      const better = value > prev.best.value || (value === prev.best.value && (reps ?? 0) > (prev.best.reps ?? 0))
      if (better) {
        if (w.date > prev.best.date) {
          prev.improvements++
          prev.lastImproved = w.date
        }
        prev.best = { value, reps, date: w.date }
      }
      if (one && (!prev.e1rm || one > prev.e1rm.value)) prev.e1rm = { value: one, date: w.date }
    }
  return [...map.values()].sort((a, b) => (b.lastImproved ?? '').localeCompare(a.lastImproved ?? '') || b.best.date.localeCompare(a.best.date))
}

/** Series hechas por grupo muscular en cada una de las últimas `n` semanas (sin cardio). */
export function muscleWeeks(workouts: Workout[], today: string, n = 8): { weeks: string[]; rows: { group: MuscleGroup; counts: number[] }[] } {
  const last = mondayOf(today)
  const weeks = Array.from({ length: n }, (_, i) => addDays(last, -7 * (n - 1 - i)))
  const counts = new Map<MuscleGroup, number[]>()
  for (const w of workouts) {
    const i = weeks.indexOf(mondayOf(w.date))
    if (i < 0) continue
    for (const e of w.entries) {
      if (isCardio(e)) continue
      const sets = doneSets(e).length
      if (!sets) continue
      const row = counts.get(e.group) ?? Array(n).fill(0)
      row[i] += sets
      counts.set(e.group, row)
    }
  }
  const rows = GROUP_ORDER.filter((g) => g !== 'cardio' && counts.has(g)).map((g) => ({ group: g, counts: counts.get(g)! }))
  return { weeks, rows }
}

export interface MonthSummary {
  month: string
  days: number
  sessions: number
  minutes: number
  sets: number
  volume: number
  cardioMinutes: number
  cardioKm: number
  groups: { group: MuscleGroup; sets: number }[]
  /** Ejercicios en los que ha batido su marca ese mes. */
  records: string[]
}

/** Resumen de un mes («yyyy-mm»). */
export function monthSummary(workouts: Workout[], month: string): MonthSummary {
  const inMonth = workouts.filter((w) => w.date.startsWith(month))
  const groups = new Map<MuscleGroup, number>()
  let sets = 0
  let volume = 0
  let cardioMinutes = 0
  let cardioKm = 0
  for (const w of inMonth)
    for (const e of w.entries) {
      if (isCardio(e)) {
        cardioMinutes += e.minutes ?? 0
        cardioKm += e.km ?? 0
        continue
      }
      const ds = doneSets(e)
      sets += ds.length
      volume += ds.reduce((a, s) => a + (s.kg ?? 0) * (s.reps ?? 0), 0)
      if (ds.length) groups.set(e.group, (groups.get(e.group) ?? 0) + ds.length)
    }
  // Récords del mes: ejercicios cuyo peso máximo (o repeticiones, sin peso) superó ese mes la marca de antes.
  const best = new Map<string, number>()
  const records = new Set<string>()
  for (const w of [...workouts].filter((x) => x.date < `${month}-32`).sort((a, b) => a.date.localeCompare(b.date)))
    for (const e of w.entries) {
      if (isCardio(e)) continue
      const ds = doneSets(e)
      const kg = Math.max(0, ...ds.map((x) => x.kg ?? 0))
      const v = kg || Math.max(0, ...ds.map((x) => x.reps ?? 0)) / 1000
      if (!v) continue
      const k = exerciseKey(e.name)
      const prev = best.get(k)
      if (prev !== undefined && v > prev && w.date.startsWith(month)) records.add(e.name)
      if (prev === undefined || v > prev) best.set(k, v)
    }
  return {
    month,
    days: new Set(inMonth.map((w) => w.date)).size,
    sessions: inMonth.length,
    minutes: inMonth.reduce((a, w) => a + (w.duration ?? 0), 0),
    sets,
    volume: Math.round(volume),
    cardioMinutes: round1(cardioMinutes),
    cardioKm: round1(cardioKm),
    groups: [...groups.entries()].sort((a, b) => b[1] - a[1]).map(([group, n]) => ({ group, sets: n })),
    records: [...records],
  }
}

export const prevMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${pad(m - 1)}`
}
export const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number)
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`
}

/** Cardio por semana (últimas `n`): minutos y km. */
export function cardioWeeks(workouts: Workout[], today: string, n = 12): { week: string; minutes: number; km: number }[] {
  const last = mondayOf(today)
  const out = Array.from({ length: n }, (_, i) => ({ week: addDays(last, -7 * (n - 1 - i)), minutes: 0, km: 0 }))
  for (const w of workouts) {
    const row = out.find((x) => x.week === mondayOf(w.date))
    if (!row) continue
    for (const e of w.entries)
      if (isCardio(e)) {
        row.minutes += e.minutes ?? 0
        row.km = round1(row.km + (e.km ?? 0))
      }
  }
  return out
}
