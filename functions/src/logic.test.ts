import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DEFAULT_PREFS, activityPushes, digestPush, overduePush, formatRemaining, normalizePrefs, reminderPushes, rolloverDue, specialDay, type PlanData } from './logic.js'

const H = 3_600_000
const NOW = Date.parse('2026-10-06T10:00:00+02:00')
const plan = (o: Partial<PlanData> = {}): PlanData => ({
  id: 'p1',
  title: 'Cena',
  assignee: 'both',
  groupId: null,
  dueMs: NOW + 3 * H,
  allDay: false,
  done: false,
  doneBy: null,
  createdBy: 'nita',
  remindersSent: [],
  spawnedFrom: null,
  kind: 'plan',
  repeat: null,
  remindWeekBefore: false,
  ...o,
})
const prefs = { nita: DEFAULT_PREFS, kitos: DEFAULT_PREFS }

test('crear un plan para los dos avisa solo a la pareja', () => {
  const r = activityPushes(null, plan(), NOW)
  assert.equal(r.length, 1)
  assert.equal(r[0].to, 'kitos')
  assert.match(r[0].title, /Nita ha añadido un plan para los dos/)
  assert.match(r[0].body, /Cena · hoy a las 13:00/)
})

test('crear un plan para mí misma no avisa a nadie', () => {
  assert.deepEqual(activityPushes(null, plan({ assignee: 'nita' }), NOW), [])
})

test('asignar un plan a la pareja la avisa', () => {
  const r = activityPushes(null, plan({ assignee: 'kitos' }), NOW)
  assert.equal(r[0].to, 'kitos')
  assert.match(r[0].title, /te ha asignado/)
})

test('duplicar: solo la copia de la pareja genera aviso', () => {
  assert.equal(activityPushes(null, plan({ assignee: 'nita', groupId: 'g' }), NOW).length, 0)
  const r = activityPushes(null, plan({ assignee: 'kitos', groupId: 'g' }), NOW)
  assert.match(r[0].title, /para cada uno/)
})

test('completar avisa a la pareja de quien lo completa', () => {
  const r = activityPushes(plan(), plan({ done: true, doneBy: 'kitos' }), NOW)
  assert.equal(r[0].to, 'nita')
  assert.match(r[0].title, /Kitos ha completado un plan/)
})

test('la siguiente repetición automática no avisa como plan nuevo', () => {
  assert.deepEqual(activityPushes(null, plan({ assignee: 'kitos', spawnedFrom: 'p0' }), NOW), [])
})

test('completar una repetición sí avisa', () => {
  const r = activityPushes(plan({ spawnedFrom: 'p0' }), plan({ spawnedFrom: 'p0', done: true, doneBy: 'nita' }), NOW)
  assert.equal(r[0].to, 'kitos')
})

test('editar o borrar no genera avisos', () => {
  assert.deepEqual(activityPushes(plan(), plan({ title: 'Otra' }), NOW), [])
  assert.deepEqual(activityPushes(plan(), null, NOW), [])
})

test('recordatorio de 1 h llega a ambos cuando toca', () => {
  const { pushes, markSent } = reminderPushes(plan({ dueMs: NOW + 55 * 60_000 }), prefs, NOW)
  assert.deepEqual(pushes.map((p) => p.to).sort(), ['kitos', 'nita'])
  assert.equal(pushes[0].title, '⏰ Cena')
  assert.match(pushes[0].body, /^Hoy a las \d\d:\d\d \(en 55 min\)$/)
  // El de 1 día también se marca como enviado para que no llegue después.
  assert.deepEqual(markSent.sort(), ['kitos:1440', 'kitos:60', 'nita:1440', 'nita:60'])
})

test('no repite un recordatorio ya enviado', () => {
  const sent = ['nita:60', 'nita:1440', 'kitos:60', 'kitos:1440']
  const r = reminderPushes(plan({ dueMs: NOW + 30 * 60_000, remindersSent: sent }), prefs, NOW)
  assert.equal(r.pushes.length, 0)
  assert.equal(r.markSent.length, 0)
})

test('plan creado con poca antelación: un solo aviso, no "queda 1 día"', () => {
  const r = reminderPushes(plan({ assignee: 'nita', dueMs: NOW + 20 * 60_000 }), prefs, NOW)
  assert.equal(r.pushes.length, 1)
  assert.match(r.pushes[0].body, /\(en 20 min\)$/)
})

test('respeta preferencias: sin recordatorios para quien los desactiva', () => {
  const r = reminderPushes(plan({ dueMs: NOW + 30 * 60_000 }), { ...prefs, kitos: { ...DEFAULT_PREFS, reminders: false } }, NOW)
  assert.deepEqual(r.pushes.map((p) => p.to), ['nita'])
})

test('aviso "a la hora" y nada para planes vencidos hace rato o hechos', () => {
  const atTime = { nita: { ...DEFAULT_PREFS, leads: [0] }, kitos: { ...DEFAULT_PREFS, leads: [0] } }
  assert.match(reminderPushes(plan({ assignee: 'nita', dueMs: NOW - 2 * 60_000 }), atTime, NOW).pushes[0].body, /\(ahora\)$/)
  assert.equal(reminderPushes(plan({ dueMs: NOW - 2 * H }), atTime, NOW).pushes.length, 0)
  assert.equal(reminderPushes(plan({ done: true, dueMs: NOW + 10 * 60_000 }), prefs, NOW).pushes.length, 0)
})

test('tarea de todo el día: "Vence hoy" (sin cuenta atrás que se quede vieja)', () => {
  const end = new Date(NOW)
  end.setHours(23, 59, 59, 0)
  const r = reminderPushes(plan({ assignee: 'nita', allDay: true, dueMs: end.getTime(), title: 'Arenero' }), { ...prefs, nita: { ...DEFAULT_PREFS, leads: [1440] } }, NOW)
  assert.equal(r.pushes[0].title, '⏰ Arenero')
  assert.equal(r.pushes[0].body, 'Vence hoy')
})

