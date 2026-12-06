// Importar rutinas e historial de entrenos desde otra app (o desde ChatGPT, que lo pasa a este formato).
// Lee con manga ancha (texto con ```json, «40 kg», «lunes», «28/11/2026»…), valida contra los límites
// de las reglas y deja todo listo para guardar con ids fijos (importar dos veces no duplica nada).
// Puro y testeado (tests/importWorkouts.test.ts).

import { findExercise, normName } from './exercises.ts'
import { GROUPS, type Entry, type MuscleGroup, type Routine, type RoutineExercise, type Workout } from './fitness.ts'
import type { Athlete as PersonId } from './fitness.ts'

export interface ImportResult {
  routines: (Omit<Routine, 'id'> & { id: string })[]
  workouts: (Omit<Workout, 'id'> & { id: string })[]
  /** Plan semanal (días y objetivo), si venía. */
  plan: { days: number[]; goal: number | null; rotation: string[] } | null
  /** Nombres de ejercicio que no están en la base (para elegir un equivalente). */
  unknown: string[]
  warnings: string[]
}

const GROUP_WORDS: [RegExp, MuscleGroup][] = [
  [/pecho|pectoral/, 'pecho'],
  [/espalda|dorsal|remo|lumbar/, 'espalda'],
  [/glute/, 'gluteo'],
  [/pierna|cuadri|femoral|isquio|gemelo|aductor|abductor/, 'pierna'],
  [/hombro|deltoid/, 'hombro'],
  [/bicep/, 'biceps'],
  [/tricep/, 'triceps'],
  [/core|abdom|abs\b|oblicu|plancha/, 'core'],
  [/cardio|cinta|bici|eliptic|correr|remo erg|andar|caminar/, 'cardio'],
]

/** «Glúteos», «abdominales», «Pierna»… → grupo de la app (null si no se entiende). */
export function toGroup(v: unknown): MuscleGroup | null {
  if (typeof v !== 'string') return null
  const s = normName(v)
  if (s in GROUPS) return s as MuscleGroup
  for (const [re, g] of GROUP_WORDS) if (re.test(s)) return g
  return null
}

const DAY_WORDS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']
const DAY_LETTERS: Record<string, number> = { d: 0, l: 1, m: 2, x: 3, j: 4, v: 5, s: 6 }

/** 0-6, «lunes», «Lun», «L», «X»… → día de la semana (0 = domingo). */
export function toDay(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 6 ? v : v === 7 ? 0 : null
  if (typeof v !== 'string') return null
  const s = normName(v)
  if (/^[0-7]$/.test(s)) return Number(s) % 7
  if (s.length === 1 && s in DAY_LETTERS) return DAY_LETTERS[s]
  const i = DAY_WORDS.findIndex((d) => s.length >= 2 && d.startsWith(s))
  return i >= 0 ? i : null
}

const pad = (n: number) => String(n).padStart(2, '0')

/** «2026-11-28», «28/11/2026», «28-11-26» → «2026-11-28» (null si no es una fecha válida). */
export function toDate(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const s = v.trim()
  let y: number, m: number, d: number
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s)
  if (r) [y, m, d] = [Number(r[1]), Number(r[2]), Number(r[3])]
  else if ((r = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s))) [d, m, y] = [Number(r[1]), Number(r[2]), Number(r[3]) < 100 ? 2000 + Number(r[3]) : Number(r[3])]
  else return null
  const dt = new Date(y, m - 1, d)
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null
  return `${y}-${pad(m)}-${pad(d)}`
}

/** 40, «40», «40 kg», «42,5kg» → número (null si no hay). */
export function toNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null
  if (typeof v !== 'string') return null
  const r = /(\d+(?:[.,]\d+)?)/.exec(v)
  return r ? Number(r[1].replace(',', '.')) : null
}

