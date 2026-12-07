// Todas las fechas (repeticiones, "hoy", "mañana") en hora de España.
process.env.TZ = 'Europe/Madrid'

import { createHash, timingSafeEqual } from 'node:crypto'
import { initializeApp } from 'firebase-admin/app'
import { FieldValue, Timestamp, getFirestore, type DocumentSnapshot } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import { logger, setGlobalOptions } from 'firebase-functions/v2'
import { onDocumentCreated, onDocumentWritten } from 'firebase-functions/v2/firestore'
import { HttpsError, onCall, onRequest } from 'firebase-functions/v2/https'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { defineString } from 'firebase-functions/params'
import { parseRepeat } from './recurrence.js'
import { BBS_PEOPLE, addedPushes as bbsAddedPushes, endingPushes as bbsEndingPushes, parseBbsItem, ymdOf as bbsYmd, type BbsPerson, type BbsPush } from './bbs.js'
import { parseIngest, type IngestPayload } from './activity.js'
import { ECB_EURIBOR_URL, parseEcbCsv } from './euribor.js'
import { BOE_HTML_URL, BOE_SUMARIO_URL, BOE_XML_URL, ESIOS_PVPC_URL, REDATA_PVPC_URL, findGasItems, gasAlert, greenAlert, parseEsiosPvpc, parseGasResolution, parseReDataPvpc, tomorrowAlert, type GasPeriod, type GasTariff, type HourPrice } from './energy.js'
import { chorePushes, giftPushes, homePushes, petPushes, type GiftLite, capsulePushes, healthPushes, paperPushes, subPushes, upkeepPushes, type UpkeepLite } from './homeAlerts.js'
import { buildIcs, feedPlans, type IcsPlan } from './ics.js'
import { challengePushes, parseChallenge, type ChallengeWorkout } from './challenges.js'
import { parsePlan, todayLine, trainingPushes, type RoutineLite, type TrainingPlan, type Who as TrainWho, type WorkoutLite } from './training.js'
import type { CareItem } from './pet.js'
import { parseProductPage, priceDropped } from './products.js'
import { mercadonaCategoryIds, packRows, parseAhorramas, parseMercadonaCategory, type ShopProduct } from './shops.js'
import type { Amount, CategoryId, Fund, HomeConfig, HomeItem, MonthlySchedule } from './home.js'
import { eur as euros } from './home.js'
import {
  LATE_GRACE_MIN,
  activityPushes,
  digestPush,
  overduePush,
  DEFAULT_PREFS,
  mealLine,
  onThisDayLine,
  menuReminder,
  type MealLite,
  normalizePrefs,
  specialDay,
  reminderPushes,
  rolloverDue,
  type NotifPrefs,
  type Person,
  type PlanData,
  type Push,
} from './logic.js'

// europe-west1 es la región que corresponde a Firestore en eur3.
setGlobalOptions({ region: 'europe-west1', maxInstances: 2 })

initializeApp()
const db = getFirestore()

const NITA_EMAIL = defineString('NITA_EMAIL', { description: 'Email de Google de Nita' })
const KITOS_EMAIL = defineString('KITOS_EMAIL', { description: 'Email de Google de Kitos' })
// Solo para bbs (la app de planes con María). Vacío = María aún no puede probar los avisos.
const MARIA_EMAIL = defineString('MARIA_EMAIL', { default: '', description: 'Email de Google de María (solo bbs)' })

const isEmulator = process.env.FUNCTIONS_EMULATOR === 'true'

// ─── Helpers ────────────────────────────────────────────────────────────────

const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

function toPlan(snap: DocumentSnapshot): PlanData | null {
  if (!snap.exists) return null
  const d = snap.data()!
  return {
    id: snap.id,
    kind: d.kind === 'event' || d.kind === 'task' ? d.kind : 'plan',
    title: d.title ?? '',
    assignee: d.assignee ?? 'both',
    groupId: d.groupId ?? null,
    dueMs: d.dueAt instanceof Timestamp ? d.dueAt.toMillis() : null,
    allDay: d.allDay ?? false,
    done: d.done ?? false,
    doneBy: d.doneBy ?? null,
    createdBy: d.createdBy ?? 'nita',
    remindersSent: d.remindersSent ?? [],
    spawnedFrom: d.spawnedFrom ?? null,
    repeat: parseRepeat(d.repeat),
    remindWeekBefore: d.remindWeekBefore === true,
  }
}

async function loadPrefs(): Promise<Record<Person, NotifPrefs>> {
  const data = (await db.doc('config/notifications').get()).data() ?? {}
  return { nita: normalizePrefs(data.nita), kitos: normalizePrefs(data.kitos) }
}

/** Envía una notificación a todos los dispositivos registrados de una persona. */
async function send(push: Push) {
  const devices = await db.collection('devices').where('person', '==', push.to).get()
  const tokens = devices.docs.map((d) => d.get('token') as string).filter(Boolean)

  if (isEmulator) {
    logger.info(`[push → ${push.to}] ${push.title} — ${push.body}`, { devices: tokens.length })
    return
  }
  if (tokens.length === 0) return

  // Mensaje solo de datos: el service worker (public/sw.js) decide cómo mostrarlo.
  const res = await getMessaging().sendEachForMulticast({
    tokens,
    data: { title: push.title, body: push.body, tag: push.tag, kind: push.kind, url: '/' },
    webpush: { headers: { Urgency: 'high', TTL: String(push.kind === 'reminder' ? 3600 : 86400) } },
  })

  // Limpia los dispositivos cuyo token ya no es válido (app desinstalada, permisos revocados…).
  const stale = res.responses
    .map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test(r.error?.code ?? '') ? tokens[i] : null))
    .filter((t): t is string => !!t)
  await Promise.all(stale.map((t) => db.doc(`devices/${t}`).delete()))
  logger.info(`push → ${push.to}: ${res.successCount} ok, ${res.failureCount} fallos, ${stale.length} tokens limpiados`)
}

// ─── Avisos al crear / completar planes ────────────────────────────────────

export const onPlanWritten = onDocumentWritten('plans/{planId}', async (event) => {
  const before = event.data?.before ? toPlan(event.data.before) : null
  const after = event.data?.after ? toPlan(event.data.after) : null

  // Si cambia la fecha tope, los recordatorios vuelven a empezar.
  if (before && after && before.dueMs !== after.dueMs && after.remindersSent.length > 0) {
    await event.data!.after.ref.update({ remindersSent: [] })
  }

  const pushes = activityPushes(before, after, Date.now())
  if (pushes.length === 0) return
  const prefs = await loadPrefs()
  await Promise.all(pushes.filter((p) => prefs[p.to].activity).map(send))
})

