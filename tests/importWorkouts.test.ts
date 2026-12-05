import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildImport, extractJson, toDate, toDay, toGroup, toNum } from '../src/lib/importWorkouts.ts'

test('lectura con manga ancha', () => {
  assert.equal(toGroup('Glúteos'), 'gluteo')
  assert.equal(toGroup('Abdominales'), 'core')
  assert.equal(toGroup('piernas'), 'pierna')
  assert.equal(toGroup('cosa'), null)
  assert.deepEqual(['lunes', 'Mié', 'X', 'sábado', 0, 7, 'D', 'xx'].map(toDay), [1, 3, 3, 6, 0, 0, 0, null])
  assert.equal(toDate('28/11/2026'), '2026-11-28')
  assert.equal(toDate('2026-1-5'), '2026-01-05')
  assert.equal(toDate('31/02/2026'), null)
  assert.equal(toNum('42,5 kg'), 42.5)
  assert.equal(toNum('nada'), null)
  assert.deepEqual(extractJson('Aquí tienes:\n```json\n{"a": 1}\n```\n¡Suerte!'), { a: 1 })
  assert.throws(() => extractJson('{"a": '), /no está completo/)
  assert.throws(() => extractJson('hola'), /No encuentro/)
})

const data = {
  routines: [
    {
      key: 'dia1',
      name: 'Día 1 · Pecho',
      days: ['lunes', 'jueves'],
      rest: '90 s',
      exercises: [
        { name: 'Press de banca', group: 'pecho', sets: 4, reps: 10, kgs: [60, '60', '65 kg', 65] },
        { name: 'Plancha', group: 'core', sets: 3, seconds: 45 },
        { name: 'Cinta', group: 'cardio', minutes: 20, incline: 5 },
        { name: 'Máquina inventada', sets: 3, reps: 12 },
      ],
    },
    { name: 'Día 1 · Pecho', exercises: [] },
  ],
  workouts: [
    {
      date: '28/11/2026',
      routine: 'dia1',
      duration: '65 min',
      entries: [
        { name: 'Press de banca', sets: [{ kg: 30, reps: 10, warmup: true }, { kg: 60, reps: 10 }, { kg: 65, reps: 8 }] },
        { name: 'Cinta', group: 'cardio', minutes: 20, km: 2.4 },
        { name: 'Jalón al pecho', sets: 3, reps: 10, kg: 40 },
        { name: 'Sin series', sets: [] },
      ],
    },
    { date: '2099-01-01', entries: [{ name: 'Press de banca', sets: 3, reps: 10 }] },
    { date: 'ayer', entries: [] },
  ],
  plan: { days: ['L', 'M', 'J', 'V'], goal: 4, rotation: ['dia1', 'otra'] },
}

test('rutinas, entrenos y plan con ids fijos', () => {
  const r = buildImport(data, 'kitos')
  assert.equal(r.routines.length, 2)
  const [d1, d1b] = r.routines
  assert.equal(d1.id, 'imp-kitos-dia-1-pecho')
  assert.equal(d1b.id, 'imp-kitos-dia-1-pecho-2')
  assert.deepEqual(d1.days, [1, 4])
  assert.equal(d1.rest, 90)
  assert.deepEqual(d1.exercises[0].kgs, [60, 60, 65, 65])
  assert.equal(d1.exercises[1].timed, true)
  assert.equal(d1.exercises[1].reps, 45)
  assert.equal(d1.exercises[2].group, 'cardio')
  assert.equal(d1.exercises[2].minutes, 20)
  assert.equal(d1.exercises[3].group, 'otro')
  assert.equal(r.workouts.length, 1)
  const w = r.workouts[0]
  assert.equal(w.id, 'imp-kitos-2026-11-28-dia-1-pecho')
  assert.equal(w.routineId, d1.id)
  assert.equal(w.name, 'Día 1 · Pecho')
  assert.equal(w.duration, 65)
  assert.equal(w.entries.length, 3)
  assert.deepEqual(w.entries[0].sets, [{ kg: 30, reps: 10, done: true, warmup: true }, { kg: 60, reps: 10, done: true }, { kg: 65, reps: 8, done: true }])
  assert.equal(w.entries[1].km, 2.4)
  assert.equal(w.entries[2].group, 'espalda') // de la base
  assert.equal(w.entries[2].sets.length, 3)
  assert.deepEqual(r.plan, { days: [1, 2, 4, 5], goal: 4, rotation: [d1.id] })
  assert.deepEqual(r.unknown.sort(), ['Máquina inventada', 'Sin series'])
  assert.match(r.warnings.join(' '), /2 entrenos no tienen una fecha válida/)
  // Lo mismo dos veces = los mismos ids (no duplica).
  assert.deepEqual(buildImport(data, 'kitos').workouts.map((x) => x.id), r.workouts.map((x) => x.id))
})

test('cambiar un nombre por el de la base', () => {
  const r = buildImport(data, 'kitos', { 'Máquina inventada': 'Hip thrust con barra' })
  assert.equal(r.routines[0].exercises[3].name, 'Hip thrust con barra')
  assert.equal(r.routines[0].exercises[3].group, 'gluteo')
  assert.ok(!r.unknown.includes('Máquina inventada'))
})
