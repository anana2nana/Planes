import { test } from 'node:test'
import assert from 'node:assert/strict'
import { challengePushes, challengeState, challengeTemplates, challengeText, parseChallenge, ranking, scoreOf, togetherDays, type Challenge, type ChallengeWorkout } from '../src/lib/challenges.ts'

const set = (done = true, warmup = false) => ({ done, warmup, reps: 10 })
const w = (owner: 'nita' | 'kitos', date: string, opts: Partial<ChallengeWorkout> = {}): ChallengeWorkout => ({
  owner,
  date,
  duration: 50,
  entries: [{ group: 'pecho', minutes: null, km: null, sets: [set(), set(), set(false), set(true, true)] }],
  ...opts,
})
const cinta = (minutes: number, km: number | null = null) => ({ group: 'cardio', minutes, km, sets: [] })
const ws: ChallengeWorkout[] = [
  w('nita', '2026-12-01'),
  w('nita', '2026-12-01'), // mismo día: cuenta una vez
  w('nita', '2026-12-03', { entries: [cinta(35, 3.2)] }),
  w('kitos', '2026-12-03'),
  w('kitos', '2026-12-05', { with: 'nita' }),
  w('kitos', '2026-11-30'), // fuera
]
const base: Challenge = { id: 'c1', title: '¿Quién más días?', emoji: '📅', metric: 'days', mode: 'versus', target: null, from: '2026-12-01', to: '2026-12-31', people: ['nita', 'kitos'], createdBy: 'nita', prize: 'Quien pierda hace la cena' }

test('puntuación por medida', () => {
  assert.equal(scoreOf(ws, 'nita', 'days', '2026-12-01', '2026-12-31'), 2)
  assert.equal(scoreOf(ws, 'kitos', 'days', '2026-12-01', '2026-12-31'), 2)
  assert.equal(scoreOf(ws, 'nita', 'minutes', '2026-12-01', '2026-12-31'), 150)
  assert.equal(scoreOf(ws, 'nita', 'cardio', '2026-12-01', '2026-12-31'), 35)
  assert.equal(scoreOf(ws, 'nita', 'km', '2026-12-01', '2026-12-31'), 3.2)
  // Series hechas, sin calentamiento ni las no marcadas.
  assert.equal(scoreOf(ws, 'kitos', 'sets', '2026-12-01', '2026-12-31'), 4)
})

test('versus: empate, quién va ganando, quién ganó', () => {
  const st = challengeState(base, ws, '2026-12-10')
  assert.equal(st.phase, 'live')
  assert.equal(st.daysLeft, 21)
  assert.deepEqual(st.leaders, ['nita', 'kitos'])
  assert.match(challengeText(base, st), /empatados \(2 días\)/)
  const more = [...ws, w('kitos', '2026-12-09')]
  assert.equal(challengeText(base, challengeState(base, more, '2026-12-10')), 'Va ganando Kitos')
  assert.equal(challengeText(base, challengeState(base, more, '2027-01-01')), 'Ganó Kitos')
  assert.equal(challengeText(base, challengeState(base, [], '2026-12-10')), 'Aún nadie ha empezado')
  assert.equal(challengeState(base, ws, '2026-11-20').phase, 'upcoming')
})

test('entre los dos y cada uno', () => {
  const together: Challenge = { ...base, mode: 'together', target: 5 }
  assert.equal(challengeText(together, challengeState(together, ws, '2026-12-10')), 'Lleváis 4 días: falta 1 día')
  assert.equal(challengeText(together, challengeState(together, [...ws, w('nita', '2026-12-08')], '2026-12-10')), '¡Conseguido! Entre los dos, 5 días 🎉')
  assert.equal(challengeText(together, challengeState(together, ws, '2027-01-02')), 'Os quedasteis a 1 día de la meta')
  const each: Challenge = { ...base, mode: 'each', metric: 'cardio', target: 30 }
  assert.equal(challengeText(each, challengeState(each, ws, '2026-12-10')), 'Aún le falta a Kitos')
  const st = challengeState(each, ws, '2026-12-10')
  assert.equal(st.scores[0].pct, 1)
})

test('aviso el día después de acabar, con el premio', () => {
  const c = { ...base, to: '2026-12-05' }
  assert.equal(challengePushes([c], ws, new Date(2026, 11, 5, 20)).length, 0)
  const p = challengePushes([c, { ...c, id: 'c2', people: ['nita', 'kitos', 'maria'] }], [...ws, w('nita', '2026-12-04')], new Date(2026, 11, 6, 20))
  assert.equal(p.length, 5)
  assert.equal(p[0].title, '📅 Reto terminado: ¿Quién más días?')
  assert.equal(p[0].body, 'Ganó Nita\nNita 3 días · Kitos 2 días\n🎁 Quien pierda hace la cena')
  // Empate: sin premio.
  assert.doesNotMatch(challengePushes([c], ws, new Date(2026, 11, 6, 20))[0].body, /🎁/)
})

test('juntos: los días que entrenasteis los dos o que lo marcasteis', () => {
  assert.deepEqual(togetherDays(ws, 'nita', 'kitos', '2026-12-01', '2026-12-31'), ['2026-12-03', '2026-12-05'])
})

test('ranking del mes, plantillas y lectura segura', () => {
  const r = ranking(ws, ['nita', 'kitos'], '2026-12-01', '2026-12-31')
  assert.deepEqual(r.map((x) => x.metric), ['days', 'minutes', 'sets', 'cardio'])
  assert.equal(r[1].rows[0].who, 'nita')
  const t = challengeTemplates('2026-12-09') // miércoles
  assert.equal(t[0].title, '¿Quién va más días en diciembre?')
  assert.equal(t[0].to, '2026-12-31')
  assert.equal(t[2].to, '2026-12-13')
  assert.equal(t[0].from, '2026-12-01')
  assert.equal(t[2].from, '2026-12-07')
  const c = parseChallenge('x', { title: 3, metric: 'raro', from: '2026-12-10', to: '2026-12-01', people: ['nita', 'nita', 'otro'], target: -1 })
  assert.deepEqual([c.title, c.metric, c.mode, c.to, c.people, c.target], ['Reto', 'days', 'versus', '2026-12-10', ['nita'], null])
})