// ─── Recordatorios antes de la fecha tope ──────────────────────────────────

export const sendReminders = onSchedule({ schedule: 'every 5 minutes', timeZone: 'Europe/Madrid' }, async () => {
  const now = Date.now()
  const prefs = await loadPrefs()
  // + 1 semana por el aviso previo de las citas (cumpleaños).
  const maxLead = Math.max(7 * 24 * 60, ...prefs.nita.leads, ...prefs.kitos.leads)

  const snap = await db
    .collection('plans')
    .where('done', '==', false)
    .where('dueAt', '>=', Timestamp.fromMillis(now - LATE_GRACE_MIN * 60_000))
    .where('dueAt', '<=', Timestamp.fromMillis(now + (maxLead + 5) * 60_000))
    .get()

  for (const doc of snap.docs) {
    const plan = toPlan(doc)!
    const { pushes, markSent } = reminderPushes(plan, prefs, now)
    if (markSent.length === 0) continue
    // Marcamos primero para no repetir el aviso si el envío falla a medias.
    await doc.ref.update({ remindersSent: FieldValue.arrayUnion(...markSent) })
    await Promise.all(pushes.map(send))
  }

  // Citas repetidas que ya pasaron → a su siguiente fecha (el cambio de fecha
  // reinicia sus recordatorios en onPlanWritten).
  const past = await db
    .collection('plans')
    .where('kind', '==', 'event')
    .where('dueAt', '<', Timestamp.fromMillis(now - LATE_GRACE_MIN * 60_000))
    .get()
  for (const doc of past.docs) {
    const next = rolloverDue(toPlan(doc)!, now)
    if (next !== null) await doc.ref.update({ dueAt: Timestamp.fromMillis(next) })
  }
})

// ─── Notificación de prueba (botón en Ajustes) ─────────────────────────────

/** Persona a partir del usuario que llama (o null si no es ninguno de los dos). */
function personOf(auth: { token: { email?: string; email_verified?: boolean } } | undefined): Person | null {
  const email = (auth?.token.email ?? '').toLowerCase()
  if (!email || auth?.token.email_verified !== true) return null
  if (email === NITA_EMAIL.value().toLowerCase()) return 'nita'
  if (email === KITOS_EMAIL.value().toLowerCase()) return 'kitos'
  return null
}

export const sendTestNotification = onCall(async (req) => {
  const person = personOf(req.auth)
  if (!person) throw new HttpsError('permission-denied', 'Este espacio es privado.')
  await send({
    to: person,
    kind: 'reminder',
    title: '🎉 ¡Notificaciones activadas!',
    body: 'Así te avisaremos de vuestros planes.',
    tag: 'test',
  })
  return { ok: true }
})

// ─── Euríbor (para el simulador de hipoteca) ───────────────────────────────

async function storeEuribor() {
  const res = await fetch(ECB_EURIBOR_URL, { headers: { Accept: 'text/csv' } })
  if (!res.ok) throw new Error(`BCE respondió ${res.status}`)
  const history = parseEcbCsv(await res.text())
  const last = history[history.length - 1]
  if (!last) throw new Error('El BCE no devolvió datos')
  await db.doc('rates/euribor').set({
    value: last.value,
    month: last.month,
    history,
    source: 'BCE · Euribor 1-year (media mensual)',
    updatedAt: FieldValue.serverTimestamp(),
  })
  logger.info(`Euríbor ${last.month}: ${last.value} %`)
  return last
}

/** Cada mañana (el BCE publica la media de cada mes a primeros del siguiente). */
export const updateEuribor = onSchedule({ schedule: 'every day 08:30', timeZone: 'Europe/Madrid' }, async () => {
  await storeEuribor()
})

/** Botón "Actualizar" del simulador. */
export const refreshEuribor = onCall(async (req) => {
  if (!personOf(req.auth)) throw new HttpsError('permission-denied', 'Este espacio es privado.')
  try {
    return await storeEuribor()
  } catch (e) {
    throw new HttpsError('unavailable', (e as Error).message)
  }
})

// ─── Resumen de la mañana ──────────────────────────────────────────────────

/** Cada hora en punto: a quien tenga el resumen a esta hora, le manda lo de hoy. */
export const dailyDigest = onSchedule({ schedule: '0 * * * *', timeZone: 'Europe/Madrid' }, async () => {
  const now = new Date()
  const prefs = await loadPrefs()
  const people = (['nita', 'kitos'] as const).filter((p) => prefs[p].digest && prefs[p].digestHour === now.getHours())
  // Quien no quiere el resumen recibe igualmente lo que lleva atrasado, a la hora de siempre (8:00).
  const lateOnly = (['nita', 'kitos'] as const).filter((p) => !prefs[p].digest && prefs[p].reminders && now.getHours() === DEFAULT_PREFS.digestHour)
  if (people.length === 0 && lateOnly.length === 0) return
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
  const snap = await db.collection('plans').where('done', '==', false).where('dueAt', '<', Timestamp.fromDate(endOfToday)).get()
  const plans = snap.docs.map((d) => toPlan(d)!)
  for (const person of lateOnly) {
    const push = overduePush(person, plans, now.getTime())
    if (push) await send(push)
  }
  if (people.length === 0) return
  const since = (await db.doc('config/couple').get()).get('since')
  const special = typeof since === 'string' ? specialDay(since, now) : null
  const todayKey = ymdOf(now)
  const meals = (await db.collection('meals').where('date', '==', todayKey).get()).docs.map((d) => d.data() as MealLite)
  const memories = (await db.collection('memories').where('md', '==', todayKey.slice(5)).get()).docs.map((d) => ({ title: String(d.get('title') ?? ''), date: String(d.get('date') ?? '') }))
  const remember = onThisDayLine(memories, now)
  const training = await loadTraining(30)
  for (const person of people) {
    const gym = todayLine(training.plans[person], training.routines, training.workouts, person, todayKey)
    const extra = [special, remember, mealLine(meals, person), gym].filter(Boolean).join('\n') || null
    const push = digestPush(person, plans, now.getTime(), extra)
    if (push) await send(push)
  }
})

// ─── Plan de entreno (config/training, routines, workouts) ───

