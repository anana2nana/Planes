import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setsText, volume, workoutText } from '../src/lib/workoutText.ts'
import type { Workout } from '../src/lib/fitness.ts'

const w = (over: Partial<Workout>): Workout => ({ id: 'x', owner: 'kitos', date: '2026-12-07', routineId: null, name: 'Día 1', entries: [], notes: '', duration: null, ...over })

test('series con kilos, calentamiento, por tiempo y cardio', () => {
  assert.equal(
    setsText({ name: 'Prensa', group: 'piernas', minutes: null, km: null, sets: [{ kg: 40, reps: 10, done: true, warmup: true }, { kg: 80, reps: 12, done: true }, { kg: 80, reps: 10, done: true }, { kg: 85, reps: 8, done: false }] }),
    '(calentamiento 40 kg × 10), 80 kg × 12, 80 kg × 10',
  )
  assert.equal(setsText({ name: 'Plancha', group: 'abdomen', timed: true, minutes: null, km: null, sets: [{ kg: null, reps: 45, done: true }] }), '45 s')
  assert.equal(setsText({ name: 'Flexiones', group: 'pecho', minutes: null, km: null, sets: [{ kg: null, reps: 15, done: true }] }), '15 reps')
  assert.equal(setsText({ name: 'Cinta', group: 'cardio', minutes: 35, km: 2.5, incline: 8, sets: [] }), '35 min · 2,5 km · 8 % inclinación')
})

test('tabla con la vez anterior, volumen y notas', () => {
  const prev = w({ id: 'p', date: '2026-12-01', entries: [{ name: 'Prensa', group: 'piernas', minutes: null, km: null, sets: [{ kg: 75, reps: 12, done: true }] }] })
  const now = w({ duration: 55, notes: 'Me dolía | la rodilla', entries: [{ name: 'Prensa de piernas sentado', group: 'piernas', minutes: null, km: null, effort: 3, sets: [{ kg: 80, reps: 12, done: true }, { kg: 80, reps: 10, done: true }] }] })
  assert.equal(volume(now), 1760)
  const t = workoutText(now, [prev, now, w({ id: 'o', owner: 'nita', date: '2026-12-02', entries: prev.entries })])
  const lines = t.split('\n')
  assert.match(lines[0], /^Entreno de Kitos · lunes, 7 de diciembre de 2026/)
  assert.equal(lines[1], 'Día 1 · 55 min · 2 series · 1.760 kg movidos')
  assert.equal(lines[3], '| Ejercicio | Series | ¿Cómo de duro? | La vez anterior |')
  assert.equal(lines[5], '| Prensa de piernas sentado | 80 kg × 12, 80 kg × 10 | muy duro | 75 kg × 12 (01/12) |')
  assert.equal(lines.at(-1), 'Notas: Me dolía | la rodilla')
})
