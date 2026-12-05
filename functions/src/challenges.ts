// Retos de entreno entre vosotros (y María, cuando tenga Entrenos en bbs): quién va más días, entre los
// dos llegar a una meta, o cada uno la suya. Puro y testeado (tests/challenges.test.ts).
// ⚠️ Copia exacta en functions/src/challenges.ts (aviso del resultado). Un test comprueba que son iguales.

export type Athlete = 'nita' | 'kitos' | 'maria'
export type ChallengeMetric = 'days' | 'minutes' | 'cardio' | 'km' | 'sets'
/** versus: quién más · together: entre todos llegar a la meta · each: cada uno llegar a la meta. */
export type ChallengeMode = 'versus' | 'together' | 'each'

export interface Challenge {
  id: string
  title: string
  emoji: string
  metric: ChallengeMetric
  mode: ChallengeMode
  /** Meta (en «together» y «each»; en «versus» es opcional). */
  target: number | null
  /** yyyy-mm-dd, ambos incluidos. */
  from: string
  to: string
  people: Athlete[]
  createdBy: Athlete
  /** Premio o castigo de broma: «quien pierda hace la cena». */
  prize: string
}

/** Lo mínimo de un entreno para contar. */
export interface ChallengeWorkout {
  owner: Athlete
  date: string
  duration: number | null
  /** Con quién entrenó (si lo marcó). */
  with?: Athlete | null
  entries: { group: string; minutes: number | null; km: number | null; sets: { done: boolean; warmup?: boolean; reps?: number | null }[] }[]
}

export const METRIC_TEXT: Record<ChallengeMetric, { label: string; unit: (n: number) => string; emoji: string }> = {
  days: { label: 'Días entrenados', unit: (n) => (n === 1 ? 'día' : 'días'), emoji: '📅' },
  minutes: { label: 'Minutos entrenando', unit: () => 'min', emoji: '⏱️' },
  cardio: { label: 'Minutos de cardio', unit: () => 'min de cardio', emoji: '🏃' },
  km: { label: 'Kilómetros de cardio', unit: () => 'km', emoji: '🛣️' },
  sets: { label: 'Series hechas', unit: (n) => (n === 1 ? 'serie' : 'series'), emoji: '💪' },
}
export const NAMES: Record<Athlete, string> = { nita: 'Nita', kitos: 'Kitos', maria: 'María' }

const round1 = (n: number) => Math.round(n * 10) / 10
const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const addDays = (s: string, n: number) => {
  const d = parse(s)
  return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n))
}

/** Lo que lleva una persona en una medida entre dos fechas. */
export function scoreOf(workouts: ChallengeWorkout[], who: Athlete, metric: ChallengeMetric, from: string, to: string): number {
  const ws = workouts.filter((w) => w.owner === who && w.date >= from && w.date <= to)
  switch (metric) {
    case 'days':
      return new Set(ws.map((w) => w.date)).size
    case 'minutes':
      return ws.reduce((a, w) => a + (w.duration ?? 0), 0)
    case 'cardio':
      return round1(ws.reduce((a, w) => a + w.entries.filter((e) => e.group === 'cardio').reduce((b, e) => b + (e.minutes ?? 0), 0), 0))
    case 'km':
      return round1(ws.reduce((a, w) => a + w.entries.filter((e) => e.group === 'cardio').reduce((b, e) => b + (e.km ?? 0), 0), 0))
    case 'sets':
      return ws.reduce((a, w) => a + w.entries.reduce((b, e) => b + e.sets.filter((s) => s.done && !s.warmup).length, 0), 0)
  }
}

export interface ChallengeState {
  scores: { who: Athlete; value: number; pct: number | null }[]
  total: number
  /** 'upcoming' | 'live' | 'over' según la fecha. */
  phase: 'upcoming' | 'live' | 'over'
  daysLeft: number
  /** Quién gana o va ganando (varios si empatan; vacío si nadie ha hecho nada). */
  leaders: Athlete[]
  /** ¿Conseguido? (together: entre todos; each: todos llegaron; versus con meta: alguien llegó). */
  achieved: boolean
}

