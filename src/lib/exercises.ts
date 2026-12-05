// Base de ejercicios: catálogo (src/lib/exerciseDb.ts, generado) + los vuestros (colección `exercises`).
// Puro y testeado (tests/exercises.test.ts).

import type { MuscleGroup } from './fitness.ts'
import { EXERCISE_DB } from './exerciseDb.ts'

export type Equipment = 'maquina' | 'polea' | 'mancuernas' | 'barra' | 'corporal' | 'banda' | 'kettlebell' | 'fitball' | 'cardio' | 'otro'
export const EQUIPMENT: Record<Equipment, { label: string; emoji: string }> = {
  maquina: { label: 'Máquina', emoji: '⚙️' },
  polea: { label: 'Polea', emoji: '🪢' },
  mancuernas: { label: 'Mancuernas', emoji: '🏋️' },
  barra: { label: 'Barra', emoji: '➖' },
  corporal: { label: 'Sin peso', emoji: '🙆' },
  banda: { label: 'Goma', emoji: '🎗️' },
  kettlebell: { label: 'Kettlebell', emoji: '🔔' },
  fitball: { label: 'Fitball', emoji: '⚪' },
  cardio: { label: 'Cardio', emoji: '🏃' },
  otro: { label: 'Otro', emoji: '✨' },
}
export const EQUIPMENT_ORDER = Object.keys(EQUIPMENT) as Equipment[]

export const MUSCLES: Record<string, string> = {
  abdomen: 'Abdomen',
  abductores: 'Abductores',
  aductores: 'Aductores',
  antebrazos: 'Antebrazos',
  biceps: 'Bíceps',
  cuadriceps: 'Cuádriceps',
  cuello: 'Cuello',
  dorsales: 'Dorsales',
  espalda: 'Espalda media',
  gemelos: 'Gemelos',
  gluteos: 'Glúteos',
  hombros: 'Hombros',
  isquios: 'Isquios (femoral)',
  lumbares: 'Lumbares',
  pecho: 'Pecho',
  trapecio: 'Trapecio',
  triceps: 'Tríceps',
}

/** reps = series × repeticiones con kilos · time = segundos (plancha) · cardio = minutos y km. */
export type Measure = 'reps' | 'time' | 'cardio'

/** Un ejercicio del catálogo (tal cual está en exerciseDb.ts). */
export interface ExerciseInfo {
  id: string
  name: string
  group: MuscleGroup
  equipment: Equipment
  muscles: string[]
  secondary: string[]
  measure: Measure
  level: string
  /** Si tiene fotos en public/ex/<id>/0.webp y 1.webp. */
  img: boolean
  aliases?: string[]
  tip?: string
  /** Del resto de la base (sin consejo): salen después de los elegidos. */
  more?: boolean
}

/** Documento de la colección `exercises`: un ejercicio vuestro, o (con `base`) vuestra foto/nota de uno del catálogo. */
export interface CustomExercise {
  id: string
  /** Id del catálogo si esto solo le pone vuestra foto o nota a un ejercicio que ya existe. */
  base: string | null
  name: string
  group: MuscleGroup
  equipment: Equipment
  measure: Measure
  /** Foto (data URL pequeña) de la máquina de vuestro gimnasio. */
  photo: string | null
  note: string
  by: string
}

/** Lo que usa la app: catálogo con vuestras fotos y notas, más vuestros ejercicios. */
export interface Exercise extends ExerciseInfo {
  photo: string | null
  note: string
  custom: boolean
}

/** Minúsculas, sin tildes y sin espacios de más. */
export function normName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9ñ()]+/g, ' ')
    .trim()
}

const fromInfo = (e: ExerciseInfo): Exercise => ({ ...e, photo: null, note: '', custom: false })
const CATALOG_LIST: Exercise[] = EXERCISE_DB.map(fromInfo)

/** Catálogo + lo vuestro. Los ejercicios vuestros van primero (son los de vuestro gimnasio). */
export function buildExercises(custom: CustomExercise[] = []): Exercise[] {
  const over = new Map(custom.filter((c) => c.base).map((c) => [c.base!, c]))
  const base = EXERCISE_DB.map((e) => {
    const o = over.get(e.id)
    return o ? { ...fromInfo(e), photo: o.photo, note: o.note } : fromInfo(e)
  })
  const own: Exercise[] = custom
    .filter((c) => !c.base)
    .map((c) => ({
      id: c.id,
      name: c.name,
      group: c.group,
      equipment: c.equipment,
      muscles: [],
      secondary: [],
      measure: c.measure,
      level: 'beginner',
      img: false,
      photo: c.photo,
      note: c.note,
      custom: true,
    }))
  return [...own.sort((a, b) => a.name.localeCompare(b.name, 'es')), ...base]
}