/** Planes de cada uno, rutinas y entrenos de los últimos `days` días (para la racha hacen falta semanas). */
async function loadTraining(days: number) {
  const t = new Date()
  const since = ymdOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() - days))
  const [cfg, rs, ws] = await Promise.all([db.doc('config/training').get(), db.collection('routines').get(), db.collection('workouts').where('date', '>=', since).get()])
  const who = (v: unknown): TrainWho => (v === 'kitos' || v === 'maria' ? v : 'nita')
  const plans: Record<TrainWho, TrainingPlan | null> = {
    nita: cfg.get('nita') ? parsePlan(cfg.get('nita')) : null,
    kitos: cfg.get('kitos') ? parsePlan(cfg.get('kitos')) : null,
    maria: cfg.get('maria') ? parsePlan(cfg.get('maria')) : null,
  }
  const routines: RoutineLite[] = rs.docs.map((d) => ({ id: d.id, owner: who(d.get('owner')), name: String(d.get('name') ?? ''), days: Array.isArray(d.get('days')) ? d.get('days').filter((x: unknown) => typeof x === 'number') : [] }))
  const workouts: WorkoutLite[] = ws.docs.map((d) => ({ owner: who(d.get('owner')), date: String(d.get('date') ?? ''), routineId: typeof d.get('routineId') === 'string' ? d.get('routineId') : null }))
  return { plans, routines, workouts }
}

// ─── Avisos de la casa (cooperativa) ───────────────────────────────────────

function parseHome(d: Record<string, unknown> | undefined): HomeConfig | null {
  if (!d || typeof d.basePrice !== 'number') return null
  const m = (d.mortgage ?? {}) as Partial<HomeConfig['mortgage']>
  const s = (d.monthlySaving ?? {}) as Partial<HomeConfig['monthlySaving']>
  return {
    name: typeof d.name === 'string' ? d.name : 'MEROE',
    basePrice: d.basePrice,
    vatRate: typeof d.vatRate === 'number' ? d.vatRate : 0.1,
    handover: typeof d.handover === 'string' ? d.handover : '2028-10',
    mortgage: { pct: 0.8, years: 30, type: 'fixed', fixedRate: 2.5, spread: 0.7, mixedYears: 10, manualEuribor: null, ...m },
    monthlySaving: { nita: s.nita ?? 0, kitos: s.kitos ?? 0 },
  }
}

function parseHomeItem(id: string, x: Record<string, any>): HomeItem {
  const a = x.amount as Partial<Amount> | undefined
  const amount: Amount =
    a?.type === 'pctTotal' || a?.type === 'pctBase' ? { type: a.type, value: Number(a.value) || 0 } : { type: 'fixed', value: Number(a?.value) || 0 }
  const m = x.monthly as Partial<MonthlySchedule> | null | undefined
  return {
    id,
    title: x.title ?? '',
    category: (x.category ?? 'otros') as CategoryId,
    amount,
    monthly:
      m && typeof m.count === 'number' && typeof m.start === 'string'
        ? { count: m.count, day: m.day ?? 1, start: m.start, paidOverride: typeof m.paidOverride === 'number' ? m.paidOverride : null }
        : null,
    date: typeof x.date === 'string' ? x.date : null,
    paid: x.paid === true,
    countsTowardPrice: x.countsTowardPrice === true,
    income: x.income === true,
    notes: x.notes ?? '',
  }
}

