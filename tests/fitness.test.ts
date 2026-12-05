import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bestSet,
  deloadEntry,
  doneSets,
  kgStep,
  kgsText,
  parseKgs,
  platesPerSide,
  suggestNext,
  warmupKg,
  groupOf,
  groupsThisWeek,
  isRecord,
  lastTime,
  newEntry,
  routineForToday,
  startFromRoutine,
  streak,
  summarize,
  weightTrend,
  type BodyLog,
  type Routine,
  type Workout,
} from '../src/lib/fitness.ts'

const set = (kg: number | null, reps: number, done = true) => ({
  kg,
  reps,
  done,
})
const w = (id: string, date: string, entries: Workout['entries'], owner: 'nita' | 'kitos' = 'kitos'): Workout => ({
  id,
  owner,
  date,
  routineId: null,
  name: 'x',
  entries,
  notes: '',
  duration: null,
})
const press = (sets: ReturnType<typeof set>[]) => ({
  name: 'Press banca',
  group: 'pecho' as const,
  sets,
  minutes: null,
  km: null,
})

const history = [
  w('a', '2026-09-28', [press([set(40, 10), set(40, 10), set(40, 8)])]),
  w('b', '2026-10-05', [press([set(42.5, 10), set(45, 8), set(45, 6, false)])]),
  w('c', '2026-10-07', [
    { name: 'Correr', group: 'cardio', sets: [], minutes: 30, km: 5 },
    {
      name: 'Sentadilla',
      group: 'pierna',
      sets: [set(60, 8)],
      minutes: null,
      km: null,
    },
  ]),
]

test('salud: grupo de un ejercicio del catálogo', () => {
  assert.equal(groupOf('press banca'), 'pecho')
  assert.equal(groupOf('Hip thrust'), 'gluteo')
  assert.equal(groupOf('Mi invento'), null)
})

test('salud: la última vez y su resumen', () => {
  const last = lastTime(history, 'press banca')
  assert.equal(last?.date, '2026-10-05')
  assert.equal(summarize(last!.entry), '10, 8 · 42,5–45 kg') // la serie sin marcar no cuenta
  assert.equal(summarize(history[0].entries[0]), '10, 10, 8 · 40 kg')
  assert.equal(summarize(press([set(40, 10), set(40, 10), set(40, 10)])), '3×10 · 40 kg')
  assert.equal(summarize(history[2].entries[0]), '30 min · 5 km')
  assert.equal(lastTime(history, 'press banca', '2026-10-05')?.date, '2026-09-28')
  assert.equal(lastTime(history, 'Remo'), null)
})

test('salud: mejor marca y récord', () => {
  assert.deepEqual(bestSet(history, 'Press banca'), {
    kg: 45,
    reps: 8,
    date: '2026-10-05',
  })
  const today = w('d', '2026-10-09', [press([set(47.5, 5)])])
  assert.ok(isRecord([...history, today], today, today.entries[0]))
  assert.ok(!isRecord(history, history[1], press([set(40, 10)])))
})

test('salud: empezar desde la rutina con los kilos de la última vez', () => {
  const r = {
    id: 'r1',
    name: 'Pecho y tríceps',
    exercises: [
      { name: 'Press banca', group: 'pecho' as const, sets: 3, reps: 10 },
      { name: 'Correr', group: 'cardio' as const, sets: 1, reps: 1 },
      { name: 'Fondos', group: 'triceps' as const, sets: 4, reps: 12 },
    ],
  }
  const s = startFromRoutine(r, 'kitos', '2026-10-09', history)
  assert.equal(s.name, 'Pecho y tríceps')
  assert.deepEqual(s.entries[0].sets, [set(42.5, 10, false), set(45, 8, false), set(45, 8, false)])
  assert.deepEqual([s.entries[1].minutes, s.entries[1].km], [30, 5])
  assert.deepEqual(s.entries[2].sets, Array(4).fill(set(null, 12, false)))
  assert.equal(newEntry('Remo', 'espalda', []).sets.length, 3)
  assert.equal(startFromRoutine(null, 'nita', '2026-10-09', []).name, 'Entreno libre')
})

