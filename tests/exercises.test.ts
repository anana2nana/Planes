import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { EXERCISE_DB } from '../src/lib/exerciseDb.ts'
import { EQUIPMENT, MUSCLES, buildExercises, exerciseFacts, exerciseKey, findExercise, normName, parseCustomExercise, photoOf, searchExercises, similarExercises, type CustomExercise } from '../src/lib/exercises.ts'
import { GROUPS, bestSet, groupOf, lastTime, type MuscleGroup, type Workout } from '../src/lib/fitness.ts'

const isGroup = (v: unknown): v is MuscleGroup => typeof v === 'string' && v in GROUPS

test('el catálogo está bien formado y cada foto existe', () => {
  const ids = new Set<string>()
  const names = new Map<string, string>()
  for (const e of EXERCISE_DB) {
    assert.ok(!ids.has(e.id), `id repetido ${e.id}`)
    ids.add(e.id)
    assert.ok(e.group in GROUPS, e.id)
    assert.ok(e.equipment in EQUIPMENT, e.id)
    for (const m of [...e.muscles, ...e.secondary]) assert.ok(m in MUSCLES, `${e.id}: ${m}`)
    // Ningún nombre ni alias apunta a dos ejercicios distintos.
    for (const n of [e.name, ...(e.aliases ?? [])]) {
      const prev = names.get(normName(n))
      assert.ok(!prev || prev === e.id, `«${n}» está en ${prev} y en ${e.id}`)
      names.set(normName(n), e.id)
    }
    if (e.img) for (const f of [0, 1]) assert.ok(existsSync(`public/ex/${e.id}/${f}.webp`), `falta la foto ${e.id}/${f}`)
  }
  assert.ok(EXERCISE_DB.length > 850)
  // Los elegidos a mano (con consejo) van primero.
  const firstMore = EXERCISE_DB.findIndex((e) => e.more)
  assert.ok(firstMore > 120 && EXERCISE_DB.slice(firstMore).every((e) => e.more))
})

test('la rutina de Synergym de Nita se encuentra con sus nombres', () => {
  const synergym = {
    'Cinta de correr': 'walking-treadmill',
    'Prensa de piernas sentado': 'leg-press',
    'Máquina curl femoral tumbado': 'lying-leg-curls',
    'Extensión de piernas sentado': 'leg-extensions',
    'Gemelos de pie': 'standing-calf-raises',
    'Máquina de crunch abdominal': 'ab-crunch-machine',
    'Escalera mecánica': 'step-mill',
    'Press de pectoral en máquina': 'machine-bench-press',
    'Remo en polea baja (polea)': 'seated-cable-rows',
    'Elevaciones laterales sentado': 'seated-side-lateral-raise',
    'Curl de bíceps de pie': 'dumbbell-bicep-curl',
    'Extensión de codo (polea)': 'triceps-pushdown',
    'Bicicleta estática': 'bicycling-stationary',
    Abdominales: 'crunches',
  }
  for (const [name, id] of Object.entries(synergym)) assert.equal(findExercise(name)?.id, id, name)
  // Sin tildes ni mayúsculas también.
  assert.equal(findExercise('extension de CODO (polea)')?.id, 'triceps-pushdown')
  assert.equal(findExercise('Mi invento'), null)
})

test('los nombres antiguos del catálogo siguen valiendo (y el historial los junta)', () => {
  for (const old of ['Press banca', 'Jalón al pecho', 'Prensa', 'Curl femoral', 'Gemelos', 'Hip thrust', 'Abducción en máquina', 'Pájaros', 'Extensión en polea', 'Plancha', 'Crunch', 'Cinta', 'Bici', 'Elíptica', 'Nadar', 'Yoga', 'Fondos', 'Pullover', 'Sentadilla búlgara', 'Remo (máquina)', 'Comba', 'Caminar', 'Clase'])
    assert.ok(findExercise(old), old)
  assert.equal(groupOf('press banca'), 'pecho')
  assert.equal(groupOf('Hip thrust'), 'gluteo')
  assert.equal(exerciseKey('Prensa'), exerciseKey('Prensa de piernas sentado'))
  assert.equal(exerciseKey('Mi invento  '), 'mi invento')
  const w = (id: string, date: string, name: string, kg: number): Workout => ({
    id,
    owner: 'nita',
    date,
    routineId: null,
    name: '',
    notes: '',
    duration: null,
    entries: [{ name, group: 'pierna', sets: [{ kg, reps: 12, done: true }], minutes: null, km: null }],
  })
  const hist = [w('a', '2026-11-01', 'Prensa', 20), w('b', '2026-11-08', 'Prensa de piernas sentado', 30)]
  assert.equal(lastTime(hist, 'Prensa de piernas')?.entry.sets[0].kg, 30)
  assert.equal(bestSet(hist, 'prensa')?.kg, 30)
})