/** Cada tarde a las 20:00: cuidados de la gata, regalos, menú (domingos), pagos de mañana y (el día 1) actualizar el ahorro. */
export const homeReminders = onSchedule({ schedule: '0 20 * * *', timeZone: 'Europe/Madrid' }, async () => {
  const [cfgSnap, petSnap, careSnap, prefs] = await Promise.all([db.doc('home/meroe').get(), db.doc('pet/profile').get(), db.collection('petCare').get(), loadPrefs()])
  const care: CareItem[] = careSnap.docs.map((d) => ({
    id: d.id,
    title: String(d.get('title') ?? ''),
    every: d.get('every')?.n && d.get('every')?.unit ? d.get('every') : { n: 1, unit: 'month' },
    last: typeof d.get('last') === 'string' ? d.get('last') : null,
    history: [],
    who: d.get('who') === 'nita' || d.get('who') === 'kitos' ? d.get('who') : 'both',
  }))
  for (const push of petPushes(care, String(petSnap.get('name') ?? ''), prefs, new Date())) await send(push)

  const [coupleSnap, giftsSnap] = await Promise.all([db.doc('config/couple').get(), db.collection('gifts').get()])
  const md = (v: unknown) => (typeof v === 'string' && /^\d{2}-\d{2}$/.test(v) ? v : null)
  const since = coupleSnap.get('since')
  const gifts: GiftLite[] = giftsSnap.docs
    .map((d) => ({ owner: d.get('owner'), occasion: d.get('occasion') ?? 'otra', status: d.get('status') ?? 'idea' }))
    .filter((g): g is GiftLite => g.owner === 'nita' || g.owner === 'kitos')
  const birthdays = { nita: md(coupleSnap.get('birthdays')?.nita), kitos: md(coupleSnap.get('birthdays')?.kitos) }
  for (const push of giftPushes(gifts, birthdays, typeof since === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(since) ? since : null, prefs, new Date())) await send(push)

  // Papeles que caducan, mantenimiento, cobros, citas médicas y cartas de la cápsula.
  const [papersSnap, upkeepSnap, subsSnap, healthSnap, capsSnap] = await Promise.all(['papers', 'upkeep', 'subs', 'health', 'capsules'].map((c) => db.collection(c).get()))
  const s = (v: unknown) => (typeof v === 'string' ? v : '')
  const owner = (v: unknown) => (v === 'nita' || v === 'kitos' ? v : 'both') as 'nita' | 'kitos' | 'both'
  const now = new Date()
  const extra = [
    ...paperPushes(papersSnap.docs.map((d) => ({ title: s(d.get('title')), kind: s(d.get('kind')), owner: owner(d.get('owner')), expires: s(d.get('expires')) || null })), prefs, now),
    ...upkeepPushes(
      upkeepSnap.docs.map((d): UpkeepLite => ({
        id: d.id,
        title: s(d.get('title')),
        area: d.get('area') === 'coche' ? 'coche' : 'casa',
        every: d.get('every')?.n && d.get('every')?.unit ? d.get('every') : { n: 1, unit: 'year' },
        last: s(d.get('last')) || null,
        history: [],
      })),
      prefs,
      now,
    ),
    ...subPushes(
      subsSnap.docs.map((d) => ({
        name: s(d.get('name')),
        price: Number(d.get('price')) || 0,
        period: ['month', 'quarter', 'year'].includes(d.get('period')) ? d.get('period') : 'month',
        from: s(d.get('from')),
        payer: owner(d.get('payer')),
        remind: d.get('remind') === true,
        active: d.get('active') !== false,
      })).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.from)),
      prefs,
      now,
    ),
    ...healthPushes(
      healthSnap.docs.map((d) => ({ owner: d.get('owner') === 'kitos' ? ('kitos' as const) : ('nita' as const), kind: s(d.get('kind')), date: s(d.get('date')) || null, next: s(d.get('next')) || null })),
      prefs,
      now,
    ),
    ...capsulePushes(
      capsSnap.docs.map((d) => ({ from: d.get('from') === 'kitos' ? ('kitos' as const) : ('nita' as const), to: owner(d.get('to')), openAt: s(d.get('openAt')) })).filter((c) => c.openAt),
      now,
    ),
  ]
  for (const push of extra) await send(push)

  // Reto de tareas: resumen de los domingos y resultado el último día del mes.
  {
    const t = new Date()
    const [choresSnap, logsSnap] = await Promise.all([db.collection('chores').get(), db.collection('choreLogs').where('date', '>=', ymdOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 7))).get()])
    const chores = choresSnap.docs.map((d) => ({ id: d.id, points: Number(d.get('points')) || 1 }))
    const logs = logsSnap.docs.map((d) => ({ choreId: String(d.get('choreId') ?? ''), by: d.get('by') === 'kitos' ? ('kitos' as const) : ('nita' as const), date: String(d.get('date') ?? ''), points: Number(d.get('points')) || 1 }))
    // El mes entero (para el total del mes) si empezó antes que hace una semana.
    const monthStart = ymdOf(new Date(t.getFullYear(), t.getMonth(), 1))
    const older = monthStart < ymdOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 7)) ? (await db.collection('choreLogs').where('date', '>=', monthStart).get()).docs : []
    const seen = new Set(logsSnap.docs.map((d) => d.id))
    for (const d of older) if (!seen.has(d.id)) logs.push({ choreId: String(d.get('choreId') ?? ''), by: d.get('by') === 'kitos' ? 'kitos' : 'nita', date: String(d.get('date') ?? ''), points: Number(d.get('points')) || 1 })
    for (const push of chorePushes(chores, logs, prefs, t)) await send(push)
  }

  // Entrenos: «mañana toca gimnasio» y, los domingos, cómo ha ido la semana (con la racha).
  {
    const training = await loadTraining(730)
    // María no está en Nitakitos: sus avisos van a bbs (bbsDevices).
    for (const push of trainingPushes(training.plans, training.routines, training.workouts, new Date()))
      if (push.to === 'maria') await sendBbs({ ...push, to: 'maria', kind: 'reminder' })
      else await send({ ...push, to: push.to, kind: 'reminder' })
  }

  // Retos de entreno: el día después de acabar, cómo ha quedado (a los que participan).
  {
    const t = new Date()
    const yesterday = ymdOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1))
    const cs = (await db.collection('challenges').where('to', '==', yesterday).get()).docs.map((d) => parseChallenge(d.id, d.data()))
    if (cs.length) {
      const from = cs.reduce((a, c) => (c.from < a ? c.from : a), yesterday)
      const ws: ChallengeWorkout[] = (await db.collection('workouts').where('date', '>=', from).get()).docs.map((d) => {
        const x = d.data()
        return { owner: x.owner === 'kitos' || x.owner === 'maria' ? x.owner : 'nita', date: String(x.date ?? ''), duration: typeof x.duration === 'number' ? x.duration : null, with: x.with === 'nita' || x.with === 'kitos' || x.with === 'maria' ? x.with : null, entries: Array.isArray(x.entries) ? x.entries : [] }
      })
      // María no está en Nitakitos: sus avisos van a bbs.
      for (const push of challengePushes(cs, ws, t))
        if (push.to === 'maria') await sendBbs({ ...push, to: 'maria', kind: 'reminder' })
        else await send({ ...push, to: push.to, kind: 'reminder' })
    }
  }

  // Domingo: ¿está hecho el menú de la semana que viene?
  if (new Date().getDay() === 0) {
    const t = new Date()
    const mon = ymdOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1))
    const sun = ymdOf(new Date(t.getFullYear(), t.getMonth(), t.getDate() + 7))
    const planned = (await db.collection('meals').where('date', '>=', mon).where('date', '<=', sun).get()).size
    for (const push of menuReminder(t, planned, prefs)) await send(push)
  }

  const cfg = parseHome(cfgSnap.data())
  if (!cfg) return
  const [itemsSnap, fundsSnap] = await Promise.all([db.collection('homeItems').get(), db.collection('homeFunds').get()])
  const items = itemsSnap.docs.map((d) => parseHomeItem(d.id, d.data()))
  const funds: Fund[] = fundsSnap.docs.map((d) => ({
    id: d.id,
    name: d.get('name') ?? '',
    owner: d.get('owner') ?? 'both',
    amount: Number(d.get('amount')) || 0,
    updatedAt: d.get('updatedAt') instanceof Timestamp ? (d.get('updatedAt') as Timestamp).toMillis() : null,
  }))
  for (const push of homePushes(items, funds, cfg, prefs, new Date())) await send(push)
})

/**
 * Feed iCal para Google Calendar: https://…/calendarFeed?t=TOKEN[&who=nita|kitos].
 * Es público (Google Calendar no inicia sesión), protegido por el token secreto de config/calendar.
 */
export const calendarFeed = onRequest({ invoker: 'public', maxInstances: 1 }, async (req, res) => {
  const token = (await db.doc('config/calendar').get()).get('token')
  if (typeof token !== 'string' || token.length < 20 || req.query.t !== token) {
    res.status(404).send('Not found')
    return
  }
  const who = req.query.who === 'nita' || req.query.who === 'kitos' ? req.query.who : null
  // Desde hace 60 días en adelante (y las citas que se repiten, aunque su fecha guardada sea antigua).
  const since = Timestamp.fromMillis(Date.now() - 60 * 86_400_000)
  const [recent, events] = await Promise.all([
    db.collection('plans').where('dueAt', '>=', since).get(),
    db.collection('plans').where('kind', '==', 'event').get(),
  ])
  const byId = new Map<string, IcsPlan>()
  for (const doc of [...recent.docs, ...events.docs]) {
    const base = toPlan(doc)
    if (!base || byId.has(doc.id)) continue
    const place = doc.get('place')
    byId.set(doc.id, {
      ...base,
      notes: String(doc.get('notes') ?? ''),
      place: place && typeof place.name === 'string' ? { name: place.name, address: String(place.address ?? '') } : null,
    })
  }
  const plans = feedPlans([...byId.values()].sort((a, b) => (a.dueMs ?? 0) - (b.dueMs ?? 0)), who)
  res.set('Content-Type', 'text/calendar; charset=utf-8')
  res.set('Cache-Control', 'private, max-age=300')
  res.send(buildIcs(plans, Date.now(), who === 'nita' ? 'Nitakitos · Nita' : who === 'kitos' ? 'Nitakitos · Kitos' : 'Nitakitos'))
})

