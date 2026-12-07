// Precio de la luz (PVPC, de Red Eléctrica: ESIOS o REData) y del gas regulado (TUR, del BOE).
// Lógica pura: lectores de lo que devuelven esas webs, colores por horas y textos de los avisos.
// Copia idéntica en functions/src/energy.ts (un test lo comprueba).

/** Una hora del día: `h` = hora de inicio en España (0-23; los días de cambio de hora hay 23 o 25). */
export interface HourPrice {
  h: number
  /** €/kWh (término de energía del PVPC, sin impuestos). */
  p: number
}
export type Level = 'green' | 'yellow' | 'red'

export const ESIOS_PVPC_URL = (date: string) => `https://api.esios.ree.es/archives/70/download_json?locale=es&date=${date}`
export const REDATA_PVPC_URL = (date: string) =>
  `https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real?start_date=${date}T00:00&end_date=${date}T23:59&time_trunc=hour&geo_trunc=electric_system&geo_limit=peninsular&geo_ids=8741`

const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string' || !v.trim()) return null
  const s = v.trim().replace(/\s/g, '')
  // «1.234,56» o «123,45» (España) · «123.45» (punto decimal).
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
  return Number.isFinite(n) ? n : null
}
const round = (v: number, d = 5) => Math.round(v * 10 ** d) / 10 ** d

/** Junta cuartos de hora en horas (desde oct 2025 el mercado va por cuartos de hora). */
function toHours(points: { h: number; mwh: number }[]): HourPrice[] {
  if (points.length < 90) return points.map((x) => ({ h: x.h, p: round(x.mwh / 1000) }))
  const out: HourPrice[] = []
  for (let i = 0; i < points.length; i += 4) {
    const q = points.slice(i, i + 4)
    out.push({ h: q[0].h, p: round(q.reduce((a, b) => a + b.mwh, 0) / q.length / 1000) })
  }
  return out
}

/**
 * ESIOS, archivo 70 (PVPC): `{ PVPC: [{ Dia: "07/12/2026", Hora: "00-01", PCB: "123,45", CYM: "…" }] }`.
 * PCB = península, Canarias y Baleares (€/MWh).
 */
export function parseEsiosPvpc(json: unknown, date: string): HourPrice[] {
  const rows = (json as { PVPC?: unknown })?.PVPC
  if (!Array.isArray(rows)) return []
  const [y, m, d] = date.split('-')
  const day = `${d}/${m}/${y}`
  const pts: { h: number; mwh: number }[] = []
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue
    const x = r as Record<string, unknown>
    if (typeof x.Dia === 'string' && x.Dia !== day) continue
    const h = typeof x.Hora === 'string' ? Number(/^(\d{1,2})/.exec(x.Hora)?.[1]) : NaN
    const v = num(x.PCB)
    if (!Number.isInteger(h) || h < 0 || h > 23 || v === null || v <= 0 || v > 5000) continue
    pts.push({ h, mwh: v })
  }
  return toHours(pts)
}

/** REData (apidatos.ree.es): `included[{ type: "PVPC", attributes: { values: [{ value, datetime }] } }]`. */
export function parseReDataPvpc(json: unknown, date: string): HourPrice[] {
  const inc = (json as { included?: unknown })?.included
  if (!Array.isArray(inc)) return []
  const pvpc = inc.find((x) => {
    const t = `${x?.type ?? ''} ${x?.attributes?.title ?? ''}`
    return /pvpc/i.test(t)
  })
  const values = pvpc?.attributes?.values
  if (!Array.isArray(values)) return []
  const pts: { h: number; mwh: number }[] = []
  for (const v of values) {
    const dt = typeof v?.datetime === 'string' ? v.datetime : ''
    if (dt.slice(0, 10) !== date) continue
    const h = Number(dt.slice(11, 13))
    const n = num(v.value)
    if (!Number.isInteger(h) || n === null || n <= 0 || n > 5000) continue
    pts.push({ h, mwh: n })
  }
  return toHours(pts)
}

/** Verde = el tercio más barato del día, rojo = el más caro (como las gráficas de la luz). */
export function levels(hours: HourPrice[]): Level[] {
  const n = hours.length
  const order = hours.map((x, i) => ({ p: x.p, i })).sort((a, b) => a.p - b.p || a.i - b.i)
  const out: Level[] = new Array(n).fill('yellow')
  const third = Math.round(n / 3)
  order.forEach((x, rank) => {
    out[x.i] = rank < third ? 'green' : rank >= n - third ? 'red' : 'yellow'
  })
  return out
}

export interface Block {
  /** Índices en el array de horas (incluidos). */
  from: number
  to: number
  /** Horas de reloj: empieza a las `start`:00 y acaba a las `end`:00. */
  start: number
  end: number
  avg: number
  min: number
}

