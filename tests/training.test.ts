import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PLAN, catchUp, deloadNow, goalStreak, isDeloadWeek, nextDeload, nextInRotation, parsePlan, plannedSessions, rotationOf, sessionToday, todayLine, trainingPushes, weekCount, type RoutineLite, type WorkoutLite } from '../src/lib/training.ts'

// 2026-12-07 es lunes.
const routines: RoutineLite[] = [
  { id: 'd2', owner: 'nita', name: 'Día 2 · Tren superior', days: [] },
  { id: 'd1', owner: 'nita', name: 'Día 1 · Piernas y abdomen', days: [] },
  { id: 'gl', owner: 'nita', name: 'Glúteos', days: [] },
  { id: 'ci', owner: 'nita', name: 'Cardio · Cinta', days: [6] },
  { id: 'k1', owner: 'kitos', name: 'Pecho', days: [1] },
]
const plan = { ...DEFAULT_PLAN, days: [1, 4] }
const w = (date: string, routineId: string | null = null, owner: 'nita' | 'kitos' = 'nita'): WorkoutLite => ({ owner, date, routineId })

test('plan: valores raros se quedan en algo seguro', () => {
  assert.deepEqual(parsePlan(null), DEFAULT_PLAN)
  assert.deepEqual(parsePlan({ days: [4, 1, 1, 9, 'x'], goal: 12, rotation: ['a', 3], remind: false }), { days: [1, 4], goal: 2, rotation: ['a'], remind: false, deloadEvery: 0, deloadFrom: null, deloadWeek: null })
})

test('rotación: los «Día…» en orden y se alterna desde el último hecho', () => {
  assert.deepEqual(
    rotationOf(plan, routines, 'nita').map((r) => r.id),
    ['d1', 'd2'],
  )
  assert.deepEqual(
    rotationOf({ ...plan, rotation: ['gl', 'd1', 'nada'] }, routines, 'nita').map((r) => r.id),
    ['gl', 'd1'],
  )
  const rot = rotationOf(plan, routines, 'nita')
  assert.equal(nextInRotation(rot, [], 'nita')?.id, 'd1')
  assert.equal(nextInRotation(rot, [w('2026-12-01', 'd1'), w('2026-12-03', 'ci')], 'nita')?.id, 'd2')
  assert.equal(nextInRotation(rot, [w('2026-12-01', 'd1'), w('2026-12-04', 'd2')], 'nita')?.id, 'd1')
})

test('días previstos: los del plan alternando y los de día fijo aparte', () => {
  const s = plannedSessions(plan, routines, [w('2026-12-04', 'd1')], 'nita', '2026-12-07', '2026-12-14', '2026-12-07')
  assert.deepEqual(
    s.map((x) => `${x.date} ${x.routine?.id}`),
    ['2026-12-07 d2', '2026-12-10 d1', '2026-12-12 ci', '2026-12-14 d2'],
  )
  // Hoy ya entrenó: hoy no sale.
  assert.equal(sessionToday(plan, routines, [w('2026-12-07', 'd2')], 'nita', '2026-12-07'), null)
  assert.equal(sessionToday(plan, routines, [], 'nita', '2026-12-08'), null)
  assert.equal(sessionToday(plan, routines, [], 'kitos', '2026-12-07')?.routine?.id, 'k1')
  // Sin rutinas: día de gimnasio igualmente.
  assert.deepEqual(sessionToday(plan, [], [], 'nita', '2026-12-07'), { date: '2026-12-07', routine: null })
  assert.equal(todayLine(plan, routines, [], 'nita', '2026-12-07'), '🏋️ Hoy toca gimnasio: Día 1 · Piernas y abdomen')
  assert.equal(todayLine({ ...plan, remind: false }, routines, [], 'nita', '2026-12-07'), null)
})

test('objetivo y racha por semanas', () => {
  const ws = [w('2026-11-17'), w('2026-11-19'), w('2026-11-24'), w('2026-11-27'), w('2026-11-27'), w('2026-12-01'), w('2026-12-04'), w('2026-12-08')]
  assert.equal(weekCount(ws, 'nita', '2026-11-27'), 2)
  // Semana en curso (8 dic) con 1 de 2: no suma, pero no rompe.
  assert.equal(goalStreak(ws, 'nita', '2026-12-09', 2), 3)
  assert.equal(goalStreak([...ws, w('2026-12-10')], 'nita', '2026-12-10', 2), 4)
  assert.equal(goalStreak(ws, 'nita', '2026-12-09', 3), 0)
  assert.equal(goalStreak([], 'nita', '2026-12-09', 2), 0)
})

test('avisos: mañana toca y resumen del domingo', () => {
  const thu = new Date(2026, 11, 9, 20) // miércoles: mañana jueves
  const p = trainingPushes({ nita: plan, kitos: null }, routines, [w('2026-12-07', 'd1')], thu)
  assert.deepEqual(p, [{ to: 'nita', title: '🏋️ Mañana toca gimnasio', body: 'Día 2 · Tren superior · llevas 1 de 2 esta semana', tag: 'training-tomorrow' }])
  assert.deepEqual(trainingPushes({ nita: { ...plan, remind: false }, kitos: null }, routines, [], thu), [])
  const sun = new Date(2026, 11, 13, 20)
  const ws = [w('2026-11-30'), w('2026-12-03'), w('2026-12-07', 'd1'), w('2026-12-10', 'd2')]
  const s = trainingPushes({ nita: plan, kitos: null }, routines, ws, sun)
  assert.equal(s[0].title, '🏋️ Tu semana: 2 de 2 ✅')
  assert.equal(s[0].body, '🔥 2 semanas seguidas cumpliendo. ¡Sigue así, Nita!')
  // Y el lunes toca Día 1 (sin «llevas…»: empieza otra semana).
  assert.deepEqual(s[1], { to: 'nita', title: '🏋️ Mañana toca gimnasio', body: 'Día 1 · Piernas y abdomen', tag: 'training-tomorrow' })
  assert.equal(trainingPushes({ nita: plan, kitos: null }, routines, [w('2026-12-08')], sun)[0].body, 'La semana que viene, a por ello 💪')
})