// ─── Precios del súper (Mercadona y Ahorramás) ─────────────────────────────
// Ninguno tiene API oficial: se lee lo mismo que ve su web, con calma y pocas veces.

/** Almacén de Mercadona (los precios cambian según la zona): mad1 = Madrid. */
const MERCADONA_WH = defineString('MERCADONA_WH', { default: 'mad1', description: 'Almacén de Mercadona (mad1 = Madrid)' })
const BROWSER = {
  'User-Agent': 'Mozilla/5.0 (Linux; Android 14; Pixel 7 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Mobile Safari/537.36',
  'Accept-Language': 'es-ES,es;q=0.9',
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { ...BROWSER, Accept: 'application/json' } })
  if (!res.ok) throw new Error(`${res.status} en ${url}`)
  return res.json()
}

/** Con reintentos (si su web va lenta o nos pide calma, se espera un poco y se vuelve a pedir). */
async function getJsonRetry(url: string, tries = 4): Promise<unknown> {
  for (let i = 1; ; i++) {
    try {
      return await getJson(url)
    } catch (e) {
      if (i >= tries) throw e
      await sleep(1500 * i)
    }
  }
}

/**
 * Descarga el catálogo de Mercadona de su zona (≈ 4.000 productos, uno por subcategoría)
 * y lo guarda en unos pocos documentos `catalog/mercadona-N`. La app busca en él sin conexión.
 */
async function refreshMercadona(): Promise<number> {
  const wh = MERCADONA_WH.value() || 'mad1'
  const base = 'https://tienda.mercadona.es/api'
  const root = await getJsonRetry(`${base}/categories/?lang=es&wh=${wh}`).catch(() => getJsonRetry(`${base}/v1_1/categories/?lang=es&wh=${wh}`))
  const ids = mercadonaCategoryIds(root)
  if (!ids.length) throw new Error('Mercadona no ha devuelto categorías (¿ha cambiado su web?)')
  const all = new Map<string, ShopProduct>()
  const failed: number[] = []
  const fetchCat = (id: number) =>
    getJsonRetry(`${base}/categories/${id}/?lang=es&wh=${wh}`)
      .then(parseMercadonaCategory)
      .catch(() => {
        failed.push(id)
        return [] as ShopProduct[]
      })
  // De 2 en 2 y con calma: si se le pide demasiado rápido, su web deja de contestar y faltarían apartados enteros (el pan, los huevos…).
  for (let i = 0; i < ids.length; i += 2) {
    const parts = await Promise.all(ids.slice(i, i + 2).map(fetchCat))
    parts.flat().forEach((p) => all.set(p.id, p))
    await sleep(400)
  }
  // Una segunda vuelta, más despacio, para los apartados que fallaron.
  for (const id of failed.splice(0)) {
    await sleep(2000)
    ;(await fetchCat(id)).forEach((p) => all.set(p.id, p))
  }
  const list = [...all.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'))
  const meta = await db.doc('catalog/mercadona').get()
  const prevCount = Number(meta.get('count') ?? 0)
  // Si algo ha ido mal, mejor quedarse con el catálogo anterior que con uno a medias.
  if (list.length < 300) throw new Error(`Mercadona: solo ${list.length} productos (¿ha cambiado su web?)`)
  if (failed.length && list.length < prevCount * 0.9) throw new Error(`Mercadona: fallaron ${failed.length} apartados; se queda el catálogo anterior (${prevCount} productos)`)
  if (failed.length) logger.warn(`Mercadona: fallaron ${failed.length} apartados: ${failed.join(', ')}`)
  const SIZE = 1500
  const chunks = Math.ceil(list.length / SIZE)
  const prev = meta.get('chunks') ?? 0
  const batch = db.batch()
  for (let c = 0; c < chunks; c++) batch.set(db.doc(`catalog/mercadona-${c}`), { rows: packRows(list.slice(c * SIZE, (c + 1) * SIZE)) })
  for (let c = chunks; c < prev; c++) batch.delete(db.doc(`catalog/mercadona-${c}`))
  batch.set(db.doc('catalog/mercadona'), { count: list.length, chunks, wh, failed: failed.length, sections: ids.length, updatedAt: FieldValue.serverTimestamp() })
  await batch.commit()
  logger.info(`Mercadona: ${list.length} productos (${wh})`)
  return list.length
}

/** Cada lunes de madrugada, el catálogo de Mercadona al día. */
export const refreshShopCatalog = onSchedule({ schedule: '15 5 * * 1', timeZone: 'Europe/Madrid', timeoutSeconds: 540, memory: '512MiB' }, async () => {
  await refreshMercadona()
})

/** "Descargar ahora" desde la app (la primera vez, o si queréis precios recién actualizados). */
export const shopCatalogNow = onCall({ timeoutSeconds: 540, memory: '512MiB' }, async (req) => {
  if (!personOf(req.auth)) throw new HttpsError('permission-denied', 'Este espacio es privado.')
  try {
    return { count: await refreshMercadona() }
  } catch (e) {
    logger.error(e)
    throw new HttpsError('unavailable', (e as Error).message)
  }
})

const AHORRAMAS_SEARCH = ['https://www.ahorramas.com/buscador?q=', 'https://www.ahorramas.com/search?q=', 'https://www.ahorramas.com/on/demandware.store/Sites-Ahorramas-Site/es/Search-Show?q=']

/** Buscar en Ahorramás (en su web, en el momento). Se guarda 3 días para no preguntar lo mismo cada vez. */
export const shopSearch = onCall({ timeoutSeconds: 30 }, async (req) => {
  if (!personOf(req.auth)) throw new HttpsError('permission-denied', 'Este espacio es privado.')
  const q = String((req.data as { q?: unknown })?.q ?? '').trim().slice(0, 60)
  if (q.length < 2) return { items: [] }
  const key = q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-')
  const cacheRef = db.doc(`shopCache/ahorramas_${key}`)
  const cached = await cacheRef.get()
  if (cached.exists && Date.now() - (cached.get('at')?.toMillis?.() ?? 0) < 3 * 86_400_000) return { items: JSON.parse(cached.get('items')) }
  let items: ShopProduct[] = []
  let lastError = ''
  for (const url of AHORRAMAS_SEARCH) {
    try {
      const res = await fetch(url + encodeURIComponent(q), { headers: { ...BROWSER, Accept: 'text/html' } })
      if (!res.ok) {
        lastError = `${res.status}`
        continue
      }
      const html = await res.text()
      items = parseAhorramas(html).slice(0, 40)
      if (items.length) break
      lastError = `estado ${res.status}, ${html.length} letras, ${html.split('data-pid=').length - 1} fichas en ${url}`
    } catch (e) {
      lastError = (e as Error).message
    }
  }
  if (!items.length) logger.warn(`Ahorramás sin resultados para «${q}» ${lastError}`)
  else await cacheRef.set({ items: JSON.stringify(items), at: FieldValue.serverTimestamp() })
  return { items }
})

// ─── Muebles y deco: leer un producto de cualquier tienda y vigilar su precio ───

async function fetchProduct(url: string) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Enlace no válido')
  const res = await fetch(url, { headers: { ...BROWSER, Accept: 'text/html' }, redirect: 'follow' })
  if (!res.ok) throw new Error(`La tienda ha contestado ${res.status}`)
  const html = (await res.text()).slice(0, 3_000_000)
  return parseProductPage(html, res.url || url)
}