export function challengeState(c: Challenge, workouts: ChallengeWorkout[], today: string): ChallengeState {
  const scores = c.people.map((who) => {
    const value = scoreOf(workouts, who, c.metric, c.from, c.to)
    return { who, value, pct: c.target ? Math.min(1, value / c.target) : null }
  })
  const total = round1(scores.reduce((a, s) => a + s.value, 0))
  const top = Math.max(0, ...scores.map((s) => s.value))
  const leaders = top > 0 ? scores.filter((s) => s.value === top).map((s) => s.who) : []
  const phase = today < c.from ? 'upcoming' : today > c.to ? 'over' : 'live'
  const daysLeft = phase === 'live' ? Math.round((parse(c.to).getTime() - parse(today).getTime()) / 86_400_000) : 0
  const achieved = !c.target ? false : c.mode === 'together' ? total >= c.target : c.mode === 'each' ? scores.every((s) => s.value >= c.target!) : scores.some((s) => s.value >= c.target!)
  return { scores, total, phase, daysLeft, leaders, achieved }
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}`)

/** Una frase con cómo va (o cómo acabó). */
export function challengeText(c: Challenge, st: ChallengeState): string {
  const u = METRIC_TEXT[c.metric].unit
  const fmt = (n: number) => `${String(n).replace('.', ',')} ${u(n)}`
  const over = st.phase === 'over'
  if (c.mode === 'together') {
    const left = c.target ? Math.max(0, round1(c.target - st.total)) : 0
    if (st.achieved) return `¡Conseguido! Entre ${c.people.length === 2 ? 'los dos' : 'todos'}, ${fmt(st.total)} 🎉`
    return over ? `Os quedasteis a ${fmt(left)} de la meta` : `Lleváis ${fmt(st.total)}: ${left === 1 ? 'falta' : 'faltan'} ${fmt(left)}`
  }
  if (c.mode === 'each') {
    const missing = st.scores.filter((s) => s.value < (c.target ?? 0)).map((s) => NAMES[s.who])
    if (st.achieved) return '¡Todos lo habéis conseguido! 🎉'
    const one = missing.length === 1
    return over ? `No ${one ? 'llegó' : 'llegaron'}: ${list(missing)}` : `Aún ${one ? 'le' : 'les'} falta a ${list(missing)}`
  }
  if (!st.leaders.length) return over ? 'Nadie sumó nada 😅' : 'Aún nadie ha empezado'
  if (st.leaders.length > 1) return over ? `¡Empate! (${fmt(st.scores[0].value)})` : `Vais empatados (${fmt(st.scores.find((s) => s.who === st.leaders[0])!.value)})`
  return `${over ? 'Ganó' : 'Va ganando'} ${NAMES[st.leaders[0]]}`
}

export interface ChallengePush {
  to: Athlete
  title: string
  body: string
  tag: string
}

/** El día después de acabar, a cada participante: cómo ha quedado (y el premio, si lo había). */
export function challengePushes(challenges: Challenge[], workouts: ChallengeWorkout[], now: Date): ChallengePush[] {
  const today = ymd(now)
  const out: ChallengePush[] = []
  for (const c of challenges) {
    if (addDays(c.to, 1) !== today) continue
    const st = challengeState(c, workouts, today)
    const u = METRIC_TEXT[c.metric].unit
    const ranking = [...st.scores]
      .sort((a, b) => b.value - a.value)
      .map((s) => `${NAMES[s.who]} ${String(s.value).replace('.', ',')} ${u(s.value)}`)
      .join(' · ')
    const prize = c.prize && c.mode === 'versus' && st.leaders.length === 1 ? `\n🎁 ${c.prize}` : ''
    for (const who of c.people) out.push({ to: who, title: `${c.emoji} Reto terminado: ${c.title}`, body: `${challengeText(c, st)}\n${ranking}${prize}`, tag: `challenge-${c.id}` })
  }
  return out
}

/** Para leer de Firestore sin fiarse de lo que haya. */
export function parseChallenge(id: string, x: Record<string, unknown>): Challenge {
  const who = (v: unknown): v is Athlete => v === 'nita' || v === 'kitos' || v === 'maria'
  const date = (v: unknown, d: string) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : d)
  const from = date(x.from, '1970-01-01')
  const people = Array.isArray(x.people) ? [...new Set(x.people.filter(who))] : []
  return {
    id,
    title: typeof x.title === 'string' ? x.title : 'Reto',
    emoji: typeof x.emoji === 'string' && x.emoji ? x.emoji : '🏆',
    metric: x.metric === 'minutes' || x.metric === 'cardio' || x.metric === 'km' || x.metric === 'sets' ? x.metric : 'days',
    mode: x.mode === 'together' || x.mode === 'each' ? x.mode : 'versus',
    target: typeof x.target === 'number' && x.target > 0 ? x.target : null,
    from,
    to: date(x.to, from) < from ? from : date(x.to, from),
    people: people.length ? people : ['nita', 'kitos'],
    createdBy: who(x.createdBy) ? x.createdBy : 'nita',
    prize: typeof x.prize === 'string' ? x.prize : '',
  }
}

/** Retos para crear con un toque (el mes o la semana de `today`). */
export function challengeTemplates(today: string): Omit<Challenge, 'id' | 'createdBy' | 'people'>[] {
  const d = parse(today)
  const monthEnd = ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0))
  const sunday = addDays(today, (7 - d.getDay()) % 7)
  const monthName = new Intl.DateTimeFormat('es-ES', { month: 'long' }).format(d)
  // Los del mes cuentan desde el día 1 y los de la semana desde el lunes (lo ya hecho cuenta).
  const monthStart = `${today.slice(0, 7)}-01`
  const monday = addDays(today, -((d.getDay() + 6) % 7))
  return [
    { title: `¿Quién va más días en ${monthName}?`, emoji: '📅', metric: 'days', mode: 'versus', target: null, from: monthStart, to: monthEnd, prize: '' },
    { title: `Entre los dos, 16 días en ${monthName}`, emoji: '🤝', metric: 'days', mode: 'together', target: 16, from: monthStart, to: monthEnd, prize: '' },
    { title: '60 min de cardio cada uno esta semana', emoji: '🏃', metric: 'cardio', mode: 'each', target: 60, from: monday, to: sunday, prize: '' },
    { title: '¿Quién hace más series esta semana?', emoji: '💪', metric: 'sets', mode: 'versus', target: null, from: monday, to: sunday, prize: '' },
  ]
}

/** Clasificación de un periodo en cada medida (para «Ranking del mes»). */
export function ranking(workouts: ChallengeWorkout[], people: Athlete[], from: string, to: string): { metric: ChallengeMetric; rows: { who: Athlete; value: number }[] }[] {
  return (['days', 'minutes', 'sets', 'cardio'] as ChallengeMetric[]).map((metric) => ({
    metric,
    rows: people.map((who) => ({ who, value: scoreOf(workouts, who, metric, from, to) })).sort((a, b) => b.value - a.value),
  }))
}

/**
 * Días que habéis entrenado juntos entre dos fechas: los que alguien marcó «con …» o en los que
 * los dos entrenasteis (aunque no lo marcarais).
 */
export function togetherDays(workouts: ChallengeWorkout[], a: Athlete, b: Athlete, from: string, to: string): string[] {
  const ws = workouts.filter((w) => w.date >= from && w.date <= to)
  const da = new Set(ws.filter((w) => w.owner === a).map((w) => w.date))
  const db = new Set(ws.filter((w) => w.owner === b).map((w) => w.date))
  const marked = ws.filter((w) => (w.owner === a && w.with === b) || (w.owner === b && w.with === a)).map((w) => w.date)
  return [...new Set([...[...da].filter((d) => db.has(d)), ...marked])].sort()
}
