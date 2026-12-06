import { useEffect, useMemo, useState } from 'react'
import { arrayRemove, arrayUnion, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where, type Query } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { GROUPS, type BodyLog, type Entry, type MuscleGroup, type Routine, type Workout } from '../lib/fitness'
import type { Athlete as PersonId } from '../lib/fitness'
import { parsePlan, type TrainingPlan } from '../lib/training'
import { parseChallenge, type Challenge } from '../lib/challenges'
import { buildExercises, parseCustomExercise, type CustomExercise } from '../lib/exercises'

const routines = collection(db, 'routines')
const workouts = collection(db, 'workouts')
const bodyLogs = collection(db, 'bodyLogs')
const exercises = collection(db, 'exercises')
const favsDoc = doc(db, 'config', 'exerciseFavs')
const trainingDoc = doc(db, 'config', 'training')
const challenges = collection(db, 'challenges')

const owner = (v: unknown): PersonId => (v === 'kitos' || v === 'maria' ? v : 'nita')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const group = (v: unknown): MuscleGroup => (typeof v === 'string' && v in GROUPS ? (v as MuscleGroup) : 'otro')
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])

function useCollection<T>(ref: Query, parse: (id: string, x: Record<string, any>) => T, key?: string) {
  const [list, setList] = useState<T[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(
    () =>
      onSnapshot(ref, (snap) => {
        setList(snap.docs.map((d) => parse(d.id, d.data())))
        setLoading(false)
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key ?? ref],
  )
  return { list, loading }
}

const parseEntry = (e: any): Entry => ({
  name: typeof e?.name === 'string' ? e.name : '',
  group: group(e?.group),
  sets: arr(e?.sets).map((s) => ({
    kg: num(s?.kg),
    reps: num(s?.reps),
    done: s?.done === true,
    ...(s?.warmup === true ? { warmup: true } : {}),
  })),
  minutes: num(e?.minutes),
  km: num(e?.km),
  incline: num(e?.incline),
  speed: num(e?.speed),
  effort: e?.effort === 1 || e?.effort === 2 || e?.effort === 3 ? e.effort : null,
  targetReps: num(e?.targetReps),
  rest: num(e?.rest),
  timed: e?.timed === true,
})

export function useRoutines() {
  const { list, loading } = useCollection(
    routines,
    (id, x): Routine => ({
      id,
      owner: owner(x.owner),
      name: x.name ?? '',
      days: arr(x.days).filter((d) => typeof d === 'number'),
      exercises: arr(x.exercises).map((e) => ({
        name: e?.name ?? '',
        group: group(e?.group),
        sets: num(e?.sets) ?? 3,
        reps: num(e?.reps) ?? 10,
        kgs: arr(e?.kgs).map((k) => num(k) ?? 0),
        minutes: num(e?.minutes),
        incline: num(e?.incline),
        timed: e?.timed === true,
      })),
      rest: num(x.rest),
    }),
  )
  return {
    routines: list.sort((a, b) => a.name.localeCompare(b.name, 'es')),
    loading,
  }
}

export function useWorkouts() {
  const { list, loading } = useCollection(
    workouts,
    (id, x): Workout => ({
      id,
      owner: owner(x.owner),
      date: typeof x.date === 'string' ? x.date : '1970-01-01',
      routineId: typeof x.routineId === 'string' ? x.routineId : null,
      name: x.name ?? '',
      entries: arr(x.entries).map(parseEntry),
      notes: x.notes ?? '',
      duration: num(x.duration),
      ...(x.deload === true ? { deload: true } : {}),
      with: x.with === 'nita' || x.with === 'kitos' || x.with === 'maria' ? x.with : null,
    }),
  )
  return {
    workouts: list.sort((a, b) => b.date.localeCompare(a.date)),
    loading,
  }
}

/** Peso y medidas: cada uno solo ve los suyos (las reglas no dejan leer los de la pareja). */
export function useBodyLogs(me: PersonId) {
  const q = useMemo(() => query(bodyLogs, where('owner', '==', me)), [me])
  const { list, loading } = useCollection(
    q,
    (id, x): BodyLog => ({
      id,
      owner: owner(x.owner),
      date: typeof x.date === 'string' ? x.date : '1970-01-01',
      kg: num(x.kg),
      waist: num(x.waist),
      chest: num(x.chest),
      hip: num(x.hip),
      arm: num(x.arm),
      thigh: num(x.thigh),
    }),
    me,
  )
  return { logs: list.sort((a, b) => a.date.localeCompare(b.date)), loading }
}

/** Guarda (sin esperar: funciona sin conexión). Devuelve el id. */
function save<T extends { id?: string }>(ref: typeof routines, item: T, onError: (m: string) => void): string {
  const { id, ...rest } = item
  // Firestore no admite «undefined»: el viaje por JSON los quita (aquí no hay fechas ni Timestamps).
  const data = JSON.parse(JSON.stringify(rest))
  const d = id ? doc(ref, id) : doc(ref)
  setDoc(d, { ...data, updatedAt: serverTimestamp() }).catch((e: Error) => onError(e.message))
  return d.id
}
export const saveRoutine = (r: Omit<Routine, 'id'> & { id?: string }, onError: (m: string) => void) => save(routines, r, onError)
export const saveWorkout = (w: Omit<Workout, 'id'> & { id?: string }, onError: (m: string) => void) => save(workouts, w, onError)
export const saveBodyLog = (l: Omit<BodyLog, 'id'> & { id?: string }, onError: (m: string) => void) => save(bodyLogs, l, onError)
export const deleteRoutine = (id: string) => deleteDoc(doc(routines, id))
export const deleteWorkout = (id: string) => deleteDoc(doc(workouts, id))
export const deleteBodyLog = (id: string) => deleteDoc(doc(bodyLogs, id))

// ─── Base de ejercicios: los vuestros (y vuestras fotos de las máquinas) y los favoritos de cada uno ───

const isGroup = (v: unknown): v is MuscleGroup => typeof v === 'string' && v in GROUPS

export function useExercises(me: PersonId) {
  const { list: custom } = useCollection(exercises, (id, x) => parseCustomExercise(id, x, isGroup))
  const [favs, setFavs] = useState<string[]>([])
  useEffect(
    () =>
      onSnapshot(favsDoc, (d) => {
        const v = d.data()?.[me]
        setFavs(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
      }),
    [me],
  )
  const all = useMemo(() => buildExercises(custom), [custom])
  return { exercises: all, custom, favs }
}

export function toggleFavExercise(me: PersonId, id: string, on: boolean, onError: (m: string) => void) {
  setDoc(favsDoc, { [me]: on ? arrayUnion(id) : arrayRemove(id) }, { merge: true }).catch((e: Error) => onError(e.message))
}
export const saveCustomExercise = (e: Omit<CustomExercise, 'id'> & { id?: string }, onError: (m: string) => void) =>
  save(exercises as typeof routines, e, onError)
export const deleteCustomExercise = (id: string) => deleteDoc(doc(exercises, id))

// ─── Plan de entreno de cada uno (config/training): días, objetivo semanal, rotación y avisos ───

/** null = aún no lo ha configurado. */
export function useTrainingPlans(): Record<PersonId, TrainingPlan | null> {
  const [plans, setPlans] = useState<Record<PersonId, TrainingPlan | null>>({ nita: null, kitos: null, maria: null })
  useEffect(
    () =>
      onSnapshot(trainingDoc, (d) => {
        const x = d.data() ?? {}
        setPlans({ nita: x.nita ? parsePlan(x.nita) : null, kitos: x.kitos ? parsePlan(x.kitos) : null, maria: x.maria ? parsePlan(x.maria) : null })
      }),
    [],
  )
  return plans
}
export function saveTrainingPlan(me: PersonId, plan: TrainingPlan, onError: (m: string) => void) {
  setDoc(trainingDoc, { [me]: plan }, { merge: true }).catch((e: Error) => onError(e.message))
}

// ─── Retos entre vosotros (colección challenges): los ven todos; cada uno crea y borra los suyos ───

export function useChallenges() {
  const { list, loading } = useCollection(challenges, (id, x) => parseChallenge(id, x))
  return { challenges: list.sort((a, b) => b.to.localeCompare(a.to)), loading }
}
export const saveChallenge = (c: Omit<Challenge, 'id'> & { id?: string }, onError: (m: string) => void) =>
  save(challenges as typeof routines, c, onError)
export const deleteChallenge = (id: string) => deleteDoc(doc(challenges, id))
