// Actividad del móvil y el reloj (Health Connect, vía la app puente): lo que se recibe,
// cómo se valida y cómo se resume. Copia idéntica en functions/src/activity.ts.

export type ActivityPerson = 'nita' | 'kitos'

/** Un día: pasos, distancia, sueño (de la noche que acaba ese día) y pulso en reposo. */
export interface ActivityDay {
  date: string
  steps: number | null
  km: number | null
  sleepMin: number | null
  sleepStart: string | null
  sleepEnd: string | null
  restingHr: number | null
}

export interface ActivityWeight {
  date: string
  kg: number
}

export type SessionType = 'walking' | 'running' | 'biking' | 'elliptical' | 'rowing' | 'swimming' | 'hiking' | 'strength' | 'yoga' | 'other'

/** Un entreno que ha registrado el reloj u otra app. */
export interface ActivitySession {
  id: string
  date: string
  start: string
  minutes: number
  type: SessionType
  title: string | null
  km: number | null
  kcal: number | null
}

export interface IngestPayload {
  person: ActivityPerson
  token: string
  days: ActivityDay[]
  weights: ActivityWeight[]
  sessions: ActivitySession[]
}

export const SESSION_TEXT: Record<SessionType, { emoji: string; name: string }> = {
  walking: { emoji: '🚶', name: 'Caminar' },
  running: { emoji: '🏃', name: 'Correr' },
  biking: { emoji: '🚴', name: 'Bicicleta' },
  elliptical: { emoji: '🌀', name: 'Elíptica' },
  rowing: { emoji: '🚣', name: 'Remo' },
  swimming: { emoji: '🏊', name: 'Natación' },
  hiking: { emoji: '🥾', name: 'Senderismo' },
  strength: { emoji: '🏋️', name: 'Fuerza' },
  yoga: { emoji: '🧘', name: 'Yoga y estiramientos' },
  other: { emoji: '⏱️', name: 'Entreno' },
}

const DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const numIn = (v: unknown, min: number, max: number, digits = 0): number | null => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) return null
  const f = 10 ** digits
  return Math.round(v * f) / f
}
const str = (v: unknown, re: RegExp): string | null => (typeof v === 'string' && re.test(v) ? v : null)

export const MAX_DAYS = 60
export const MAX_SESSIONS = 200

/** Valida lo que manda la app puente. Lanza un Error con el motivo si no vale; lo que sobra se ignora. */
export function parseIngest(body: unknown, today: string): IngestPayload {
  const x = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const person = x.person === 'nita' || x.person === 'kitos' ? x.person : null
  if (!person) throw new Error('person')
  const token = typeof x.token === 'string' && /^[A-Za-z0-9_-]{32,128}$/.test(x.token) ? x.token : null
  if (!token) throw new Error('token')
  const notFuture = (d: string | null) => (d && d <= today ? d : null)

  const days: ActivityDay[] = []
  for (const d of Array.isArray(x.days) ? x.days.slice(0, MAX_DAYS) : []) {
    const date = notFuture(str(d?.date, DATE))
    if (!date) continue
    const day: ActivityDay = {
      date,
      steps: numIn(d.steps, 0, 150000),
      km: numIn(d.km, 0, 300, 2),
      sleepMin: numIn(d.sleepMin, 1, 1440),
      sleepStart: str(d.sleepStart, ISO),
      sleepEnd: str(d.sleepEnd, ISO),
      restingHr: numIn(d.restingHr, 25, 200),
    }
    if (day.steps === null && day.km === null && day.sleepMin === null && day.restingHr === null) continue
    days.push(day)
  }

  const weights: ActivityWeight[] = []
  for (const w of Array.isArray(x.weights) ? x.weights.slice(0, MAX_DAYS * 2) : []) {
    const date = notFuture(str(w?.date, DATE))
    const kg = numIn(w?.kg, 20, 300, 1)
    if (!date || kg === null) continue
    // Si hay varias del mismo día, la última manda.
    const i = weights.findIndex((o) => o.date === date)
    if (i >= 0) weights[i] = { date, kg }
    else weights.push({ date, kg })
  }

  const sessions: ActivitySession[] = []
  for (const s of Array.isArray(x.sessions) ? x.sessions.slice(0, MAX_SESSIONS) : []) {
    const id = typeof s?.id === 'string' ? s.id.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) : ''
    const start = str(s?.start, ISO)
    const date = notFuture(str(s?.date, DATE) ?? (start ? start.slice(0, 10) : null))
    const minutes = numIn(s?.minutes, 1, 24 * 60)
    if (!id || !start || !date || minutes === null) continue
    const type = typeof s.type === 'string' && s.type in SESSION_TEXT ? (s.type as SessionType) : 'other'
    const title = typeof s.title === 'string' && s.title.trim() ? s.title.trim().slice(0, 80) : null
    sessions.push({ id, date, start, minutes, type, title, km: numIn(s.km, 0, 500, 2), kcal: numIn(s.kcal, 0, 10000) })
  }
  return { person, token, days, weights, sessions }
}