test('buscar: sin tildes, por músculo y con filtros', () => {
  const all = buildExercises()
  const names = (f: Parameters<typeof searchExercises>[1]) => searchExercises(all, f).map((e) => e.name)
  assert.equal(names({ q: 'prensa' })[0], 'Prensa de piernas')
  assert.ok(names({ q: 'gluteo' }).includes('Hip thrust'))
  assert.ok(names({ q: 'extension triceps' }).includes('Extensión de tríceps en polea'))
  assert.ok(names({ group: 'pierna', equipment: 'maquina' }).every((n) => findExercise(n)?.equipment === 'maquina'))
  assert.deepEqual(names({ only: ['leg-press', 'barbell-hip-thrust'] }), ['Prensa de piernas', 'Hip thrust'])
  assert.deepEqual(names({ q: 'zzz' }), [])
})

test('parecidos: mismo grupo y mismo músculo primero', () => {
  const all = buildExercises()
  const press = findExercise('Press de pecho en máquina', all)!
  const sim = similarExercises(all, press)
  assert.equal(sim.length, 8)
  assert.ok(sim.every((e) => e.group === 'pecho' && e.id !== press.id))
  // Primero los conocidos, no los raros del resto de la base.
  assert.ok(sim.slice(0, 5).every((e) => !e.more), sim.map((e) => e.name).join(', '))
  const curl = findExercise('Curl femoral tumbado', all)!
  assert.ok(similarExercises(all, curl, 3).every((e) => e.muscles[0] === 'isquios'))
  // El cardio solo se cambia por cardio.
  const cinta = findExercise('Cinta', all)!
  assert.ok(similarExercises(all, cinta).every((e) => e.measure === 'cardio'))
})

test('lo vuestro: ejercicios propios y fotos de las máquinas de vuestro gimnasio', () => {
  const custom: CustomExercise[] = [
    { id: 'c1', base: null, name: 'Hip thrust en máquina', group: 'gluteo', equipment: 'maquina', measure: 'reps', photo: 'data:image/jpeg;base64,xx', note: '', by: 'nita' },
    { id: 'c2', base: 'leg-press', name: 'Prensa de piernas', group: 'pierna', equipment: 'maquina', measure: 'reps', photo: 'data:image/jpeg;base64,yy', note: 'La del fondo, asiento en el 5', by: 'nita' },
  ]
  const all = buildExercises(custom)
  assert.equal(all[0].name, 'Hip thrust en máquina')
  assert.equal(findExercise('hip thrust en maquina', all)?.id, 'c1')
  const prensa = findExercise('Prensa', all)!
  assert.equal(prensa.note, 'La del fondo, asiento en el 5')
  assert.equal(photoOf(prensa), 'data:image/jpeg;base64,yy')
  assert.equal(photoOf(findExercise('Hip thrust', all)!, 1), '/ex/barbell-hip-thrust/1.webp')
  assert.equal(photoOf(findExercise('Yoga', all)!), null)
  assert.equal(all.length, EXERCISE_DB.length + 1)
  assert.equal(exerciseFacts(findExercise('Prensa', all)!), 'Máquina · Cuádriceps')
  const p = parseCustomExercise('z', { name: 'X', group: 'nave', equipment: 'cohete', measure: 'otra', photo: 'http://x', base: 'no-existe' }, isGroup)
  assert.deepEqual([p.group, p.equipment, p.measure, p.photo, p.base], ['otro', 'otro', 'reps', null, null])
})