/** Tramos seguidos del mismo color. */
export function blocks(hours: HourPrice[], level: Level = 'green'): Block[] {
  const lv = levels(hours)
  const out: Block[] = []
  for (let i = 0; i < hours.length; i++) {
    if (lv[i] !== level) continue
    let j = i
    while (j + 1 < hours.length && lv[j + 1] === level) j++
    const ps = hours.slice(i, j + 1).map((x) => x.p)
    out.push({ from: i, to: j, start: hours[i].h, end: (hours[j].h + 1) % 24 || 24, avg: round(ps.reduce((a, b) => a + b, 0) / ps.length), min: Math.min(...ps) })
    i = j
  }
  return out
}

const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`
export const kwh = (p: number) => `${p.toLocaleString('es-ES', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} €/kWh`
export const blockText = (b: Pick<Block, 'start' | 'end'>) => `${hh(b.start)}–${hh(b.end)}`

/** Desde qué hora a qué hora se avisa de la luz barata (no de madrugada). */
export const ALERT_FROM = 8
export const ALERT_TO = 22

/**
 * ¿Avisar ahora (a la hora `h`) de que empieza la luz barata? Al empezar un tramo verde
 * entre las 8 y las 22; si el tramo viene de la madrugada y sigue a las 8, a las 8.
 */
export function greenAlert(hours: HourPrice[], h: number): { title: string; body: string } | null {
  const i = hours.findIndex((x) => x.h === h)
  if (i < 0) return null
  const b = blocks(hours, 'green').find((x) => x.from <= i && i <= x.to)
  if (!b) return null
  const startsNow = b.from === i && h >= ALERT_FROM && h <= ALERT_TO
  const fromNight = h === ALERT_FROM && b.from < i
  if (!startsNow && !fromNight) return null
  const rest = hours.slice(i, b.to + 1).map((x) => x.p)
  const avg = rest.reduce((a, c) => a + c, 0) / rest.length
  const cheapest = hours.slice(i, b.to + 1).reduce((a, x) => (x.p < a.p ? x : a))
  return {
    title: '💡 Luz barata ahora',
    body: `Hasta las ${hh(b.end)} · ${kwh(avg)} de media${b.to > i ? ` (lo más barato, a las ${hh(cheapest.h)})` : ''}. Buen momento para lavadora, horno o lavavajillas.`,
  }
}

/** El resumen de la noche: las horas baratas de mañana. */
export function tomorrowAlert(hours: HourPrice[]): { title: string; body: string } | null {
  if (hours.length < 20) return null
  const green = blocks(hours, 'green').filter((b) => b.end > ALERT_FROM && b.start <= ALERT_TO)
  if (!green.length) return null
  const cheapest = hours.reduce((a, x) => (x.p < a.p ? x : a))
  const dear = hours.reduce((a, x) => (x.p > a.p ? x : a))
  return {
    title: '💡 La luz de mañana',
    body: `Más barata: ${green.map(blockText).join(' y ')}. Lo mejor, a las ${hh(cheapest.h)} (${kwh(cheapest.p)}); evita las ${hh(dear.h)} (${kwh(dear.p)}).`,
  }
}

// ─── Gas: tarifa de último recurso (TUR), cada trimestre en el BOE ────────────

export type GasTariff = 'TUR1' | 'TUR2' | 'TUR3'
export const GAS_TARIFFS: Record<GasTariff, string> = {
  TUR1: 'TUR 1 · hasta 5.000 kWh al año (cocina y agua caliente)',
  TUR2: 'TUR 2 · de 5.000 a 15.000 kWh (con calefacción)',
  TUR3: 'TUR 3 · de 15.000 a 50.000 kWh',
}
export interface GasPrice {
  /** €/cliente al mes. */
  fixed: number
  /** €/kWh. */
  variable: number
}
export interface GasPeriod {
  /** Primer día en que se aplica (yyyy-mm-dd). */
  from: string
  tur: Partial<Record<GasTariff, GasPrice>>
  boeId: string
  title: string
  url: string
  /** Día del BOE (yyyy-mm-dd). */
  published: string
}

export const BOE_SUMARIO_URL = (ymd8: string) => `https://www.boe.es/datosabiertos/api/boe/sumario/${ymd8}`
export const BOE_XML_URL = (id: string) => `https://www.boe.es/diario_boe/xml.php?id=${id}`
export const BOE_HTML_URL = (id: string) => `https://www.boe.es/diario_boe/txt.php?id=${id}`

export interface BoeItem {
  id: string
  title: string
}
/** Las disposiciones del sumario del BOE (API de datos abiertos, JSON) que fijan la TUR del gas. */
export function findGasItems(json: unknown): BoeItem[] {
  const out: BoeItem[] = []
  const walk = (x: unknown, depth: number) => {
    if (!x || typeof x !== 'object' || depth > 12) return
    if (Array.isArray(x)) {
      x.forEach((y) => walk(y, depth + 1))
      return
    }
    const o = x as Record<string, unknown>
    const id = typeof o.identificador === 'string' ? o.identificador : null
    const title = typeof o.titulo === 'string' ? o.titulo : null
    if (id && title && /BOE-A-\d{4}-\d+/.test(id) && isGasTitle(title)) out.push({ id, title })
    for (const v of Object.values(o)) walk(v, depth + 1)
  }
  walk(json, 0)
  return out.filter((x, i) => out.findIndex((y) => y.id === x.id) === i)
}
export const isGasTitle = (t: string) => /tarifas?\s+de\s+[úu]ltimo\s+recurso\s+de\s+gas\s+natural/i.test(t)

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', ordm: 'º', ordf: 'ª' }
const decode = (s: string) =>
  s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
const text = (s: string) => decode(s.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const PURE_NUM = /^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/

/** El primer día del trimestre siguiente a una fecha (yyyy-mm-dd). */
export function nextQuarterStart(date: string): string {
  const [y, m] = date.split('-').map(Number)
  const q = Math.floor((m - 1) / 3) * 3 + 4
  return q > 12 ? `${y + 1}-01-01` : `${y}-${String(q).padStart(2, '0')}-01`
}

/**
 * Lee la resolución (XML o HTML del BOE): las filas «TUR.1 | … | 4,71 | 5,432100» de la tabla
 * (término fijo €/cliente y mes, término variable c€/kWh o €/kWh) y desde cuándo se aplica.
 */
export function parseGasResolution(doc: string, published: string): Pick<GasPeriod, 'from' | 'tur'> | null {
  const tur: GasPeriod['tur'] = {}
  for (const table of doc.match(/<table[\s\S]*?<\/table>/gi) ?? []) {
    const rows = (table.match(/<tr[\s\S]*?<\/tr>/gi) ?? []).map((r) => (r.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) ?? []).map(text))
    const header = rows
      .filter((r) => !r.some((c) => /^T\.?\s?U\.?\s?R/i.test(c)))
      .flat()
      .join(' ')
      .toLowerCase()
    const cents = /c(ent)?\s?€|c[ée]nt(imos)?\s+de\s+euro|cent\./.test(header)
    const yearly = /€\s*\/\s*(cliente\s*\/\s*)?año|euros?\s*\/\s*(cliente\s*\/\s*)?año/.test(header)
    for (const r of rows) {
      const m = /^T\.?\s?U\.?\s?R\.?\s?([1-3])\b/i.exec(r[0] ?? '')
      if (!m) continue
      const nums = r
        .slice(1)
        .filter((c) => PURE_NUM.test(c.replace(/\s/g, '')))
        .map((c) => num(c.replace(/\s/g, ''))!)
      if (nums.length < 2) continue
      let [fixed, variable] = nums.slice(-2)
      if (cents || variable > 1) variable /= 100
      if (yearly) fixed /= 12
      if (fixed <= 0 || fixed > 500 || variable <= 0 || variable > 1) continue
      tur[`TUR${m[1]}` as GasTariff] ??= { fixed: round(fixed, 4), variable: round(variable, 6) }
    }
    if (Object.keys(tur).length) break
  }
  if (!tur.TUR1 && !tur.TUR2) return null
  const plain = text(doc).toLowerCase()
  const when = /d[íi]a\s*1\s*de\s*(enero|abril|julio|octubre)\s*de\s*(\d{4})/.exec(plain)
  const from = when ? `${when[2]}-${String(MONTHS.indexOf(when[1]) + 1).padStart(2, '0')}-01` : nextQuarterStart(published)
  return { from, tur }
}

/** Cuánto sube o baja el término variable (en %), o null si no hay con qué comparar. */
export function gasChange(now: GasPeriod, before: GasPeriod | undefined, t: GasTariff): number | null {
  const a = before?.tur[t]?.variable
  const b = now.tur[t]?.variable
  if (!a || !b) return null
  return Math.round(((b - a) / a) * 1000) / 10
}

/** Lo que costaría al mes (sin impuestos ni alquiler de contador) con un consumo anual en kWh. */
export const gasMonthly = (price: GasPrice, kwhYear: number) => Math.round((price.fixed + (price.variable * kwhYear) / 12) * 100) / 100

const qName = (from: string) => {
  const m = Number(from.slice(5, 7))
  return `el 1 de ${MONTHS[m - 1]}`
}
/** El aviso de que hay precio nuevo del gas. */
export function gasAlert(now: GasPeriod, before: GasPeriod | undefined, t: GasTariff): { title: string; body: string } | null {
  const p = now.tur[t]
  if (!p) return null
  const ch = gasChange(now, before, t)
  const trend = ch === null ? '' : ch === 0 ? ' (igual que antes)' : ` (${ch > 0 ? 'sube' : 'baja'} un ${Math.abs(ch).toLocaleString('es-ES')} %)`
  return {
    title: '🔥 Nuevo precio del gas',
    body: `Desde ${qName(now.from)}, ${t.replace('TUR', 'TUR ')}: ${p.variable.toLocaleString('es-ES', { maximumFractionDigits: 4 })} €/kWh${trend} y ${p.fixed.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € al mes de fijo.`,
  }
}
