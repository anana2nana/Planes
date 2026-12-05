import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allRecords, cardioWeeks, e1rm, exerciseSeries, exercisesDone, metricsFor, monthSummary, muscleWeeks, nextMonth, prevMonth } from '../src/lib/progress.ts'
import type { Entry, Workout } from '../src/lib/fitness.ts'

const set = (kg: number | null, reps: number, done = true) => ({ kg, reps, done })
const lift = (name: string, group: Entry['group'], sets: ReturnType<typeof set>[]): Entry => ({ name, group, sets, minutes: null, km: null })
const run = (minutes: number, km: number | null = null): Entry => ({ name: 'Cinta andando', group: 'cardio', sets: [], minutes, km })
const w = (date: string, entries: Entry[], duration: number | null = 50): Workout => ({ id: date, owner: 'nita', date, routineId: null, name: 'x', notes: '', duration, entries })

const hist = [
  w('2026-11-02', [lift('Prensa', 'pierna', [set(20, 12), set(20, 12), set(30, 12)]), run(10)]),
  w('2026-11-05', [lift('Press de pecho en máquina', 'pecho', [set(7.5, 10), set(10, 10)]), lift('Abdominales (crunch)', 'core', [set(null, 15), set(null, 15)])]),
  w('2026-11-30', [lift('Prensa de piernas', 'pierna', [{ kg: 10, reps: 10, done: true, warmup: true }, set(22.5, 12), set(32.5, 12)]), run(12, 1.1)]),
  w('2026-12-03', [lift('Prensa de piernas', 'pierna', [set(32.5, 10)]), lift('Abdominales (crunch)', 'core', [set(null, 20)]), run(15, 1.4)]),
]

test('1RM estimada', () => {
  assert.equal(e1rm(100, 1), 100)
  assert.equal(e1rm(30, 12), 42)
  assert.equal(e1rm(30, 20), 42) // más de 12 no sube más
  assert.equal(e1rm(0, 10), 0)
})

test('evolución de un ejercicio (con sus nombres antiguos juntos)', () => {
  assert.deepEqual(metricsFor(hist, 'Prensa'), ['kg', 'e1rm', 'volume'])
  assert.deepEqual(metricsFor(hist, 'Abdominales (crunch)'), ['reps'])
  assert.deepEqual(metricsFor(hist, 'Cinta andando'), ['minutes', 'km'])
  assert.deepEqual(
    exerciseSeries(hist, 'Prensa de piernas', 'kg').map((p) => `${p.x} ${p.y}`),
    ['2026-11-02 30', '2026-11-30 32.5', '2026-12-03 32.5'],
  )
  // El calentamiento no suma volumen.
  assert.equal(exerciseSeries(hist, 'Prensa', 'volume')[1].y, 22.5 * 12 + 32.5 * 12)
  assert.deepEqual(
    exerciseSeries(hist, 'Cinta andando', 'km').map((p) => p.y),
    [1.1, 1.4],
  )
  const done = exercisesDone(hist)
  assert.equal(done[0].name, 'Prensa de piernas')
  assert.equal(done[0].count, 3)
})

test('récords', () => {
  const r = allRecords(hist)
  const prensa = r.find((x) => x.name === 'Prensa de piernas')!
  assert.deepEqual(prensa.best, { value: 32.5, reps: 12, date: '2026-11-30' })
  assert.equal(prensa.improvements, 1)
  assert.equal(prensa.e1rm?.value, 45.5)
  assert.equal(r[0].lastImproved, '2026-12-03') // las mejoras más recientes, primero
  const abs = r.find((x) => x.name.startsWith('Abdominales'))!
  assert.deepEqual([abs.best.value, abs.best.reps, abs.lastImproved], [20, null, '2026-12-03'])
  assert.equal(r.find((x) => x.cardio)!.best.value, 15)
})

test('músculos por semana', () => {
  const m = muscleWeeks(hist, '2026-12-05', 6)
  assert.equal(m.weeks.length, 6)
  assert.equal(m.weeks[5], '2026-11-30')
  const pierna = m.rows.find((r) => r.group === 'pierna')!
  assert.deepEqual(pierna.counts, [0, 3, 0, 0, 0, 3])
  assert.ok(!m.rows.some((r) => r.group === 'cardio'))
  assert.deepEqual(
    m.rows.map((r) => r.group),
    ['pecho', 'pierna', 'core'],
  )
})

test('resumen del mes y cardio', () => {
  const nov = monthSummary(hist, '2026-11')
  assert.deepEqual([nov.days, nov.sessions, nov.minutes, nov.sets, nov.cardioMinutes, nov.cardioKm], [3, 3, 150, 9, 22, 1.1])
  assert.equal(nov.volume, 20 * 12 * 2 + 30 * 12 + 75 + 100 + 22.5 * 12 + 32.5 * 12)
  assert.equal(nov.groups[0].group, 'pierna')
  assert.deepEqual(nov.records, ['Prensa de piernas'])
  const dic = monthSummary(hist, '2026-12')
  assert.deepEqual(dic.records, ['Abdominales (crunch)'])
  assert.equal(prevMonth('2026-01'), '2025-12')
  assert.equal(nextMonth('2026-12'), '2027-01')
  const c = cardioWeeks(hist, '2026-12-05', 6)
  assert.deepEqual(
    c.map((x) => x.minutes),
    [0, 10, 0, 0, 0, 27],
  )
  assert.equal(c[5].km, 2.5)
})