/** "Pegar enlace" / "Compartir → Nitakitos": nombre, foto y precio del producto. */
export const productInfo = onCall({ timeoutSeconds: 30 }, async (req) => {
  if (!personOf(req.auth)) throw new HttpsError('permission-denied', 'Este espacio es privado.')
  const url = String((req.data as { url?: unknown })?.url ?? '').trim().slice(0, 2000)
  try {
    return await fetchProduct(url)
  } catch (e) {
    logger.warn(`productInfo ${url}: ${(e as Error).message}`)
    throw new HttpsError('unavailable', (e as Error).message)
  }
})

/** Cada mañana: ¿ha bajado el precio de algo que tenéis guardado y aún no habéis comprado? */
export const watchPrices = onSchedule({ schedule: '20 9 * * *', timeZone: 'Europe/Madrid', timeoutSeconds: 540 }, async () => {
  const [snap, prefs] = await Promise.all([db.collection('furniture').where('status', '!=', 'bought').get(), loadPrefs()])
  const today = ymdOf(new Date())
  const drops: string[] = []
  for (const d of snap.docs) {
    const options = (d.get('options') ?? []) as Record<string, any>[]
    let changed = false
    for (const o of options) {
      if (typeof o.url !== 'string' || !o.url || o.priceAt === today) continue
      try {
        const info = await fetchProduct(o.url)
        const before = typeof o.price === 'number' ? o.price : null
        if (info.price !== null && info.price !== before) {
          if (priceDropped(before, info.price)) {
            drops.push(`${String(d.get('name') ?? '')} (${o.store || 'tienda'}): de ${euros(before!, before! % 1 !== 0)} a ${euros(info.price, info.price % 1 !== 0)}`)
            o.prevPrice = before
          }
          o.price = info.price
          changed = true
        }
        o.priceAt = today
        changed = true
      } catch {
        /* esa tienda hoy no contesta: se mira mañana */
      }
      await sleep(800)
    }
    if (changed) await d.ref.update({ options })
  }
  if (!drops.length) return
  for (const p of ['nita', 'kitos'] as const) {
    if (!prefs[p].home) continue
    await send({ to: p, kind: 'reminder', title: drops.length === 1 ? '📉 Ha bajado de precio' : `📉 Han bajado ${drops.length} cosas`, body: `${drops.slice(0, 4).join('\n')}\nEstá en Hogar → Muebles y deco.`, tag: 'price-drop' })
  }
})

// ─── bbs: planes y sitios de Nita, Kitos y María ───────────────────────────
// Sus móviles se apuntan en `bbsDevices` (aparte de `devices`, que es solo de la pareja).
// Cada documento dice desde qué app se activó (`app`: bbs o nitakitos) para abrir la buena al tocar el aviso.

type BbsPrefs = { added: boolean; ending: boolean }

async function loadBbsPrefs(): Promise<Record<BbsPerson, BbsPrefs>> {
  const data = (await db.doc('bbsConfig/notifications').get()).data() ?? {}
  const one = (v: any): BbsPrefs => ({ added: v?.added !== false, ending: v?.ending !== false })
  return { nita: one(data.nita), kitos: one(data.kitos), maria: one(data.maria) }
}

async function sendBbs(push: BbsPush) {
  const devices = await db.collection('bbsDevices').where('person', '==', push.to).get()
  if (isEmulator) {
    logger.info(`[bbs push → ${push.to}] ${push.title} — ${push.body}`, { devices: devices.size })
    return
  }
  // Agrupar por app: en bbs el aviso abre bbs; en Nitakitos, la baldosa de bbs.
  const byUrl = new Map<string, string[]>()
  for (const d of devices.docs) {
    const token = d.get('token') as string
    if (!token) continue
    const url = d.get('app') === 'nitakitos' ? '/?bbs=1' : '/'
    byUrl.set(url, [...(byUrl.get(url) ?? []), token])
  }
  for (const [url, tokens] of byUrl) {
    const res = await getMessaging().sendEachForMulticast({
      tokens,
      data: { title: push.title, body: push.body, tag: push.tag, kind: push.kind, url },
      webpush: { headers: { Urgency: 'high', TTL: String(push.kind === 'reminder' ? 3600 * 6 : 86400) } },
    })
    const stale = res.responses
      .map((r, i) => (!r.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test(r.error?.code ?? '') ? tokens[i] : null))
      .filter((t): t is string => !!t)
    await Promise.all(stale.map((t) => db.doc(`bbsDevices/${t}`).delete()))
    logger.info(`bbs push → ${push.to}: ${res.successCount} ok, ${res.failureCount} fallos`)
  }
}

/** Alguien apunta algo nuevo: avisa a los otros dos (a quien lo apunta, nunca). */
export const onBbsItemCreated = onDocumentCreated('bbsItems/{itemId}', async (event) => {
  if (!event.data) return
  const item = parseBbsItem(event.data.id, event.data.data())
  const prefs = await loadBbsPrefs()
  await Promise.all(bbsAddedPushes(item).filter((p) => prefs[p.to].added).map(sendBbs))
})