test('formato del tiempo restante', () => {
  assert.equal(formatRemaining(90 * 60_000), 'Quedan 2 horas')
  assert.equal(formatRemaining(60 * 60_000), 'Queda 1 hora')
  assert.equal(formatRemaining(26 * H), 'Queda 1 día')
})

// ─── Tipos (citas / tareas) ─────────────────────────────────────────────────

const YEARLY = { days: [], yearly: true, rotate: false }
/** Fin del día local (como guarda la app las cosas "de todo el día"). */
const allDayAt = (iso: string) => new Date(`${iso}T23:59:59`).getTime()

test('textos por tipo al crear', () => {
  assert.match(activityPushes(null, plan({ kind: 'task', assignee: 'kitos' }), NOW)[0].title, /Nita te ha asignado una tarea/)
  assert.match(activityPushes(null, plan({ kind: 'event', assignee: 'both' }), NOW)[0].title, /📅 Nita ha añadido una cita para los dos/)
  assert.match(activityPushes(null, plan({ kind: 'event', assignee: 'kitos' }), NOW)[0].title, /te ha apuntado una cita/)
  assert.match(activityPushes(plan({ kind: 'task' }), plan({ kind: 'task', done: true, doneBy: 'kitos' }), NOW)[0].title, /Kitos ha completado una tarea ✓/)
})

test('cumpleaños (todo el día): el aviso de 1 h es a las 8:00, no a las 22:59', () => {
  const bday = plan({ kind: 'event', allDay: true, dueMs: allDayAt('2026-10-06'), repeat: YEARLY, title: 'Cumple de Laura' })
  const at = (hhmm: string) => new Date(`2026-10-06T${hhmm}:00`).getTime()
  const prefs1h = { nita: { ...DEFAULT_PREFS, leads: [60] }, kitos: { ...DEFAULT_PREFS, leads: [60] } }
  assert.equal(reminderPushes(bday, prefs1h, at('07:50')).pushes.length, 0)
  const r = reminderPushes(bday, prefs1h, at('08:05'))
  assert.equal(r.pushes.length, 2)
  assert.equal(r.pushes[0].title, '🎂 Cumple de Laura')
  assert.match(r.pushes[0].body, /^Hoy$/)
})

test('cumpleaños: aviso una semana antes', () => {
  const bday = plan({ kind: 'event', assignee: 'nita', allDay: true, dueMs: allDayAt('2026-10-13'), repeat: YEARLY, remindWeekBefore: true, title: 'Cumple de mamá' })
  const r = reminderPushes(bday, prefs, new Date('2026-10-06T09:10:00').getTime())
  assert.equal(r.pushes.length, 1)
  assert.match(r.pushes[0].body, /^Dentro de 7 días · Martes/)
  // Sin la opción, una semana antes no avisa
  assert.equal(reminderPushes({ ...bday, remindWeekBefore: false }, prefs, new Date('2026-10-06T09:10:00').getTime()).pushes.length, 0)
})

test('cita con hora: aviso normal', () => {
  const dentist = plan({ kind: 'event', assignee: 'kitos', dueMs: new Date('2026-10-06T10:30:00').getTime(), title: 'Dentista' })
  const r = reminderPushes(dentist, prefs, new Date('2026-10-06T09:35:00').getTime())
  assert.equal(r.pushes[0].title, '📅 Dentista')
  assert.match(r.pushes[0].body, /^Hoy a las 10:30/)
})

test('cumpleaños que ya pasó → pasa al año siguiente', () => {
  const bday = { kind: 'event' as const, allDay: true, repeat: YEARLY, dueMs: allDayAt('2026-10-05') }
  const next = rolloverDue(bday, new Date('2026-10-06T00:30:00').getTime())
  assert.equal(new Date(next!).toDateString(), 'Tue Oct 05 2027')
  // El mismo día aún no se mueve
  assert.equal(rolloverDue({ ...bday, dueMs: allDayAt('2026-10-06') }, new Date('2026-10-06T20:00:00').getTime()), null)
})

test('cita semanal que pasó → siguiente semana a la misma hora; tareas y no repetidas no se mueven', () => {
  const english = { kind: 'event' as const, allDay: false, repeat: { days: [4], yearly: false, rotate: false }, dueMs: new Date('2026-10-01T18:00:00').getTime() }
  assert.equal(new Date(rolloverDue(english, new Date('2026-10-06T10:00:00').getTime())!).toString().slice(0, 21), 'Thu Oct 08 2026 18:00')
  assert.equal(rolloverDue({ ...english, kind: 'task' }, new Date('2026-10-06T10:00:00').getTime()), null)
  assert.equal(rolloverDue({ ...english, repeat: null }, new Date('2026-10-06T10:00:00').getTime()), null)
})