test('salud: la semana, lo que toca hoy y la racha', () => {
  const g = groupsThisWeek(history, '2026-10-09')
  assert.deepEqual([...g.keys()].sort(), ['cardio', 'pecho', 'pierna'])
  const routines: Routine[] = [
    { id: '1', owner: 'kitos', name: 'Pierna', days: [5], exercises: [] },
    { id: '2', owner: 'nita', name: 'Full body', days: [1, 4], exercises: [] },
  ]
  assert.equal(routineForToday(routines, history, 'kitos', '2026-10-09')?.name, 'Pierna') // viernes
  assert.equal(routineForToday(routines, history, 'nita', '2026-10-09'), null)
  assert.equal(routineForToday(routines, [...history, w('z', '2026-10-09', [])], 'kitos', '2026-10-09'), null)
  assert.deepEqual(streak(history, '2026-10-09'), { thisWeek: 2, weeks: 2 })
  assert.deepEqual(streak(history, '2026-10-13'), { thisWeek: 0, weeks: 2 })
  assert.deepEqual(streak(history, '2026-10-20'), { thisWeek: 0, weeks: 0 })
})

test('salud: tendencia del peso', () => {
  const log = (date: string, kg: number | null): BodyLog => ({
    id: date,
    owner: 'nita',
    date,
    kg,
    waist: null,
    chest: null,
    hip: null,
    arm: null,
    thigh: null,
  })
  const logs = [log('2026-08-20', 62), log('2026-09-05', 61.4), log('2026-10-01', null), log('2026-10-08', 60.6)]
  assert.deepEqual(weightTrend(logs, '2026-10-09'), {
    last: { date: '2026-10-08', kg: 60.6 },
    change: -0.8,
    since: '2026-09-05',
  })
  assert.deepEqual(weightTrend([log('2026-10-08', 60)], '2026-10-09'), {
    last: { date: '2026-10-08', kg: 60 },
    change: null,
    since: null,
  })
  assert.equal(weightTrend([], '2026-10-09').last, null)
})

test('rutinas: kilos de la rutina la primera vez, cardio con inclinación y descanso', () => {
  const r = {
    id: 'r2',
    name: 'Día 1',
    rest: 60,
    exercises: [
      { name: 'Prensa de piernas', group: 'pierna' as const, sets: 3, reps: 12, kgs: [20, 20, 30] },
      { name: 'Cinta andando', group: 'cardio' as const, sets: 1, reps: 1, minutes: 10, incline: 7 },
      { name: 'Plancha', group: 'core' as const, sets: 3, reps: 30 },
    ],
  }
  const s = startFromRoutine(r, 'nita', '2026-12-05', [])
  assert.deepEqual(
    s.entries[0].sets.map((x) => [x.kg, x.reps]),
    [
      [20, 12],
      [20, 12],
      [30, 12],
    ],
  )
  assert.equal(s.entries[0].targetReps, 12)
  assert.equal(s.entries[0].rest, 60)
  assert.deepEqual([s.entries[1].minutes, s.entries[1].incline], [10, 7])
  assert.equal(s.entries[2].timed, true)
  assert.match(summarize({ ...s.entries[2], sets: [{ kg: null, reps: 30, done: true }] }), /3?1×30 s/)
  // Sin undefined (Firestore no los admite).
  assert.ok(!JSON.stringify(s, (_k, v) => (v === undefined ? '__U__' : v)).includes('__U__'))
  // Lo de la última vez manda sobre la rutina.
  const done = w('d', '2026-12-01', [{ ...s.entries[0], sets: [set(25, 12), set(25, 12), set(32.5, 12)] }], 'nita')
  assert.deepEqual(
    startFromRoutine(r, 'nita', '2026-12-05', [done]).entries[0].sets.map((x) => x.kg),
    [25, 25, 32.5],
  )
})

test('rutinas: kilos escritos a mano', () => {
  assert.deepEqual(parseKgs('20, 20, 30'), [20, 20, 30])
  assert.deepEqual(parseKgs('7,5 / 12,5 / 12,5'), [7.5, 12.5, 12.5])
  assert.deepEqual(parseKgs('20 20 30kg'), [20, 20, 30])
  assert.deepEqual(parseKgs('10,10,12'), [10, 10, 12])
  assert.deepEqual(parseKgs(''), [])
  assert.equal(kgsText([7.5, 10]), '7,5 / 10')
})

