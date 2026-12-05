import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lastDays, parseIngest, sessionToWorkout, setupCode, sleepText, syncedText, weekSummary, type ActivityDay } from '../src/lib/activity.ts'

const TOKEN = 'a'.repeat(40)
const day = (date: string, o: Partial<ActivityDay> = {}): ActivityDay => ({ date, steps: null, km: null, sleepMin: null, sleepStart: null, sleepEnd: null, restingHr: null, ...o })

test('parseIngest: exige persona y token, y quita lo que no vale', () => {
  assert.throws(() => parseIngest({ token: TOKEN }, '2026-12-05'), /person/)
  assert.throws(() => parseIngest({ person: 'nita', token: 'corto' }, '2026-12-05'), /token/)
  const r = parseIngest(
    {
      person: 'kitos',
      token: TOKEN,
      days: [
        { date: '2026-12-04', steps: 8123.4, km: 6.1234, sleepMin: 431, restingHr: 58 },
        { date: '2026-12-06', steps: 100 }, // futuro
        { date: 'ayer', steps: 100 },
        { date: '2026-12-03', steps: -5, restingHr: 400 }, // todo inválido → fuera
      ],
      weights: [
        { date: '2026-12-01', kg: 80.04 },
        { date: '2026-12-01', kg: 79.6 },
        { date: '2026-12-02', kg: 5 },
      ],
      sessions: [
        { id: 'abc-1', start: '2026-12-04T19:00:00', minutes: 35, type: 'walking', km: 3.2 },
        { id: 'x/../y', start: '2026-12-04T08:00:00', minutes: 50, type: 'raro', title: '  Pesas  ' },
        { id: 'z', start: '2026-12-04T08:00:00', minutes: 0 },
      ],
    },
    '2026-12-05',
  )
  assert.equal(r.person, 'kitos')
  assert.deepEqual(r.days, [day('2026-12-04', { steps: 8123, km: 6.12, sleepMin: 431, restingHr: 58 })])
  assert.deepEqual(r.weights, [{ date: '2026-12-01', kg: 79.6 }])
  assert.equal(r.sessions.length, 2)
  assert.equal(r.sessions[0].date, '2026-12-04')
  assert.equal(r.sessions[1].id, 'xy')
  assert.equal(r.sessions[1].type, 'other')
  assert.equal(r.sessions[1].title, 'Pesas')
})

test('lastDays y weekSummary: la media de pasos no cuenta hoy (aún no ha acabado)', () => {
  const days = [day('2026-12-05', { steps: 500, sleepMin: 400 }), day('2026-12-04', { steps: 10000, sleepMin: 480, restingHr: 60 }), day('2026-12-03', { steps: 6000, restingHr: 62 }), day('2026-11-27', { steps: 4000 })]
  const l = lastDays(days, '2026-12-05')
  assert.equal(l.length, 7)
  assert.equal(l[6].date, '2026-12-05')
  assert.equal(l[0].date, '2026-11-29')
  assert.equal(l[5].day?.steps, 10000)
  const s = weekSummary(days, '2026-12-05')
  assert.equal(s.steps, 8000)
  assert.equal(s.stepsBefore, 4000)
  assert.equal(s.sleepMin, 440)
  assert.equal(s.restingHr, 61)
  assert.equal(s.activeDays, 1)
})

test('textos: sueño y última sincronización', () => {
  assert.equal(sleepText(445), '7 h 25 min')
  assert.equal(sleepText(420), '7 h')
  assert.equal(sleepText(40), '40 min')
  assert.equal(sleepText(null), '—')
  const now = new Date('2026-12-05T12:00:00')
  assert.equal(syncedText(null, now), 'Aún no ha llegado nada')
  assert.equal(syncedText(new Date('2026-12-05T11:59:30'), now), 'Ahora mismo')
  assert.equal(syncedText(new Date('2026-12-05T11:20:00'), now), 'Hace 40 min')
  assert.equal(syncedText(new Date('2026-12-05T11:00:00'), now), 'Hace 1 hora')
  assert.equal(syncedText(new Date('2026-12-03T12:00:00'), now), 'Hace 2 días')
})

test('sessionToWorkout: cardio con minutos y km; fuerza sin ejercicios; id fijo', () => {
  const w = sessionToWorkout({ id: 's1', date: '2026-12-04', start: '2026-12-04T19:00', minutes: 35, type: 'walking', title: null, km: 3.2, kcal: null }, 'nita')
  assert.equal(w.id, 'hc-nita-s1')
  assert.equal(w.name, 'Caminar')
  assert.deepEqual(w.entries, [{ name: 'Caminar', group: 'cardio', sets: [], minutes: 35, km: 3.2 }])
  const f = sessionToWorkout({ id: 's2', date: '2026-12-04', start: '2026-12-04T08:00', minutes: 50, type: 'strength', title: 'Pierna', km: null, kcal: null }, 'kitos')
  assert.equal(f.name, 'Pierna')
  assert.deepEqual(f.entries, [])
})

test('setupCode: dirección, persona y token en base64', () => {
  assert.equal(Buffer.from(setupCode('https://x.net/f', 'nita', TOKEN), 'base64').toString(), `https://x.net/f|nita|${TOKEN}`)
})