const slug = (s: string) => normName(s).replace(/[^a-z0-9ñ]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'x'

/** Saca el JSON aunque venga dentro de ```json … ``` o con texto alrededor. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text)
  const body = fenced ? fenced[1] : text
  const a = body.indexOf('{')
  const b = body.lastIndexOf('}')
  if (a < 0) throw new Error('No encuentro los datos: pega el texto entero que te ha dado ChatGPT (empieza por «{»).')
  try {
    if (b < a) throw new Error()
    return JSON.parse(body.slice(a, b + 1))
  } catch {
    throw new Error('El texto no está completo o tiene un error. Pídele a ChatGPT que te lo dé otra vez «solo el JSON, sin cortar».')
  }
}

const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Grupo de un ejercicio: el que diga el archivo; si no, el de la base; si no, «otro». */
function groupFor(name: string, g: unknown): MuscleGroup {
  return toGroup(g) ?? findExercise(name)?.group ?? 'otro'
}
const isCardio = (name: string, group: MuscleGroup, x: any) =>
  group === 'cardio' || findExercise(name)?.measure === 'cardio' || ((x?.minutes != null || x?.km != null) && x?.sets == null && x?.series == null)

/**
 * Convierte el archivo en rutinas y entrenos de `owner`. `rename` cambia nombres de ejercicio por los
 * elegidos al revisar (nombre del archivo → nombre en la base).
 */
export function buildImport(data: unknown, owner: PersonId, rename: Record<string, string> = {}): ImportResult {
  if (!data || typeof data !== 'object') throw new Error('No hay datos que importar.')
  const o = data as Record<string, any>
  const warnings: string[] = []
  const unknown = new Set<string>()
  const exName = (raw: unknown): string | null => {
    const n = str(raw, 80)
    if (!n) return null
    const name = rename[n] ?? n
    if (!findExercise(name)) unknown.add(n)
    return name
  }

  // Rutinas
  const keyToId = new Map<string, string>()
  const usedIds = new Set<string>()
  const routines: ImportResult['routines'] = []
  for (const r of arr(o.routines ?? o.rutinas)) {
    const name = str(r?.name ?? r?.nombre, 60)
    if (!name) {
      warnings.push('Una rutina sin nombre no se importa.')
      continue
    }
    let id = `imp-${owner}-${slug(name)}`
    for (let i = 2; usedIds.has(id); i++) id = `imp-${owner}-${slug(name)}-${i}`
    usedIds.add(id)
    keyToId.set(String(r?.key ?? name), id)
    keyToId.set(name, id)
    const exs = arr(r?.exercises ?? r?.ejercicios)
    if (exs.length > 40) warnings.push(`«${name}» tiene ${exs.length} ejercicios: solo caben 40.`)
    const exercises: RoutineExercise[] = []
    for (const x of exs.slice(0, 40)) {
      const en = exName(x?.name ?? x?.nombre)
      if (!en) continue
      const group = groupFor(en, x?.group ?? x?.grupo)
      if (isCardio(en, group, x)) {
        exercises.push({ name: en, group: 'cardio', sets: 1, reps: 1, kgs: [], minutes: toNum(x?.minutes ?? x?.minutos), incline: toNum(x?.incline ?? x?.inclinacion), timed: false })
        continue
      }
      const sets = Math.min(20, Math.max(1, Math.round(toNum(x?.sets ?? x?.series) ?? 3)))
      const kgsRaw = Array.isArray(x?.kgs) ? x.kgs : x?.kg != null ? Array(sets).fill(x.kg) : []
      exercises.push({
        name: en,
        group,
        sets,
        reps: Math.round(toNum(x?.reps ?? x?.repeticiones ?? x?.seconds ?? x?.segundos) ?? 10),
        kgs: kgsRaw.map((k: unknown) => toNum(k) ?? 0).slice(0, 20),
        minutes: null,
        incline: null,
        timed: x?.timed === true || x?.seconds != null || x?.segundos != null || findExercise(en)?.measure === 'time',
      })
    }
    const days = [...new Set(arr(r?.days ?? r?.dias).map(toDay).filter((d): d is number => d !== null))].sort()
    const rest = toNum(r?.rest ?? r?.descanso)
    routines.push({ id, owner, name, days, exercises, rest: rest ? Math.min(600, Math.round(rest)) : null })
  }

  // Entrenos
  const workouts: ImportResult['workouts'] = []
  const today = new Date()
  const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
  let badDates = 0
  for (const w of arr(o.workouts ?? o.entrenos ?? o.historial)) {
    const date = toDate(w?.date ?? w?.fecha)
    if (!date || date > todayStr) {
      badDates++
      continue
    }
    const routineKey = w?.routine ?? w?.rutina
    const routineId = routineKey != null ? (keyToId.get(String(routineKey)) ?? null) : null
    const name = str(w?.name ?? w?.nombre, 60) || routines.find((r) => r.id === routineId)?.name || 'Entreno'
    const entries: Entry[] = []
    const es = arr(w?.entries ?? w?.ejercicios ?? w?.exercises)
    if (es.length > 40) warnings.push(`El entreno del ${date} tiene ${es.length} ejercicios: solo caben 40.`)
    for (const e of es.slice(0, 40)) {
      const en = exName(e?.name ?? e?.nombre)
      if (!en) continue
      const group = groupFor(en, e?.group ?? e?.grupo)
      if (isCardio(en, group, e)) {
        entries.push({ name: en, group: 'cardio', sets: [], minutes: toNum(e?.minutes ?? e?.minutos), km: toNum(e?.km), incline: toNum(e?.incline ?? e?.inclinacion), speed: toNum(e?.speed ?? e?.velocidad) })
        continue
      }
      let sets = arr(e?.sets ?? e?.series).map((s) => ({
        kg: toNum(s?.kg ?? s?.peso),
        reps: toNum(s?.reps ?? s?.repeticiones ?? s?.seconds ?? s?.segundos),
        done: true,
        ...(s?.warmup === true || s?.calentamiento === true ? { warmup: true } : {}),
      }))
      // Forma corta: «sets: 3, reps: 10, kg: 40».
      if (!sets.length && toNum(e?.sets ?? e?.series)) {
        const n = Math.min(20, Math.round(toNum(e?.sets ?? e?.series)!))
        sets = Array.from({ length: n }, () => ({ kg: toNum(e?.kg ?? e?.peso), reps: toNum(e?.reps ?? e?.repeticiones), done: true }))
      }
      sets = sets.filter((s) => s.reps !== null || s.kg !== null).slice(0, 20)
      if (!sets.length) continue
      const effort = toNum(e?.effort ?? e?.esfuerzo)
      entries.push({ name: en, group, sets, minutes: null, km: null, ...(effort === 1 || effort === 2 || effort === 3 ? { effort } : {}), ...(e?.timed === true || findExercise(en)?.measure === 'time' ? { timed: true } : {}) })
    }
    if (!entries.length) continue
    let id = `imp-${owner}-${date}-${slug(name)}`
    for (let i = 2; usedIds.has(id); i++) id = `imp-${owner}-${date}-${slug(name)}-${i}`
    usedIds.add(id)
    const duration = toNum(w?.duration ?? w?.duracion ?? w?.minutos)
    workouts.push({ id, owner, date, routineId, name, entries, notes: str(w?.notes ?? w?.notas, 1000), duration: duration ? Math.round(duration) : null })
  }
  if (badDates) warnings.push(`${badDates} ${badDates === 1 ? 'entreno no tiene' : 'entrenos no tienen'} una fecha válida (o es futura) y no se importan.`)
  workouts.sort((a, b) => a.date.localeCompare(b.date))

  // Plan
  const p = o.plan
  let plan: ImportResult['plan'] = null
  if (p && typeof p === 'object') {
    const days = [...new Set(arr(p.days ?? p.dias).map(toDay).filter((d): d is number => d !== null))].sort()
    const goal = toNum(p.goal ?? p.objetivo)
    const rotation = arr(p.rotation ?? p.rotacion).map((k) => keyToId.get(String(k))).filter((x): x is string => !!x)
    if (days.length || goal !== null || rotation.length) plan = { days, goal: goal === null ? null : Math.min(7, Math.round(goal)), rotation }
  }

  return { routines, workouts, plan, unknown: [...unknown], warnings }
}

/** Instrucciones para pegar en ChatGPT (en la conversación donde está la rutina). */
export const CHATGPT_PROMPT = `Quiero pasar mi rutina de gimnasio y mi historial de entrenos a otra app. Con todo lo que hemos hablado en esta conversación, dámelo en este formato JSON, y responde SOLO con el JSON (sin explicaciones):

{
  "routines": [
    {
      "key": "dia1",
      "name": "Día 1 · Pecho y tríceps",
      "days": ["lunes"],
      "rest": 90,
      "exercises": [
        { "name": "Press de banca", "group": "pecho", "sets": 4, "reps": 10, "kgs": [60, 60, 65, 65] },
        { "name": "Plancha", "group": "core", "sets": 3, "seconds": 45 },
        { "name": "Cinta", "group": "cardio", "minutes": 20, "incline": 5 }
      ]
    }
  ],
  "workouts": [
    {
      "date": "2026-11-28",
      "routine": "dia1",
      "duration": 65,
      "notes": "",
      "entries": [
        { "name": "Press de banca", "group": "pecho", "sets": [ { "kg": 60, "reps": 10 }, { "kg": 65, "reps": 8 } ] },
        { "name": "Cinta", "group": "cardio", "minutes": 20, "km": 2.4 }
      ]
    }
  ],
  "plan": { "days": ["lunes", "martes", "jueves", "viernes"], "goal": 4, "rotation": ["dia1"] }
}

Reglas:
- Nombres de ejercicio en español, los habituales del gimnasio (p. ej. «Press de banca», «Jalón al pecho», «Prensa de piernas», «Curl de bíceps con mancuernas»).
- "group" solo puede ser: pecho, espalda, pierna, gluteo, hombro, biceps, triceps, core, cardio u otro.
- "days": lunes, martes, miércoles, jueves, viernes, sábado o domingo (vacío si la rutina no tiene día fijo).
- "rest" = segundos de descanso entre series. "kgs" = kilos de cada serie. Para ejercicios por tiempo usa "seconds" en vez de "reps".
- "workouts": un elemento por cada día que entrené, con la fecha en formato AAAA-MM-DD y lo que hice en cada serie (kilos y repeticiones reales). Si no hay historial, deja "workouts": [].
- "routine" en cada entreno = la "key" de la rutina que hice ese día.
- No inventes datos: si no sabes algo, quítalo.`