/** Cada mañana: planes con fecha que se acaban (una semana antes, dos días antes y el último día). */
export const bbsEndingSoon = onSchedule({ schedule: 'every day 10:10', timeZone: 'Europe/Madrid' }, async () => {
  const snap = await db.collection('bbsItems').where('status', '==', 'pending').get()
  const items = snap.docs.map((d) => parseBbsItem(d.id, d.data()))
  const due = bbsEndingPushes(items, bbsYmd(new Date()))
  if (due.length === 0) return
  const prefs = await loadBbsPrefs()
  for (const { id, step, pushes } of due) {
    await Promise.all(pushes.filter((p) => prefs[p.to].ending).map(sendBbs))
    await db.doc(`bbsItems/${id}`).update({ endingSent: FieldValue.arrayUnion(step) })
  }
})

/** Quién llama, de los tres (o null). */
function bbsPersonOf(auth: { token: { email?: string; email_verified?: boolean } } | undefined): BbsPerson | null {
  const email = (auth?.token.email ?? '').toLowerCase()
  if (!email || auth?.token.email_verified !== true) return null
  const emails: Record<BbsPerson, string> = { nita: NITA_EMAIL.value(), kitos: KITOS_EMAIL.value(), maria: MARIA_EMAIL.value() }
  return BBS_PEOPLE.find((p) => emails[p] && emails[p].toLowerCase() === email) ?? null
}

/** Botón "Probar" de los avisos de bbs. */
export const bbsTestPush = onCall(async (req) => {
  const person = bbsPersonOf(req.auth)
  if (!person) throw new HttpsError('permission-denied', 'Esto es solo para Nita, Kitos y María.')
  await sendBbs({ to: person, kind: 'reminder', title: '🌟 ¡Avisos de bbs activados!', body: 'Te avisaremos cuando alguien apunte algo o un plan se vaya a acabar.', tag: 'bbs-test' })
  return { ok: true }
})

// ─── App puente de Health Connect ───────────────────────────────────────────

/**
 * Recibe pasos, sueño, pulso, peso y entrenos del reloj desde la app puente de Android.
 * Pública (la app no inicia sesión en Firebase), protegida por el token de cada uno:
 * en bridgeTokens/{persona} solo se guarda su huella (sha256), nunca el token.
 */
export const healthIngest = onRequest({ invoker: 'public', maxInstances: 2, timeoutSeconds: 60 }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Solo POST' })
    return
  }
  let p: IngestPayload
  try {
    p = parseIngest(req.body, ymdOf(new Date()))
  } catch {
    res.status(400).json({ error: 'Datos incompletos' })
    return
  }
  const ref = db.doc(`bridgeTokens/${p.person}`)
  const saved = (await ref.get()).get('hash')
  const hash = createHash('sha256').update(p.token).digest('hex')
  if (typeof saved !== 'string' || saved.length !== hash.length || !timingSafeEqual(Buffer.from(saved), Buffer.from(hash))) {
    res.status(401).json({ error: 'Conexión caducada: vuelve a conectar desde Nitakitos' })
    return
  }
  const owner = p.person
  const now = FieldValue.serverTimestamp()
  const writes: { path: string; data: Record<string, unknown> }[] = []
  for (const d of p.days) writes.push({ path: `activityDays/${owner}_${d.date}`, data: { owner, ...d, updatedAt: now } })
  for (const s of p.sessions) writes.push({ path: `activitySessions/${owner}_${s.id}`, data: { owner, ...s, updatedAt: now } })
  // El peso va a «Peso y medidas», salvo los días que ya tienen uno apuntado a mano.
  if (p.weights.length) {
    const manual = new Set(
      (await db.collection('bodyLogs').where('owner', '==', owner).get()).docs.filter((d) => !d.id.startsWith('hc-') && typeof d.get('kg') === 'number').map((d) => d.get('date')),
    )
    for (const w of p.weights) if (!manual.has(w.date)) writes.push({ path: `bodyLogs/hc-${owner}-${w.date}`, data: { owner, date: w.date, kg: w.kg, source: 'hc', updatedAt: now } })
  }
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch()
    for (const w of writes.slice(i, i + 400)) batch.set(db.doc(w.path), w.data, { merge: true })
    await batch.commit()
  }
  await ref.set({ lastSync: now, lastCounts: { days: p.days.length, weights: p.weights.length, sessions: p.sessions.length } }, { merge: true })
  res.json({ ok: true, days: p.days.length, weights: p.weights.length, sessions: p.sessions.length })
})

// ─── Luz (PVPC) y gas regulado (TUR) ───────────────────────────────────────
// Precios en rates/pvpc-<fecha> y rates/gas (los leen los dos; solo escribe el servidor).
// Preferencias en config/energy: alerts.<persona> = { green, tomorrow, gas }, gasTariff.

const PEOPLE: Person[] = ['nita', 'kitos']
const madrid = (d = new Date()) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}
const addDaysYmd = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
interface EnergyAlerts {
  green: boolean
  tomorrow: boolean
  gas: boolean
}
async function energyConfig(): Promise<{ alerts: Record<Person, EnergyAlerts>; gasTariff: GasTariff }> {
  const x = (await db.doc('config/energy').get()).data() ?? {}
  const one = (v: Partial<EnergyAlerts> | undefined): EnergyAlerts => ({ green: v?.green === true, tomorrow: v?.tomorrow === true, gas: v?.gas !== false })
  const t = x.gasTariff === 'TUR2' || x.gasTariff === 'TUR3' ? x.gasTariff : 'TUR1'
  return { alerts: { nita: one(x.alerts?.nita), kitos: one(x.alerts?.kitos) }, gasTariff: t }
}
const ENERGY_UA = { 'User-Agent': 'Mozilla/5.0 (compatible; casa-app/1.0)', Accept: 'application/json' }

/** Descarga el PVPC de un día (ESIOS y, si falla, REData) y lo guarda. null si aún no está publicado. */
async function fetchPvpc(date: string): Promise<HourPrice[] | null> {
  const ref = db.doc(`rates/pvpc-${date}`)
  const have = await ref.get()
  const saved = have.get('hours')
  if (Array.isArray(saved) && saved.length >= 23) return saved as HourPrice[]
  const tries: [string, string, (j: unknown, d: string) => HourPrice[]][] = [
    ['ESIOS', ESIOS_PVPC_URL(date), parseEsiosPvpc],
    ['REData', REDATA_PVPC_URL(date), parseReDataPvpc],
  ]
  for (const [source, url, parse] of tries) {
    try {
      const res = await fetch(url, { headers: ENERGY_UA, signal: AbortSignal.timeout(20000) })
      if (!res.ok) {
        logger.warn(`PVPC ${date}: ${source} respondió ${res.status}`)
        continue
      }
      const hours = parse(await res.json(), date)
      if (hours.length >= 23) {
        await ref.set({ date, hours, source, updatedAt: FieldValue.serverTimestamp() })
        logger.info(`PVPC ${date}: ${hours.length} horas de ${source}`)
        return hours
      }
      logger.warn(`PVPC ${date}: ${source} no trae el día completo (${hours.length})`)
    } catch (e) {
      logger.warn(`PVPC ${date}: ${source} falló: ${(e as Error).message}`)
    }
  }
  return null
}