// ─── Resúmenes para la app ──────────────────────────────────────────────────

const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const addDays = (s: string, n: number) => {
  const d = parse(s)
  d.setDate(d.getDate() + n)
  return ymd(d)
}

/** Los últimos `n` días hasta hoy (incluido), con lo que haya de cada uno. */
export function lastDays(days: ActivityDay[], today: string, n = 7): { date: string; day: ActivityDay | null }[] {
  const by = new Map(days.map((d) => [d.date, d]))
  return Array.from({ length: n }, (_, i) => {
    const date = addDays(today, i - n + 1)
    return { date, day: by.get(date) ?? null }
  })
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** Media de pasos, sueño y pulso de una semana (hasta hoy) y la anterior, para comparar. */
export function weekSummary(days: ActivityDay[], today: string) {
  const range = (from: number, to: number) => days.filter((d) => d.date > addDays(today, from) && d.date <= addDays(today, to))
  const pick = (list: ActivityDay[], k: 'steps' | 'sleepMin' | 'restingHr') => avg(list.map((d) => d[k]).filter((v): v is number => v !== null))
  // Hoy aún no ha acabado: los pasos de la media son los de los 7 días anteriores.
  const stepsNow = pick(range(-8, -1), 'steps')
  const stepsBefore = pick(range(-15, -8), 'steps')
  const week = range(-7, 0)
  return {
    steps: stepsNow === null ? null : Math.round(stepsNow),
    stepsBefore: stepsBefore === null ? null : Math.round(stepsBefore),
    sleepMin: (() => {
      const v = pick(week, 'sleepMin')
      return v === null ? null : Math.round(v)
    })(),
    restingHr: (() => {
      const v = pick(week, 'restingHr')
      return v === null ? null : Math.round(v)
    })(),
    activeDays: range(-8, -1).filter((d) => (d.steps ?? 0) >= 7500).length,
  }
}

/** «7 h 25 min» */
export function sleepText(min: number | null): string {
  if (min === null) return '—'
  const h = Math.floor(min / 60)
  const m = min % 60
  return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`
}

export const stepsFmt = new Intl.NumberFormat('es-ES', { useGrouping: 'always' })

/** Una sesión del reloj como entreno de cardio de la app (id fijo: no se duplica). */
export function sessionToWorkout(s: ActivitySession, owner: ActivityPerson) {
  const t = SESSION_TEXT[s.type]
  const strength = s.type === 'strength'
  return {
    id: `hc-${owner}-${s.id}`.slice(0, 120),
    owner,
    date: s.date,
    routineId: null,
    name: s.title ?? t.name,
    duration: s.minutes,
    notes: `${t.emoji} Del reloj`,
    entries: strength
      ? []
      : [
          {
            name: s.title ?? t.name,
            group: 'cardio' as const,
            sets: [],
            minutes: s.minutes,
            km: s.km,
          },
        ],
  }
}

/** Texto corto de la última vez que se sincronizó. */
export function syncedText(at: Date | null, now: Date): string {
  if (!at) return 'Aún no ha llegado nada'
  const min = Math.round((now.getTime() - at.getTime()) / 60000)
  if (min < 2) return 'Ahora mismo'
  if (min < 60) return `Hace ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `Hace ${h} ${h === 1 ? 'hora' : 'horas'}`
  const d = Math.round(h / 24)
  return `Hace ${d} ${d === 1 ? 'día' : 'días'}`
}

/** El código para pegar en la app puente si el enlace no la abre: dirección|persona|token en base64. */
export function setupCode(url: string, person: ActivityPerson, token: string): string {
  return btoa(`${url}|${person}|${token}`)
}