test('registro: qué probar hoy (doble progresión)', () => {
  const entry = (sets: ReturnType<typeof set>[], effort: 1 | 2 | 3 | null = 2) => ({ name: 'Prensa de piernas', group: 'pierna' as const, sets, minutes: null, km: null, effort })
  // Llegó a las 12 en todas: sube un salto.
  const up = suggestNext(entry([set(20, 12), set(20, 12), set(30, 12)]), 12, 2.5)!
  assert.equal(up.kind, 'up')
  assert.deepEqual(up.kgs, [22.5, 22.5, 32.5])
  assert.equal(up.text, 'Hoy prueba 22,5 / 22,5 / 32,5 kg')
  // Fácil: dos saltos.
  assert.deepEqual(suggestNext(entry([set(20, 12)], 1), 12, 2.5)!.kgs, [25])
  // No llegó: mantener.
  const keep = suggestNext(entry([set(20, 12), set(20, 10)]), 12, 2.5)!
  assert.equal(keep.kind, 'keep')
  assert.equal(keep.text, 'Mantén 20 kg hasta hacer 12 repeticiones en todas las series')
  // Muy duro: mantener.
  assert.equal(suggestNext(entry([set(20, 12)], 3), 12, 2.5)!.kind, 'keep')
  // Sin peso: más repeticiones (o segundos).
  assert.equal(suggestNext(entry([set(null, 15), set(null, 15)]), 15, 0)!.text, 'Hoy prueba 17 repeticiones')
  assert.equal(suggestNext({ ...entry([set(null, 30)]), timed: true }, 30, 0)!.text, 'Hoy prueba 40 segundos')
  // El calentamiento no cuenta.
  assert.equal(suggestNext(entry([{ kg: 10, reps: 5, done: true, warmup: true }, set(20, 12)]), 12, 2.5)!.kgs.length, 1)
  assert.equal(suggestNext(null, 12, 2.5), null)
  // Saltos según el material.
  assert.equal(kgStep('Prensa de piernas'), 2.5)
  assert.equal(kgStep('Curl de bíceps con mancuernas', 4), 1)
  assert.equal(kgStep('Abdominales (crunch)'), 0)
})

test('registro: calentamiento, discos y series que cuentan', () => {
  assert.equal(warmupKg(30, 2.5), 15)
  assert.equal(warmupKg(7.5, 2.5), 2.5)
  assert.equal(warmupKg(null, 2.5), null)
  assert.deepEqual(platesPerSide(62.5), { plates: [20, 1.25], left: 0 })
  assert.deepEqual(platesPerSide(20), { plates: [], left: 0 })
  assert.equal(platesPerSide(10), null)
  const e = { name: 'Prensa', group: 'pierna' as const, sets: [{ kg: 10, reps: 10, done: true, warmup: true }, set(20, 12)], minutes: null, km: null }
  assert.equal(doneSets(e).length, 1)
  assert.equal(summarize(e), '1×12 · 20 kg')
})

test('descarga: 60 % del peso (al salto de la máquina), una serie menos; cardio más corto', () => {
  const e = deloadEntry({ name: 'Press banca', group: 'pecho', sets: [{ kg: 5, reps: 10, done: false, warmup: true }, set(40, 10, true), set(42.5, 10), set(45, 8)], minutes: null, km: null })
  assert.equal(e.sets.length, 2)
  assert.ok(e.sets.every((s) => !s.done && !s.warmup))
  assert.deepEqual(e.sets.map((s) => s.kg), [22.5, 25])
  const one = deloadEntry({ name: 'Press banca', group: 'pecho', sets: [set(40, 10)], minutes: null, km: null })
  assert.equal(one.sets.length, 1)
  const c = deloadEntry({ name: 'Cinta', group: 'cardio', sets: [], minutes: 35, km: null, incline: 8 })
  assert.equal(c.minutes, 25)
  assert.equal(c.incline, 5)
  const r = startFromRoutine({ id: 'r', name: 'Día 1', exercises: [{ name: 'Press banca', group: 'pecho', sets: 3, reps: 10 }] }, 'kitos', '2026-12-07', history, true)
  assert.equal(r.deload, true)
  assert.equal(r.entries[0].sets.length, 2)
})

test('descarga: la semana siguiente vuelve a los kilos de antes', () => {
  const soft = { ...w('d', '2026-10-12', [press([set(25, 10), set(25, 10)])]), deload: true }
  const e = newEntry('Press banca', 'pecho', [...history, soft], 3, 10)
  assert.deepEqual(e.sets.map((s) => s.kg), [42.5, 45, 45])
})