test('src/recurrence.ts es idéntico al de la app', () => {
  const here = fileURLToPath(new URL('../src/recurrence.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/recurrence.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

// ─── Euríbor ────────────────────────────────────────────────────────────────

import { parseEcbCsv } from './euribor.js'

test('lee el CSV del BCE (con títulos entre comillas que llevan comas)', () => {
  const csv = [
    'KEY,FREQ,REF_AREA,CURRENCY,PROVIDER_FM,INSTRUMENT_FM,PROVIDER_FM_ID,DATA_TYPE_FM,TIME_PERIOD,OBS_VALUE,OBS_STATUS,TITLE',
    'FM.M.U2.EUR.RT.MM.EURIBOR1YD_.HSTA,M,U2,EUR,RT,MM,EURIBOR1YD_,HSTA,2026-08,2.153,A,"Euribor 1-year - Historical close, average of observations through period"',
    'FM.M.U2.EUR.RT.MM.EURIBOR1YD_.HSTA,M,U2,EUR,RT,MM,EURIBOR1YD_,HSTA,2026-07,2.081,A,"Euribor 1-year - Historical close, average of observations through period"',
    'FM.M.U2.EUR.RT.MM.EURIBOR1YD_.HSTA,M,U2,EUR,RT,MM,EURIBOR1YD_,HSTA,2026-09,,A,"sin dato"',
    '',
  ].join('\r\n')
  assert.deepEqual(parseEcbCsv(csv), [
    { month: '2026-07', value: 2.081 },
    { month: '2026-08', value: 2.153 },
  ])
  assert.throws(() => parseEcbCsv('A,B\n1,2'), /Formato del BCE inesperado/)
})

// ─── Resumen del día ────────────────────────────────────────────────────────

test('resumen de la mañana: lo de hoy de cada uno, en orden, con atrasadas', () => {
  const at = (iso: string) => new Date(iso).getTime()
  const morning = at('2026-10-06T08:00:00')
  const plans = [
    plan({ id: 'a', kind: 'task', title: 'Arenero', assignee: 'nita', allDay: true, dueMs: allDayAt('2026-10-06') }),
    plan({ id: 'b', kind: 'event', title: 'Dentista', assignee: 'nita', dueMs: at('2026-10-06T10:30:00') }),
    plan({ id: 'c', kind: 'plan', title: 'Cena', assignee: 'both', dueMs: at('2026-10-06T21:00:00') }),
    plan({ id: 'd', kind: 'task', title: 'Bici', assignee: 'kitos', dueMs: at('2026-10-06T12:00:00') }),
    plan({ id: 'e', kind: 'task', title: 'Pagar luz', assignee: 'nita', dueMs: at('2026-10-04T12:00:00') }),
    plan({ id: 'f', kind: 'task', title: 'Hecho', assignee: 'nita', done: true, dueMs: at('2026-10-06T09:00:00') }),
    plan({ id: 'g', kind: 'event', title: 'Boda', assignee: 'both', dueMs: at('2026-10-07T12:00:00') }),
  ]
  const n = digestPush('nita', plans, morning)!
  assert.equal(n.title, '☀️ Buenos días, Nita')
  assert.equal(n.body, '📅 Dentista 10:30 · 💞 Cena 21:00 · 🧹 Arenero\n⚠️ Sigue pendiente: Pagar luz (desde el domingo 4)')
  assert.equal(digestPush('kitos', plans, morning)!.body, '🧹 Bici 12:00 · 💞 Cena 21:00')
  assert.equal(digestPush('kitos', [plans[6]], morning), null)
  // Sin resumen: aviso solo de lo atrasado, cada mañana hasta hacerlo
  const o = overduePush('nita', plans, morning)!
  assert.equal(o.title, '⚠️ Tienes algo pendiente')
  assert.equal(o.body, '🧹 Pagar luz (desde el domingo 4)\nMárcalo como hecho o pospónlo en la app.')
  assert.equal(overduePush('kitos', plans, morning), null)
  const more = [...plans, plan({ id: 'h', kind: 'task', title: 'Fregar', assignee: 'both', dueMs: at('2026-10-05T20:00:00') }), plan({ id: 'i', kind: 'plan', title: 'Museo', assignee: 'nita', dueMs: at('2026-09-20T20:00:00') })]
  assert.equal(digestPush('nita', more, morning)!.body.split('\n')[1], '⚠️ Siguen pendientes: Museo, Pagar luz y 1 más')
  assert.match(overduePush('kitos', more, morning)!.body, /^🧹 Fregar \(desde el lunes 5\)/)
  assert.match(overduePush('nita', more, morning)!.body, /^💞 Museo \(desde el 20 sept\)/)
})

test('preferencias nuevas con valores por defecto', () => {
  assert.deepEqual(normalizePrefs({ leads: [15] }), { activity: true, reminders: true, leads: [15], digest: true, digestHour: 8, home: true, gifts: true })
  assert.equal(normalizePrefs({ digestHour: 30 }).digestHour, 8)
})

// ─── Avisos de la casa ──────────────────────────────────────────────────────

import { homePushes, paymentsTomorrow } from './homeAlerts.js'
import type { HomeConfig, HomeItem } from './home.js'

const homeCfg: HomeConfig = {
  name: 'Test', basePrice: 300000, vatRate: 0.1, handover: '2028-10',
  mortgage: { pct: 0.8, years: 30, type: 'fixed', fixedRate: 2, spread: 0.6, mixedYears: 10, manualEuribor: null },
  monthlySaving: { nita: 0, kitos: 0 },
}
const hItem = (o: Partial<HomeItem>): HomeItem => ({ id: 'x', title: 'x', category: 'cooperativa', amount: { type: 'fixed', value: 500 }, monthly: null, date: null, paid: false, countsTowardPrice: true, income: false, notes: '', ...o })
const homePrefs = { nita: DEFAULT_PREFS, kitos: DEFAULT_PREFS }

test('casa: la víspera de la cuota del día 5 avisa a los dos', () => {
  const items = [hItem({ title: 'Cuotas mensuales', monthly: { count: 24, day: 5, start: '2026-07', paidOverride: null } })]
  const eve = new Date('2026-11-04T20:00:00')
  assert.deepEqual(paymentsTomorrow(items, homeCfg, eve), [{ title: 'Cuotas mensuales', amount: 500, detail: 'cuota 5 de 24' }])
  const p = homePushes(items, [], homeCfg, homePrefs, eve)
  assert.deepEqual(p.map((x) => x.to), ['nita', 'kitos'])
  assert.equal(p[0].title.replace(/\s/g, ' '), '🏗️ Mañana se paga: 500 €')
  assert.equal(homePushes(items, [], homeCfg, homePrefs, new Date('2026-11-03T20:00:00')).length, 0)
  // Quien desactiva los avisos de la casa no lo recibe
  assert.deepEqual(homePushes(items, [], homeCfg, { ...homePrefs, kitos: { ...DEFAULT_PREFS, home: false } }, eve).map((x) => x.to), ['nita'])
})

test('casa: pagos sueltos con fecha y miles con punto', () => {
  const items = [hItem({ title: 'Notaría', amount: { type: 'fixed', value: 1300 }, date: '2026-11-05' }), hItem({ title: 'Ya pagado', date: '2026-11-05', paid: true })]
  const p = homePushes(items, [], homeCfg, homePrefs, new Date('2026-11-04T20:00:00'))
  assert.equal(p[0].title.replace(/\s/g, ' '), '🏗️ Mañana se paga: 1.300 €')
})

test('casa: el día 1, recordatorio de ahorro solo a quien no lo ha actualizado', () => {
  const now = new Date('2026-12-01T20:00:00')
  const funds = [
    { id: 'a', name: 'Cuenta Nita', owner: 'nita' as const, amount: 1000, updatedAt: now.getTime() - 3 * 86400000 },
    { id: 'b', name: 'Cuenta Kitos', owner: 'kitos' as const, amount: 1000, updatedAt: now.getTime() - 40 * 86400000 },
  ]
  const p = homePushes([], funds, homeCfg, homePrefs, now)
  assert.deepEqual(p.map((x) => x.to), ['kitos'])
  assert.equal(homePushes([], funds, homeCfg, homePrefs, new Date('2026-12-02T20:00:00')).length, 0)
})

test('src/home.ts es idéntico al de la app', () => {
  const here = fileURLToPath(new URL('../src/home.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/home.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('días especiales: aniversario, cada 100 días y resumen aunque no haya nada más', () => {
  assert.equal(specialDay('2020-10-06', new Date('2026-10-06T08:00:00')), '🎉 ¡Hoy hacéis 6 años juntos!')
  assert.equal(specialDay('2024-01-01', new Date('2026-09-27T08:00:00')), '💞 ¡Hoy hacéis 1.000 días juntos!')
  assert.equal(specialDay('2024-01-01', new Date('2026-09-28T08:00:00')), null)
  const n = digestPush('kitos', [], new Date('2026-10-06T08:00:00').getTime(), '🎉 ¡Hoy hacéis 6 años juntos!')!
  assert.equal(n.body, '🎉 ¡Hoy hacéis 6 años juntos!')
})

import { petPushes } from './homeAlerts.js'

test('src/pet.ts es idéntico al de la app', () => {
  const here = fileURLToPath(new URL('../src/pet.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/pet.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('gata: aviso la víspera de un cuidado y recordatorio semanal si sigue pendiente', () => {
  const prefs = { nita: { ...DEFAULT_PREFS, home: true }, kitos: { ...DEFAULT_PREFS, home: false } }
  const pipeta = { id: 'p', title: 'Pipeta', every: { n: 1, unit: 'month' as const }, last: '2026-09-09', history: [] }
  const tomorrow = petPushes([pipeta], 'Mía', prefs, new Date('2026-10-08T20:00:00'))
  assert.equal(tomorrow.length, 1)
  assert.equal(tomorrow[0].to, 'nita')
  assert.equal(tomorrow[0].title, '🐱 Mañana toca con Mía')
  assert.match(tomorrow[0].body, /^Pipeta\n/)
  assert.equal(petPushes([pipeta], 'Mía', prefs, new Date('2026-10-07T20:00:00')).length, 0)
  const late = petPushes([pipeta], '', prefs, new Date('2026-10-16T20:00:00'))
  assert.equal(late[0].title, '🐱 Pendiente con la gata')
  assert.equal(petPushes([pipeta], '', prefs, new Date('2026-10-12T20:00:00')).length, 0)
  assert.equal(petPushes([{ ...pipeta, last: null }], '', prefs, new Date('2026-10-12T20:00:00')).length, 0)

  // Asignado: solo le llega a quien le toca
  const both = { nita: { ...DEFAULT_PREFS, home: true }, kitos: { ...DEFAULT_PREFS, home: true } }
  const fuente = { id: 'f', title: 'Lavar la fuente', every: { n: 1, unit: 'week' as const }, last: '2026-10-02', history: [], who: 'kitos' as const }
  const r = petPushes([fuente, pipeta], 'Mía', both, new Date('2026-10-08T20:00:00'))
  assert.deepEqual(r.map((x) => x.to), ['nita', 'kitos'])
  assert.equal(r[0].body.split('\n')[0], 'Pipeta')
  assert.match(r[1].body, /^Lavar la fuente · te toca a ti\nPipeta\n/)
  assert.deepEqual(petPushes([fuente], 'Mía', both, new Date('2026-10-08T20:00:00')).map((x) => x.to), ['kitos'])
})

import { buildIcs, escapeText, feedPlans, fold, type IcsPlan } from './ics.js'

const icsBase: IcsPlan = {
  id: 'a1', kind: 'event', title: 'Cumple de Ana', assignee: 'both', groupId: null, dueMs: new Date('2026-11-03T00:00:00').getTime(), allDay: true,
  done: false, doneBy: null, createdBy: 'nita', remindersSent: [], spawnedFrom: null, repeat: { days: [], yearly: true, rotate: false },
  remindWeekBefore: false, notes: '', place: null,
}

test('iCal: cumpleaños de todo el día que se repite cada año', () => {
  const ics = buildIcs([icsBase], Date.UTC(2026, 9, 8))
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/)
  assert.match(ics, /DTSTART;VALUE=DATE:20261103\r\nDTEND;VALUE=DATE:20261104\r\n/)
  assert.match(ics, /RRULE:FREQ=YEARLY\r\n/)
  assert.match(ics, /SUMMARY:Cumple de Ana\r\n/)
  assert.match(ics, /END:VCALENDAR\r\n$/)
})

test('iCal: cita con hora en UTC, semanal, con lugar y notas escapadas', () => {
  const p: IcsPlan = { ...icsBase, allDay: false, dueMs: new Date('2026-10-13T19:00:00').getTime(), repeat: { days: [6, 2], yearly: false, rotate: false }, notes: 'Llevar: toalla, agua', place: { name: 'Gimnasio', address: 'Calle Mayor 1' } }
  const ics = buildIcs([p], 0)
  assert.match(ics, /DTSTART:20261013T170000Z\r\nDTEND:20261013T180000Z/)
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=TU,SA/)
  assert.match(ics, /DESCRIPTION:Para: Los dos\\nLlevar: toalla\\, agua/)
  assert.match(ics, /LOCATION:Gimnasio\\, Calle Mayor 1/)
})

test('iCal: qué entra en el feed de cada uno', () => {
  const plans: IcsPlan[] = [
    icsBase,
    { ...icsBase, id: 't1', kind: 'task', assignee: 'kitos', repeat: null },
    { ...icsBase, id: 't2', kind: 'task', assignee: 'nita', done: true },
    { ...icsBase, id: 'd1', kind: 'plan', assignee: 'nita', groupId: 'g' },
    { ...icsBase, id: 'd2', kind: 'plan', assignee: 'kitos', groupId: 'g' },
    { ...icsBase, id: 'x', kind: 'plan', dueMs: null },
  ]
  assert.deepEqual(feedPlans(plans, null).map((p) => p.id), ['a1', 't1', 'd1'])
  assert.deepEqual(feedPlans(plans, 'nita').map((p) => p.id), ['a1', 'd1'])
  assert.deepEqual(feedPlans(plans, 'kitos').map((p) => p.id), ['a1', 't1', 'd2'])
  assert.match(buildIcs([{ ...icsBase, kind: 'task', repeat: null }], 0), /SUMMARY:🧹 Cumple de Ana\r\nDESCRIPTION/)
  assert.doesNotMatch(buildIcs([{ ...icsBase, kind: 'task' }], 0), /RRULE/)
})

test('iCal: escapado y líneas cortadas a 75 bytes sin romper tildes ni emojis', () => {
  assert.equal(escapeText('a;b,c\\d\ne'), 'a\\;b\\,c\\\\d\\ne')
  const long = 'SUMMARY:' + 'ñ'.repeat(60) + '🎂'.repeat(10)
  const folded = fold(long)
  for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75)
  assert.equal(folded.split('\r\n').map((l, i) => (i ? l.slice(1) : l)).join(''), long)
})

import { giftPushes } from './homeAlerts.js'
import { nextYearly, upcomingOccasions } from './gifts.js'

test('src/gifts.ts es idéntico al de la app', () => {
  const here = fileURLToPath(new URL('../src/gifts.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/gifts.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('regalos: próximas fechas (cumple, aniversario, Reyes, San Valentín)', () => {
  const today = new Date('2026-10-08T20:00:00')
  assert.deepEqual(nextYearly('10-08', today), { date: '2026-10-08', days: 0 })
  assert.deepEqual(nextYearly('01-06', today), { date: '2027-01-06', days: 90 })
  assert.equal(nextYearly('02-29', new Date('2027-01-01T10:00:00')).date, '2027-02-28')
  const up = upcomingOccasions('10-29', '2020-11-15', today)
  assert.deepEqual(up.map((o) => [o.id, o.days]), [['cumple', 21], ['aniversario', 38], ['reyes', 90], ['sanvalentin', 129]])
  assert.deepEqual(upcomingOccasions(null, null, today).map((o) => o.id), ['reyes', 'sanvalentin'])
})

test('regalos: aviso 3 semanas antes solo a quien regala, sin desvelar las ideas', () => {
  const prefs = { nita: { ...DEFAULT_PREFS }, kitos: { ...DEFAULT_PREFS } }
  const today = new Date('2026-10-08T20:00:00')
  const gifts = [
    { owner: 'nita' as const, occasion: 'cumple' as const, status: 'idea' as const },
    { owner: 'nita' as const, occasion: 'cumple' as const, status: 'comprado' as const },
    { owner: 'nita' as const, occasion: 'cumple' as const, status: 'regalado' as const },
    { owner: 'kitos' as const, occasion: 'cumple' as const, status: 'idea' as const },
  ]
  // Cumple de Kitos el 29-10 (21 días); el de Nita no toca.
  const p = giftPushes(gifts, { nita: '03-01', kitos: '10-29' }, null, prefs, today)
  assert.equal(p.length, 1)
  assert.equal(p[0].to, 'nita')
  assert.equal(p[0].title, '🎁 En 21 días es el cumple de Kitos')
  assert.equal(p[0].body, 'Tienes 2 ideas apuntadas (1 ya comprada) 🤫')
  // Una semana antes del aniversario: a los dos, aunque no tengan ideas.
  const a = giftPushes([], { nita: null, kitos: null }, '2019-10-15', prefs, today)
  assert.deepEqual(a.map((x) => x.to), ['nita', 'kitos'])
  assert.equal(a[0].title, '🎁 En una semana es vuestro aniversario')
  assert.match(a[0].body, /Aún no tienes ninguna idea/)
  // Quien lo desactiva no lo recibe; San Valentín sin ideas no avisa.
  assert.equal(giftPushes([], { nita: null, kitos: null }, '2019-10-15', { ...prefs, kitos: { ...DEFAULT_PREFS, gifts: false } }, today).length, 1)
  assert.equal(giftPushes([], { nita: null, kitos: null }, null, prefs, new Date('2027-01-24T20:00:00')).length, 0)
  assert.equal(giftPushes([{ owner: 'kitos', occasion: 'sanvalentin', status: 'idea' }], { nita: null, kitos: null }, null, prefs, new Date('2027-01-24T20:00:00'))[0].to, 'kitos')
})

import { mealLine, menuReminder } from './logic.js'

test('menú: línea del resumen y aviso del domingo', () => {
  const meals = [
    { slot: 'cena' as const, title: 'Pizza', eat: { nita: 'casa' as const, kitos: 'casa' as const } },
    { slot: 'comida' as const, title: 'Lentejas', eat: { nita: 'taper' as const, kitos: 'fuera' as const } },
  ]
  assert.equal(mealLine(meals, 'nita'), '🍝 Comida: Lentejas (🥡 táper) · Cena: Pizza')
  assert.equal(mealLine(meals, 'kitos'), '🍝 Cena: Pizza')
  assert.equal(mealLine([], 'kitos'), null)
  const prefs = { nita: { ...DEFAULT_PREFS }, kitos: { ...DEFAULT_PREFS, home: false } }
  const sunday = new Date('2026-10-11T20:00:00')
  assert.deepEqual(menuReminder(sunday, 0, prefs).map((p) => p.to), ['nita'])
  assert.match(menuReminder(sunday, 2, prefs)[0].body, /Solo hay 2 comidas/)
  assert.equal(menuReminder(sunday, 3, prefs).length, 0)
  assert.equal(menuReminder(new Date('2026-10-10T20:00:00'), 0, prefs).length, 0)
})

import { onThisDayLine } from './logic.js'

test('diario: tal día como hoy en el resumen', () => {
  const now = new Date('2026-10-08T08:00:00')
  assert.equal(onThisDayLine([{ title: 'Ramen', date: '2025-10-08' }, { title: 'Playa', date: '2023-10-08' }, { title: 'Hoy', date: '2026-10-08' }], now), '📸 Tal día como hoy, hace un año: Ramen (y 1 más)')
  assert.equal(onThisDayLine([{ title: 'Playa', date: '2023-10-08' }], now), '📸 Tal día como hoy, hace 3 años: Playa')
  assert.equal(onThisDayLine([], now), null)
})

import { capsulePushes, healthPushes, paperPushes, subPushes, upkeepPushes } from './homeAlerts.js'

test('src/due.ts es idéntico al de la app', () => {
  const here = fileURLToPath(new URL('../src/due.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/due.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('papeles: avisos de caducidad a su dueño (garantías, solo un mes antes)', () => {
  const prefs = { nita: { ...DEFAULT_PREFS, home: true }, kitos: { ...DEFAULT_PREFS, home: true } }
  const now = new Date('2026-10-09T20:00:00')
  const papers = [
    { title: 'DNI', kind: 'documento', owner: 'nita' as const, expires: '2026-11-08' },
    { title: 'Seguro de hogar', kind: 'seguro', owner: 'both' as const, expires: '2026-10-16' },
    { title: 'Lavadora', kind: 'garantia', owner: 'both' as const, expires: '2026-11-08' },
    { title: 'Pasaporte', kind: 'documento', owner: 'kitos' as const, expires: '2026-11-07' },
  ]
  const p = paperPushes(papers, prefs, now)
  assert.deepEqual(
    p.map((x) => `${x.to}: ${x.title}`),
    ['nita: 🪪 DNI de Nita: caduca en 30 días', 'nita: 🛡️ Seguro de hogar: caduca en una semana', 'kitos: 🛡️ Seguro de hogar: caduca en una semana', 'nita: 🧾 La garantía de «Lavadora» acaba en un mes', 'kitos: 🧾 La garantía de «Lavadora» acaba en un mes'],
  )
})

test('mantenimiento, suscripciones, salud y cápsula', () => {
  const prefs = { nita: { ...DEFAULT_PREFS, home: true }, kitos: { ...DEFAULT_PREFS, home: false } }
  const now = new Date('2026-10-09T20:00:00')
  const up = upkeepPushes([{ id: 'c', title: 'Revisión de la caldera', every: { n: 1, unit: 'year' }, last: '2025-10-10', history: [], area: 'casa' }], prefs, now)
  assert.equal(up.length, 1)
  assert.equal(up[0].title, '🧰 Mañana toca en casa')
  const subs = [
    { name: 'Prime', price: 49.9, period: 'year' as const, from: '2025-10-16', payer: 'both' as const, remind: false, active: true },
    { name: 'Netflix', price: 13.99, period: 'month' as const, from: '2026-09-11', payer: 'nita' as const, remind: false, active: true },
    { name: 'Spotify', price: 17.99, period: 'month' as const, from: '2026-09-11', payer: 'nita' as const, remind: true, active: true },
  ]
  assert.deepEqual(
    subPushes(subs, prefs, now).map((x) => x.title.replace(/\u00a0/g, ' ')),
    ['💳 Prime se cobra en una semana (49,90 €)', '💳 Spotify se cobra pasado mañana (17,99 €)'],
  )
  const h = healthPushes([{ owner: 'nita', kind: 'revision', date: '2025-10-10', next: '2026-10-10' }, { owner: 'kitos', kind: 'cita', date: '2026-10-10', next: null }], prefs, now)
  assert.deepEqual(
    h.map((x) => `${x.to}: ${x.title}`),
    ['nita: 🩺 Mañana tienes una revisión'],
  )
  const c = capsulePushes([{ from: 'nita', to: 'both', openAt: '2026-10-10' }, { from: 'kitos', to: 'nita', openAt: '2026-12-24' }], now)
  assert.deepEqual(
    c.map((x) => `${x.to}: ${x.title}`),
    ['kitos: 💌 Mañana podrás abrir una carta de Nita'],
  )
})

// ─── Catálogos del súper ────────────────────────────────────────────────────
import { mercadonaCategoryIds, packRows, parseAhorramas, parseMercadonaCategory } from './shops.js'

test('Mercadona: subcategorías y productos con precio', () => {
  assert.deepEqual(mercadonaCategoryIds({ results: [{ id: 12, name: 'Huevos, leche y mantequilla', categories: [{ id: 72, name: 'Leche y bebidas vegetales' }, { id: 75 }] }, { id: 13, categories: [] }] }), [72, 75])
  const cat = {
    id: 72,
    name: 'Leche y bebidas vegetales',
    categories: [
      {
        id: 72,
        name: 'Leche',
        products: [
          { id: '10379', display_name: 'Leche semidesnatada Hacendado', packaging: 'Brick', thumbnail: 'https://prod-mercadona.imgix.net/images/abc.jpg?fit=crop&h=300&w=300', price_instructions: { unit_price: '0.94', unit_size: 1, size_format: 'l', reference_price: '0.940', reference_format: 'L', approx_size: false } },
          { id: 3400, display_name: 'Plátano de Canarias', packaging: null, thumbnail: null, price_instructions: { unit_price: '0.35', unit_size: 0.18, size_format: 'kg', reference_price: '1.95', reference_format: 'kg', approx_size: true } },
          { id: 1, display_name: 'Sin precio', price_instructions: {} },
        ],
      },
    ],
  }
  const p = parseMercadonaCategory(cat)
  assert.equal(p.length, 2)
  assert.deepEqual(p[0], { store: 'mercadona', id: '10379', name: 'Leche semidesnatada Hacendado', pack: 'Brick 1 l', price: 0.94, ref: '0,94 €/L', image: 'https://prod-mercadona.imgix.net/images/abc.jpg' })
  assert.equal(p[1].pack, '~0,18 kg')
  assert.equal(p[1].ref, '1,95 €/kg')
  assert.equal(JSON.parse(packRows(p))[0][1], 'Leche semidesnatada Hacendado')
  assert.deepEqual(parseMercadonaCategory({ nada: true }), [])
})

test('Ahorramás: JSON-LD o fichas del listado', () => {
  const ld = `<html><script type="application/ld+json">{"@context":"https://schema.org","@type":"ItemList","itemListElement":[{"@type":"ListItem","item":{"@type":"Product","sku":"12345","name":"Leche entera Pascual 1 l","image":"/dw/image/leche.jpg","offers":{"@type":"Offer","price":"1.25","priceCurrency":"EUR"}}}]}</script></html>`
  assert.deepEqual(parseAhorramas(ld), [{ store: 'ahorramas', id: '12345', name: 'Leche entera Pascual 1 l', pack: '', price: 1.25, ref: '', image: 'https://www.ahorramas.com/dw/image/leche.jpg' }])
  const tiles = `<div class="product-grid">
    <div class="product" data-pid="61234"><div class="product-tile" data-gtm="{&quot;name&quot;:&quot;Huevos camperos docena&quot;,&quot;price&quot;:&quot;3.49&quot;}">
      <img class="tile-image" data-src="https://www.ahorramas.com/dw/huevos.jpg?sw=300" alt="Huevos camperos docena"/>
      <a class="link product-name-gtm" href="/huevos-61234.html">Huevos camperos docena</a>
      <span class="sales"><span class="value" content="3.49">3,49 €</span></span><span class="unit-price">0,29 € / ud</span>
    </div></div>
    <div class="product" data-pid="70001"><div class="product-tile">
      <a class="pdp-link" href="/pan.html"><span>Pan de molde</span> integral</a>
      <div class="price"><span class="sales">1,15 €</span></div><span class="format">450 g</span>
    </div></div>
    <div class="product" data-pid="80000"><a class="pdp-link">Sin precio</a></div>
  </div>`
  const t = parseAhorramas(tiles)
  assert.equal(t.length, 2)
  assert.deepEqual(t[0], { store: 'ahorramas', id: '61234', name: 'Huevos camperos docena', pack: '', price: 3.49, ref: '0,29 €/ud', image: 'https://www.ahorramas.com/dw/huevos.jpg?sw=300' })
  assert.equal(t[1].name, 'Pan de molde integral')
  assert.equal(t[1].price, 1.15)
  assert.equal(t[1].pack, '450 g')
  assert.deepEqual(parseAhorramas('<html>nada</html>'), [])
  // Como la web real de Ahorramás (oct 2026)
  const gtmLayer = encodeURIComponent(JSON.stringify({ id: '70865', name: 'Leche semidesnatada Alipende 1L', price: 0.83, brand: 'ALIPENDE' }))
  const real = `<script type="application/ld+json">{"@type":"Organization","name":"Ahorramas"}</script>
  <div class="product" data-pid="70865">     <div class="product-tile " data-brand="ALIPENDE" data-index="1" data-category1="L&aacute;cteos" data-category2="Leche">
   <!-- dwMarker="product" dwContentID="d5c45" --> <div class="image-container d-flex align-items-center"> <div class="promotions-container d-flex flex-column"> <div class="tile-promotions"> </div> </div>
   ${'<div class="wishlist-container"> <a class="wishlistTile wishlist-link d-flex" href="/on/demandware.store/Sites-Ahorramas-Site/es/Wishlist-AddProduct"><span class="wishlist-link-text js-wish" title="Mi lista"></span></a></div>'.repeat(20)}
   <a href="/leche-semidesnatada-alipende-1l-70865.html" class="product-pdp-link " data-gtm-layer="${gtmLayer}"><img class="tile-image" src="https://www.ahorramas.com/dw/image/v2/BFNH_PRD/on/demandware.static/-/Sites-ahorramas-master/default/dw1cfa46e2/Assets/070865_C1C1/large" alt="Leche semidesnatada Alipende 1L"/></a> </div>
   <div class="tile-body"> <div class="price"> <div class="price"> <span class="sales"> <span class="value"> 0,83 &euro; </span> </span> </div> <div class="unit-price-row price"> <!-- <span class="unit-price-per-unit gray">1.0 Kg</span> --> <span class="unit-price-per-unit grey"> 0,83&euro;/LITRO</span> </div> </div>
   <a href="/leche-semidesnatada-alipende-1l-70865.html" class="product-pdp-link " data-gtm-layer="${gtmLayer}"><h2 class="link product-name-gtm" data-brand="ALIPENDE">Leche semidesnatada Alipende 1L</h2></a> </div></div>
  <div class="product" data-pid="70866"><div class="product-tile"><div class="price"><span class="sales"><span class="value">1,05 &euro;</span></span></div><div class="unit-price-row price"><span class="unit-price-per-unit grey"> 1,05&euro;/LITRO</span></div><h2 class="link product-name-gtm">Leche entera Alipende 1L</h2></div></div>`
  const r = parseAhorramas(real)
  assert.deepEqual(r[0], { store: 'ahorramas', id: '70865', name: 'Leche semidesnatada Alipende 1L', pack: '', price: 0.83, ref: '0,83 €/L', image: 'https://www.ahorramas.com/dw/image/v2/BFNH_PRD/on/demandware.static/-/Sites-ahorramas-master/default/dw1cfa46e2/Assets/070865_C1C1/large' })
  assert.deepEqual([r[1].name, r[1].price, r[1].ref], ['Leche entera Alipende 1L', 1.05, '1,05 €/L'])
})

import { chorePushes } from './homeAlerts.js'

test('src/chores.ts es idéntico al de la app', () => {
  const here = fileURLToPath(new URL('../src/chores.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/chores.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('reto de tareas: resumen del domingo y ganador del mes', () => {
  const prefs = { nita: { ...DEFAULT_PREFS, home: true }, kitos: { ...DEFAULT_PREFS, home: true } }
  const chores = [{ id: 'f', points: 1 }, { id: 'b', points: 3 }]
  const logs = [
    { choreId: 'f', by: 'nita' as const, date: '2026-10-19', points: 1 },
    { choreId: 'b', by: 'nita' as const, date: '2026-10-27', points: 3 },
    { choreId: 'f', by: 'kitos' as const, date: '2026-10-28', points: 1 },
  ]
  const sunday = chorePushes(chores, logs, prefs, new Date('2026-10-25T20:00:00'))
  assert.equal(sunday.length, 2)
  assert.equal(sunday[0].title, '🏆 Reto de octubre: así va la semana')
  assert.equal(sunday[0].body, 'Esta semana: Nita 1 · Kitos 0\nEn octubre: Nita 4 · Kitos 1 (Nita va delante por 3 puntos)')
  const last = chorePushes(chores, logs, prefs, new Date('2026-10-31T20:00:00'))
  assert.equal(last[0].title, '🏆 Reto de octubre: ¡Gana Nita por 3 puntos! 🏆')
  assert.equal(chorePushes(chores, logs, prefs, new Date('2026-10-28T20:00:00')).length, 0)
  assert.equal(chorePushes([], logs, prefs, new Date('2026-10-25T20:00:00')).length, 0)
})

// ─── Muebles: leer productos de cualquier tienda ───────────────────────────
import { parsePrice as productPrice, parseProductPage, priceDropped, storeName } from './products.js'

test('muebles: precios escritos de mil maneras', () => {
  assert.equal(productPrice('1.299,00 €'), 1299)
  assert.equal(productPrice('1299.00'), 1299)
  assert.equal(productPrice('1,299.00'), 1299)
  assert.equal(productPrice('899'), 899)
  assert.equal(productPrice('1.299'), 1299)
  assert.equal(productPrice('8.99'), 8.99)
  assert.equal(productPrice('49,95'), 49.95)
  assert.equal(productPrice(749), 749)
  assert.equal(productPrice('gratis'), null)
  assert.equal(storeName('https://www.kavehome.com/es/es/p/sofa-dyna'), 'Kave Home')
  assert.equal(storeName('https://www.ikea.com/es/es/p/kivik-sofa-123/'), 'IKEA')
  assert.equal(storeName('https://www.tienda-rara.es/x'), 'tienda-rara.es')
  assert.equal(priceDropped(899, 749), true)
  assert.equal(priceDropped(899, 898.5), false)
  assert.equal(priceDropped(null, 10), false)
})

test('muebles: nombre, foto y precio de una página de producto', () => {
  const ld = `<html><head><meta property="og:title" content="Otro título"><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebPage"},{"@type":"Product","name":"Sofá Dyna 3 plazas","image":["https://media.kavehome.com/dyna.jpg"],"offers":{"@type":"Offer","price":"899.00","priceCurrency":"EUR"}}]}</script></head></html>`
  assert.deepEqual(parseProductPage(ld, 'https://kavehome.com/es/es/p/dyna'), { title: 'Sofá Dyna 3 plazas', image: 'https://media.kavehome.com/dyna.jpg', price: 899, store: 'Kave Home' })
  const og = `<html><head><title>x</title><meta property="og:title" content="Mesa de comedor Ronda &amp; sillas | Sklum"><meta property="og:image" content="//cdn.sklum.com/mesa.jpg"><meta property="product:price:amount" content="249,95"></head></html>`
  assert.deepEqual(parseProductPage(og, 'https://www.sklum.com/es/mesa'), { title: 'Mesa de comedor Ronda & sillas', image: 'https://cdn.sklum.com/mesa.jpg', price: 249.95, store: 'Sklum' })
  const bare = `<html><head><title>KIVIK Sofá 3 plazas - IKEA</title></head><body><span itemprop="price" content="599"></span></body></html>`
  assert.deepEqual(parseProductPage(bare, 'https://www.ikea.com/es/es/p/kivik/'), { title: 'KIVIK Sofá 3 plazas', image: '', price: 599, store: 'IKEA' })
})

// ─── bbs (Nita, Kitos y María) ──────────────────────────────────────────────

import { addedPushes as bbsAdded, endingPushes as bbsEnding, parseBbsItem } from './bbs.js'

test('src/bbs.ts es idéntico al de la app', () => {
  const here = fileURLToPath(new URL('../src/bbs.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/bbs.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('bbs: lo que apunta María avisa a Nita y a Kitos; lo que se acaba, a los tres', () => {
  const i = parseBbsItem('x', { title: 'Mercadillo', kind: 'expo', addedBy: 'maria', from: '2026-12-05', to: '2026-12-08' })
  assert.deepEqual(bbsAdded(i).map((p) => p.to), ['nita', 'kitos'])
  const [r] = bbsEnding([i], '2026-12-06')
  assert.equal(r.step, '2')
  assert.deepEqual(r.pushes.map((p) => p.to), ['nita', 'kitos', 'maria'])
})

test('training.ts es la misma copia que la de la app', () => {
  const here = fileURLToPath(new URL('../src/training.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/training.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('challenges.ts es la misma copia que la de la app', () => {
  const here = fileURLToPath(new URL('../src/challenges.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/challenges.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('activity.ts es la misma copia que la de la app', () => {
  const here = fileURLToPath(new URL('../src/activity.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/activity.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})

test('energy.ts es la misma copia que la de la app', () => {
  const here = fileURLToPath(new URL('../src/energy.ts', import.meta.url))
  const app = fileURLToPath(new URL('../../src/lib/energy.ts', import.meta.url))
  assert.equal(readFileSync(here, 'utf8'), readFileSync(app, 'utf8'))
})