test('descarga: la última semana de cada bloque, o la puesta a mano', () => {
  const p = { ...plan, deloadEvery: 4, deloadFrom: '2026-12-09' } // bloque desde el lunes 7
  assert.equal(isDeloadWeek(p, '2026-12-07'), false)
  assert.equal(isDeloadWeek(p, '2026-12-28'), true) // 4.ª semana
  assert.equal(isDeloadWeek(p, '2027-01-03'), true) // domingo de esa semana
  assert.equal(isDeloadWeek(p, '2027-01-04'), false)
  assert.equal(isDeloadWeek(p, '2027-01-25'), true)
  assert.equal(isDeloadWeek(p, '2026-11-30'), false) // antes de empezar
  assert.equal(nextDeload(p, '2026-12-10'), '2026-12-28')
  assert.equal(nextDeload({ ...plan }, '2026-12-10'), null)
  assert.equal(isDeloadWeek(null, '2026-12-10'), false)
  // «Esta semana, suave»: esta sí, y los bloques vuelven a contar desde la siguiente.
  const q = deloadNow(p, '2026-12-16')
  assert.equal(q.deloadWeek, '2026-12-14')
  assert.equal(isDeloadWeek(q, '2026-12-16'), true)
  assert.equal(isDeloadWeek(q, '2026-12-28'), false)
  assert.equal(nextDeload(q, '2026-12-21'), '2027-01-11')
  // Sin bloques, solo esa semana.
  const r = deloadNow({ ...plan }, '2026-12-16')
  assert.equal(r.deloadFrom, null)
  assert.equal(isDeloadWeek(r, '2026-12-14'), true)
  assert.equal(isDeloadWeek(r, '2026-12-21'), false)
  assert.deepEqual(parsePlan({ deloadEvery: 4, deloadFrom: '2026-12-07', deloadWeek: 'x' }).deloadWeek, null)
  assert.equal(parsePlan({ deloadEvery: 40 }).deloadEvery, 0)
})

test('descarga: avisos y resumen de la mañana', () => {
  const p = { ...plan, deloadWeek: '2026-12-07' }
  // Domingo 6 a las 20:00: mañana lunes toca y es semana de descarga.
  const pushes = trainingPushes({ nita: p, kitos: null }, routines, [], new Date(2026, 11, 6, 20))
  assert.match(pushes.find((x) => x.tag === 'training-tomorrow')!.body, /descarga/)
  assert.match(todayLine(p, routines, [], 'nita', '2026-12-07')!, /descarga/)
  assert.doesNotMatch(todayLine(plan, routines, [], 'nita', '2026-12-07')!, /descarga/)
})

test('recuperar: si con los días que quedan no llega al objetivo', () => {
  // Plan lunes y jueves, objetivo 2. Semana del lunes 7.
  const p = { ...plan, goal: 2 }
  const rs = routines.filter((r) => r.id !== 'ci') // sin la cinta fija de los sábados
  // Sábado 12 sin haber ido el jueves: le falta 1 y ya no quedan días del plan → recupera Día 2.
  const ws = [w('2026-12-07', 'd1')]
  const c = catchUp(p, rs, ws, 'nita', '2026-12-12')
  assert.equal(c?.missing, 1)
  assert.equal(c?.routine?.id, 'd2')
  // Miércoles 9: aún queda el jueves → no hace falta.
  assert.equal(catchUp(p, rs, ws, 'nita', '2026-12-09'), null)
  // Martes 8 sin haber ido el lunes: quedan el jueves (1) y faltan 2 → recupera Día 1.
  assert.equal(catchUp(p, rs, [], 'nita', '2026-12-08')?.routine?.id, 'd1')
  // Cumplido, sin objetivo o ya entrenó hoy → nada.
  assert.equal(catchUp(p, rs, [...ws, w('2026-12-10', 'd2')], 'nita', '2026-12-12'), null)
  assert.equal(catchUp({ ...p, goal: 0 }, rs, ws, 'nita', '2026-12-12'), null)
  assert.equal(catchUp(p, rs, [...ws, w('2026-12-12')], 'nita', '2026-12-12'), null)
  // Día del plan: es «hoy toca», no «recuperar».
  assert.equal(catchUp(p, rs, [], 'nita', '2026-12-07'), null)
})

test('recuperar: un día fijo de otra rutina también cuenta como día de gimnasio', () => {
  // Con la cinta fija del sábado, el sábado es «hoy toca», no «recuperar».
  assert.equal(catchUp({ ...plan, goal: 2 }, routines, [w('2026-12-07', 'd1')], 'nita', '2026-12-12'), null)
})

test('María (desde bbs) también recibe «mañana toca» con sus rutinas', () => {
  const mr: RoutineLite[] = [...routines, { id: 'm1', owner: 'maria', name: 'Tonificación · Día 1', days: [] }]
  const thu = new Date(2026, 11, 10, 20)
  const p = trainingPushes({ nita: null, kitos: null, maria: { ...plan, days: [5] } }, mr, [], thu)
  assert.deepEqual(p, [{ to: 'maria', title: '🏋️ Mañana toca gimnasio', body: 'Tonificación · Día 1 · llevas 0 de 2 esta semana', tag: 'training-tomorrow' }])
})