/** Cada hora (y cinco): baja los precios de hoy y, desde las 20:00, los de mañana; y avisa. */
export const energyPrices = onSchedule({ schedule: '5 * * * *', timeZone: 'Europe/Madrid', timeoutSeconds: 120 }, async () => {
  const { date, hour } = madrid()
  const cfg = await energyConfig()
  const today = await fetchPvpc(date)
  const pushes: Push[] = []
  if (today) {
    const a = greenAlert(today, hour)
    if (a) for (const p of PEOPLE) if (cfg.alerts[p].green) pushes.push({ to: p, kind: 'activity', title: a.title, body: a.body, tag: `luz-${date}-${hour}` })
  }
  if (hour >= 20) {
    const tomorrow = addDaysYmd(date, 1)
    const t = await fetchPvpc(tomorrow)
    const ref = db.doc(`rates/pvpc-${tomorrow}`)
    // A las 21:05 (o en cuanto llegue, si REE se retrasa), una vez.
    if (t && hour >= 21 && !(await ref.get()).get('tomorrowSent')) {
      const a = tomorrowAlert(t)
      if (a) for (const p of PEOPLE) if (cfg.alerts[p].tomorrow) pushes.push({ to: p, kind: 'activity', title: a.title, body: a.body, tag: `luz-manana-${tomorrow}` })
      await ref.set({ tomorrowSent: true }, { merge: true })
    }
  }
  await Promise.all(pushes.map(send))
})

/** Busca en los sumarios del BOE de esos días la resolución de la TUR del gas; guarda lo nuevo y avisa. */
async function checkGas(days: string[]): Promise<GasPeriod | null> {
  const ref = db.doc('rates/gas')
  const data = (await ref.get()).data() ?? {}
  const history: GasPeriod[] = Array.isArray(data.history) ? data.history : []
  let found: GasPeriod | null = null
  for (const day of days) {
    try {
      const res = await fetch(BOE_SUMARIO_URL(day.replace(/-/g, '')), { headers: ENERGY_UA, signal: AbortSignal.timeout(20000) })
      if (!res.ok) continue // domingos y festivos no hay BOE (404)
      for (const item of findGasItems(await res.json())) {
        if (history.some((h) => h.boeId === item.id)) continue
        const doc = await fetch(BOE_XML_URL(item.id), { headers: { ...ENERGY_UA, Accept: 'application/xml' }, signal: AbortSignal.timeout(20000) })
        if (!doc.ok) continue
        const r = parseGasResolution(await doc.text(), day)
        if (!r) {
          logger.warn(`Gas: ${item.id} no trae la tabla de la TUR (¿cambió el formato?)`)
          continue
        }
        const period: GasPeriod = { ...r, boeId: item.id, title: item.title.slice(0, 300), url: BOE_HTML_URL(item.id), published: day }
        // Una corrección del mismo trimestre sustituye a la anterior.
        const rest = history.filter((h) => h.from !== period.from)
        history.splice(0, history.length, ...[...rest, period].sort((a, b) => b.from.localeCompare(a.from)).slice(0, 16))
        if (!found || period.from >= found.from) found = period
        logger.info(`Gas: ${item.id} desde ${period.from}`, period.tur)
      }
    } catch (e) {
      logger.warn(`Gas: BOE ${day} falló: ${(e as Error).message}`)
    }
  }
  await ref.set({ history, checkedAt: FieldValue.serverTimestamp() }, { merge: true })
  if (found) {
    const cfg = await energyConfig()
    const before = history.find((h) => h.from < found!.from)
    const a = gasAlert(found, before, cfg.gasTariff)
    if (a) await Promise.all(PEOPLE.filter((p) => cfg.alerts[p].gas).map((p) => send({ to: p, kind: 'activity', title: a.title, body: a.body, tag: `gas-${found!.from}` })))
  }
  return found
}

/** Cada mañana: el BOE de hoy (las resoluciones salen a finales de marzo, junio, septiembre y diciembre). */
export const gasPrices = onSchedule({ schedule: '50 9 * * *', timeZone: 'Europe/Madrid', timeoutSeconds: 120 }, async () => {
  const { date } = madrid()
  const m = Number(date.slice(5, 7))
  const d = Number(date.slice(8, 10))
  // Solo hace falta mirar de verdad en la segunda quincena de los meses de fin de trimestre.
  if (m % 3 !== 0 || d < 15) return
  await checkGas([date])
})

/** Botón «Actualizar» de Luz y gas: hoy y mañana de la luz, y el gas de los dos últimos trimestres. */
export const energyNow = onCall({ timeoutSeconds: 300 }, async (req) => {
  if (!personOf(req.auth)) throw new HttpsError('permission-denied', 'Este espacio es privado.')
  const { date, hour } = madrid()
  const light = await fetchPvpc(date)
  if (hour >= 20) await fetchPvpc(addDaysYmd(date, 1))
  // Del 15 al 31 de los dos últimos meses de fin de trimestre (y lo que va de este mes).
  const days: string[] = []
  const [y, mo] = date.split('-').map(Number)
  for (let back = 0; back < 7; back++) {
    const dt = new Date(Date.UTC(y, mo - 1 - back, 1))
    const yy = dt.getUTCFullYear()
    const mm = dt.getUTCMonth() + 1
    if (mm % 3 !== 0) continue
    for (let dd = 15; dd <= 31; dd++) {
      const day = `${yy}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
      if (day <= date && new Date(`${day}T12:00:00Z`).getUTCMonth() + 1 === mm) days.push(day)
    }
    if (days.length > 30) break
  }
  const gas = (await db.doc('rates/gas').get()).get('history')
  const need = !Array.isArray(gas) || !gas.length ? days : days.filter((d) => d >= addDaysYmd(date, -20))
  const found = await checkGas(need)
  return { light: !!light, gas: !!found || (Array.isArray(gas) && gas.length > 0), checkedDays: need.length }
})