// Índice por nombre y alias (del catálogo, que es fijo).
const BY_NAME = new Map<string, ExerciseInfo>()
for (const e of EXERCISE_DB) for (const n of [e.name, ...(e.aliases ?? [])]) if (!BY_NAME.has(normName(n))) BY_NAME.set(normName(n), e)

/** Busca un ejercicio por su nombre o por un alias («Prensa», «Extensión de codo (polea)»…). */
export function findExercise(name: string, list: Exercise[] = CATALOG_LIST): Exercise | null {
  const n = normName(name)
  if (!n) return null
  const own = list.find((e) => e.custom && normName(e.name) === n)
  if (own) return own
  const info = BY_NAME.get(n)
  return info ? (list.find((e) => e.id === info.id) ?? fromInfo(info)) : null
}

/** Clave para comparar ejercicios en el historial: «Prensa» y «Prensa de piernas» son el mismo. */
export function exerciseKey(name: string): string {
  const info = BY_NAME.get(normName(name))
  return info ? info.id : normName(name)
}

/** Foto para la lista: la vuestra si hay; si no, la del catálogo. */
export function photoOf(e: Pick<Exercise, 'id' | 'photo' | 'img'>, frame: 0 | 1 = 0): string | null {
  if (e.photo) return e.photo
  return e.img ? `/ex/${e.id}/${frame}.webp` : null
}

export interface ExerciseFilter {
  q?: string
  group?: MuscleGroup | null
  equipment?: Equipment | null
  /** Solo estos ids (favoritos). */
  only?: string[] | null
}

/** Buscar y filtrar: lo que empieza por lo escrito primero, luego lo que lo contiene (nombre, alias o músculo). */
export function searchExercises(list: Exercise[], f: ExerciseFilter): Exercise[] {
  const q = normName(f.q ?? '')
  const words = q.split(' ').filter(Boolean)
  const only = f.only ? new Set(f.only) : null
  const scored: { e: Exercise; s: number; i: number }[] = []
  list.forEach((e, i) => {
    if (f.group && e.group !== f.group) return
    if (f.equipment && e.equipment !== f.equipment) return
    if (only && !only.has(e.id)) return
    if (!words.length) return scored.push({ e, s: 0, i })
    const name = normName(e.name)
    const extra = [...(e.aliases ?? []), ...e.muscles.map((m) => MUSCLES[m] ?? m), EQUIPMENT[e.equipment].label].map(normName).join(' | ')
    if (!words.every((w) => name.includes(w) || extra.includes(w))) return
    const s = name.startsWith(q) ? 3 : name.includes(q) ? 2 : words.every((w) => name.includes(w)) ? 1 : 0
    scored.push({ e, s, i })
  })
  return scored.sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.e)
}

/** Ejercicios parecidos para cambiar uno por otro: mismo grupo, mejor si mueven el mismo músculo. */
export function similarExercises(list: Exercise[], ex: Pick<Exercise, 'id' | 'group' | 'muscles' | 'secondary' | 'equipment' | 'measure'>, n = 8): Exercise[] {
  return list
    .filter((e) => e.id !== ex.id && e.group === ex.group && (e.measure === 'cardio') === (ex.measure === 'cardio'))
    .map((e, i) => {
      let s = 0
      if (e.muscles[0] && e.muscles[0] === ex.muscles[0]) s += 4
      s += e.muscles.filter((m) => ex.muscles.includes(m)).length
      s += e.secondary.filter((m) => ex.secondary.includes(m)).length * 0.5
      if (e.equipment === ex.equipment) s += 0.5
      if (e.custom) s += 0.25
      if (!e.more) s += 1.5
      return { e, s, i }
    })
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .slice(0, n)
    .map((x) => x.e)
}

/** Texto corto de debajo del nombre: «Máquina · Cuádriceps, glúteos». */
export function exerciseFacts(e: Pick<Exercise, 'equipment' | 'muscles'>): string {
  const m = e.muscles.map((x, i) => (i ? (MUSCLES[x] ?? x).toLowerCase() : (MUSCLES[x] ?? x)))
  return [EQUIPMENT[e.equipment].label, m.join(', ')].filter(Boolean).join(' · ')
}

/** Leer un documento de `exercises` con valores seguros. */
export function parseCustomExercise(id: string, x: Record<string, unknown>, isGroup: (v: unknown) => v is MuscleGroup): CustomExercise {
  const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
  return {
    id,
    base: typeof x.base === 'string' && EXERCISE_DB.some((e) => e.id === x.base) ? x.base : null,
    name: s(x.name, 80) || 'Ejercicio',
    group: isGroup(x.group) ? x.group : 'otro',
    equipment: typeof x.equipment === 'string' && x.equipment in EQUIPMENT ? (x.equipment as Equipment) : 'otro',
    measure: x.measure === 'time' || x.measure === 'cardio' ? x.measure : 'reps',
    photo: typeof x.photo === 'string' && x.photo.startsWith('data:image/') ? x.photo : null,
    note: s(x.note, 500),
    by: s(x.by, 20),
  }
}
