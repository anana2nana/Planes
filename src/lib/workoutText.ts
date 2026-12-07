// Un entreno como texto para copiar y pegar en ChatGPT (idea de Kitos): cabecera,
// una tabla con cada ejercicio, sus series y la vez anterior, y las notas.
import { ATHLETE_NAME, doneSets, lastTime, type Entry, type Workout } from './fitness.ts'

const nf = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2, useGrouping: 'always' })
const n = (v: number) => nf.format(v)
const EFFORT = ['', 'fácil', 'justo', 'muy duro']
const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const cell = (s: string) => s.replace(/\|/g, '/').replace(/\s+/g, ' ').trim() || '—'

/** «80 kg × 12, 80 × 10» · «12, 10 reps» · «45 s, 40 s» (por tiempo) · cardio «20 min · 2,1 km · 8 % · 5,5 km/h». */
export function setsText(e: Entry, warmups = true): string {
  const cardio = e.group === 'cardio' || (!e.sets.length && e.minutes)
  if (cardio) {
    return [e.minutes ? `${n(e.minutes)} min` : '', e.km ? `${n(e.km)} km` : '', e.incline ? `${n(e.incline)} % inclinación` : '', e.speed ? `${n(e.speed)} km/h` : ''].filter(Boolean).join(' · ')
  }
  const one = (s: { kg: number | null; reps: number | null }) => {
    const r = s.reps === null ? '?' : e.timed ? `${s.reps} s` : `${s.reps}`
    return s.kg ? `${n(s.kg)} kg × ${r}` : e.timed ? r : `${r} reps`
  }
  const warm = warmups ? e.sets.filter((s) => s.warmup && (s.done || s.reps)) : []
  const work = doneSets(e)
  return [...warm.map((s) => `(calentamiento ${one(s)})`), ...work.map(one)].join(', ')
}

/** Kilos movidos (peso × repeticiones de las series que cuentan). */
export function volume(w: Pick<Workout, 'entries'>): number {
  return w.entries.reduce((t, e) => t + (e.timed ? 0 : doneSets(e).reduce((a, s) => a + (s.kg ?? 0) * (s.reps ?? 0), 0)), 0)
}

/**
 * El entreno en texto. `history` = los entrenos de esa persona (para «la vez anterior»).
 * Formato: tabla Markdown, que ChatGPT entiende bien.
 */
export function workoutText(w: Workout, history: Workout[], opts: { prompt?: boolean } = {}): string {
  const before = history.filter((x) => x.owner === w.owner && x.id !== w.id && !x.deload)
  const sets = w.entries.reduce((t, e) => t + doneSets(e).length, 0)
  const vol = volume(w)
  const head = [
    `Entreno de ${ATHLETE_NAME[w.owner]} · ${dateFmt.format(parse(w.date))}`,
    [w.name, w.duration ? `${w.duration} min` : '', sets ? `${sets} series` : '', vol ? `${n(Math.round(vol))} kg movidos` : '', w.deload ? 'semana de descarga (más suave a propósito)' : '', w.with ? `con ${ATHLETE_NAME[w.with]}` : '']
      .filter(Boolean)
      .join(' · '),
  ]
  const rows = w.entries.map((e) => {
    const prev = lastTime(before, e.name, w.date)
    return `| ${cell(e.name)} | ${cell(setsText(e))} | ${e.effort ? EFFORT[e.effort] : '—'} | ${prev ? cell(`${setsText(prev.entry, false)} (${prev.date.slice(8, 10)}/${prev.date.slice(5, 7)})`) : '—'} |`
  })
  const table = ['| Ejercicio | Series | ¿Cómo de duro? | La vez anterior |', '|---|---|---|---|', ...rows]
  const out = [...head, '', ...table]
  if (w.notes.trim()) out.push('', `Notas: ${w.notes.trim()}`)
  if (opts.prompt) out.push('', '¿Qué te parece? Dime qué cambiarías para la próxima vez (kilos, series o ejercicios).')
  return out.join('\n')
}
