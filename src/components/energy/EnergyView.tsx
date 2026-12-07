import { useEffect, useState } from 'react'
import { refreshEnergy, saveEnergyConfig, setMyAlert, useEnergyConfig, useGas, usePvpc } from '../../hooks/useEnergy'
import { GAS_TARIFFS, blockText, blocks, gasChange, gasMonthly, kwh, levels, type GasTariff, type HourPrice, type Level } from '../../lib/energy'
import type { PersonId } from '../../lib/types'

const card = 'rounded-3xl bg-surface p-4 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]'
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`
const LEVEL: Record<Level, { bar: string; soft: string; text: string; label: string; dot: string }> = {
  green: { bar: 'bg-emerald-500', soft: 'bg-emerald-50', text: 'text-emerald-700', label: 'Barata', dot: '🟢' },
  yellow: { bar: 'bg-amber-400', soft: 'bg-amber-50', text: 'text-amber-700', label: 'Normal', dot: '🟡' },
  red: { bar: 'bg-rose-500', soft: 'bg-rose-50', text: 'text-rose-700', label: 'Cara', dot: '🔴' },
}
const quarter = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' })
const euro = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })

/** Lo de ahora mismo (para la baldosa de Hogar). */
export function useLightNow() {
  const now = new Date()
  const { hours } = usePvpc(ymd(now))
  if (!hours?.length) return null
  const lv = levels(hours)
  const i = hours.findIndex((x) => x.h === now.getHours())
  const green = blocks(hours, 'green').find((b) => hours[b.to].h >= now.getHours())
  return { price: i >= 0 ? hours[i].p : null, level: i >= 0 ? lv[i] : null, green }
}

/** Hogar → ⚡ Luz y gas: el PVPC por horas (hoy y mañana) con avisos, y el gas regulado (TUR) del BOE. */
export function EnergyView({ me, onError }: { me: PersonId; onError: (m: string) => void }) {
  const now = new Date()
  const today = ymd(now)
  const tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  const [day, setDay] = useState<'hoy' | 'manana'>('hoy')
  const todayData = usePvpc(today)
  const tomorrowData = usePvpc(tomorrow)
  const cfg = useEnergyConfig()
  const gas = useGas()
  const [busy, setBusy] = useState(false)
  const mine = cfg.alerts[me]

  const refresh = async () => {
    setBusy(true)
    try {
      const r = await refreshEnergy()
      onError(r.data.light ? (r.data.gas ? '✅ Precios al día' : '💡 Luz al día · aún no se ha encontrado el precio del gas en el BOE') : 'Red Eléctrica no ha respondido: vuelve a probar en un rato')
    } catch (e) {
      onError(`No se pudo actualizar: ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }

  const showing = day === 'manana' && tomorrowData.hours ? tomorrowData : todayData
  const hours = showing.hours
  const isToday = showing.date === today

  return (
    <div className="space-y-5">
      {/* Luz */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-muted">💡 Luz · PVPC</h2>
          <button onClick={refresh} disabled={busy} className="tap text-xs font-bold text-both disabled:opacity-40">
            {busy ? 'Actualizando…' : '🔄 Actualizar'}
          </button>
        </div>
        {todayData.loading ? (
          <div className="h-40 animate-pulse rounded-3xl bg-surface/70" />
        ) : !todayData.hours ? (
          <div className={`${card} space-y-2 text-sm`}>
            <p className="font-bold">Aún no hay precios de hoy</p>
            <p className="text-muted">Se descargan solos cada hora de Red Eléctrica (ESIOS). Si acabáis de estrenar esto, pulsa «Actualizar».</p>
          </div>
        ) : (
          <>
            {isToday && <NowCard hours={todayData.hours} hour={now.getHours()} />}
            <div className="grid grid-cols-2 gap-1 rounded-2xl bg-stone-100 p-1" role="tablist" aria-label="Día">
              {(
                [
                  ['hoy', 'Hoy'],
                  ['manana', tomorrowData.hours ? 'Mañana' : 'Mañana · desde 20:30'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} role="tab" aria-selected={day === id} disabled={id === 'manana' && !tomorrowData.hours} onClick={() => setDay(id)} className={`h-10 rounded-xl text-sm font-bold transition disabled:opacity-50 ${day === id ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>
                  {label}
                </button>
              ))}
            </div>
            {hours && <HourTable hours={hours} current={isToday ? now.getHours() : null} />}
            <p className="px-1 text-[11px] text-muted">
              Precio de la energía del PVPC (tarifa regulada) para la península, sin impuestos. 🟢 el tercio más barato del día · 🔴 el más caro. Fuente: Red Eléctrica (ESIOS).
            </p>
          </>
        )}
        <div className={`${card} divide-y divide-stone-100 p-0`}>
          <Toggle label="🟢 Avisarme cuando empiece la luz barata (de 8:00 a 22:00)" checked={mine.green} onChange={(v) => setMyAlert(me, 'green', v, onError)} />
          <Toggle label="🌙 A las 21:00, las horas baratas de mañana" checked={mine.tomorrow} onChange={(v) => setMyAlert(me, 'tomorrow', v, onError)} />
        </div>
        <p className="px-1 text-[11px] text-muted">Los avisos son solo tuyos: cada uno elige los suyos.</p>
      </section>

      {/* Gas */}
      <GasSection me={me} cfg={cfg} gas={gas} onError={onError} />
    </div>
  )
}

function NowCard({ hours, hour }: { hours: HourPrice[]; hour: number }) {
  const lv = levels(hours)
  const i = hours.findIndex((x) => x.h === hour)
  if (i < 0) return null
  const l = LEVEL[lv[i]]
  const next = blocks(hours, 'green').find((b) => b.to >= i)
  const min = hours.reduce((a, x) => (x.p < a.p ? x : a))
  const max = hours.reduce((a, x) => (x.p > a.p ? x : a))
  return (
    <div className={`${card} ${l.soft}`}>
      <p className={`text-xs font-bold ${l.text}`}>
        {l.dot} Ahora ({hh(hour)}–{hh(hour + 1)}) · {l.label}
      </p>
      <p className="tabular mt-1 text-3xl font-extrabold">{kwh(hours[i].p)}</p>
      <p className="mt-1 text-sm text-muted">
        {next ? (next.from <= i ? <>Barata hasta las <b className="text-ink">{hh(next.end)}</b></> : <>La próxima barata: <b className="text-ink">{blockText(next)}</b></>) : 'Hoy ya no quedan horas baratas'}
      </p>
      <p className="mt-0.5 text-xs text-muted">
        Más barata del día a las {hh(min.h)} ({kwh(min.p)}) · más cara a las {hh(max.h)} ({kwh(max.p)})
      </p>
    </div>
  )
}

function HourTable({ hours, current }: { hours: HourPrice[]; current: number | null }) {
  const lv = levels(hours)
  const max = Math.max(...hours.map((x) => x.p))
  const min = Math.min(...hours.map((x) => x.p))
  return (
    <ul className={`${card} space-y-1 p-3`} aria-label="Precio por horas">
      {hours.map((x, i) => {
        const l = LEVEL[lv[i]]
        const now = current === x.h
        const w = max === min ? 100 : 25 + ((x.p - min) / (max - min)) * 75
        return (
          <li key={`${x.h}-${i}`} className={`flex items-center gap-2 rounded-xl px-2 py-1 text-xs ${now ? 'bg-stone-100 font-extrabold' : ''} ${current !== null && x.h < current ? 'opacity-50' : ''}`}>
            <span className="tabular w-11 shrink-0 font-bold">{hh(x.h)}</span>
            <span className="h-3 min-w-0 flex-1">
              <span className={`block h-3 rounded-full ${l.bar}`} style={{ width: `${w}%` }} aria-hidden />
            </span>
            <span className="tabular w-[5.5rem] shrink-0 text-right">{kwh(x.p)}</span>
            <span className="sr-only">{l.label}</span>
          </li>
        )
      })}
    </ul>
  )
}

function GasSection({ me, cfg, gas, onError }: { me: PersonId; cfg: ReturnType<typeof useEnergyConfig>; gas: ReturnType<typeof useGas>; onError: (m: string) => void }) {
  const t = cfg.gasTariff
  const today = ymd(new Date())
  // El vigente: el más reciente que ya ha empezado (el siguiente, si ya se ha publicado, aparte).
  const current = gas?.find((g) => g.from <= today) ?? null
  const upcoming = gas?.find((g) => g.from > today) ?? null
  const prevOf = (g: typeof current) => (g ? gas?.find((x) => x.from < g.from) : undefined)
  const [kwhText, setKwhText] = useState(cfg.gasKwh ? String(cfg.gasKwh) : '')
  useEffect(() => setKwhText(cfg.gasKwh ? String(cfg.gasKwh) : ''), [cfg.gasKwh])
  return (
    <section className="space-y-3">
      <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-muted">🔥 Gas · tarifa regulada (TUR)</h2>
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(GAS_TARIFFS) as GasTariff[]).map((k) => (
          <button key={k} onClick={() => saveEnergyConfig({ gasTariff: k }, onError)} aria-pressed={t === k} className={`rounded-full px-3 py-1.5 text-xs font-bold ${t === k ? 'bg-ink text-cream' : 'bg-surface text-muted'}`}>
            {k.replace('TUR', 'TUR ')}
          </button>
        ))}
      </div>
      <p className="px-1 text-[11px] text-muted">{GAS_TARIFFS[t]}. Lo pone en vuestra factura (si no lo sabéis, casi seguro TUR 1).</p>
      {gas === null ? (
        <div className="h-32 animate-pulse rounded-3xl bg-surface/70" />
      ) : !current && !upcoming ? (
        <div className={`${card} space-y-2 text-sm`}>
          <p className="font-bold">Aún no hay precio del gas</p>
          <p className="text-muted">Sale en el BOE cada tres meses (a finales de marzo, junio, septiembre y diciembre) y la app lo busca sola. Pulsa «🔄 Actualizar» arriba para buscar el del trimestre en curso.</p>
        </div>
      ) : (
        <>
          {upcoming && <GasCard g={upcoming} prev={prevOf(upcoming)} t={t} kwhYear={cfg.gasKwh} label="📢 Nuevo precio" />}
          {current && <GasCard g={current} prev={prevOf(current)} t={t} kwhYear={cfg.gasKwh} label="Ahora" />}
          <label className={`${card} flex items-center gap-2 text-sm`}>
            <span className="min-w-0 flex-1 font-semibold">Vuestro consumo al año</span>
            <input
              inputMode="numeric"
              value={kwhText}
              onChange={(e) => setKwhText(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onBlur={() => saveEnergyConfig({ gasKwh: Number(kwhText) || null }, onError)}
              placeholder="3000"
              aria-label="Consumo de gas al año en kWh"
              className="h-9 w-24 rounded-lg border border-stone-200 bg-surface px-2 text-right font-bold"
            />
            <span className="text-muted">kWh</span>
          </label>
          {gas.length > 1 && (
            <div className={`${card} p-3`}>
              <p className="px-1 pb-2 text-sm font-extrabold">Trimestres anteriores · {t.replace('TUR', 'TUR ')}</p>
              <table className="w-full text-xs">
                <thead className="text-muted">
                  <tr>
                    <th className="px-1 py-1 text-left font-semibold">Desde</th>
                    <th className="px-1 py-1 text-right font-semibold">€/kWh</th>
                    <th className="px-1 py-1 text-right font-semibold">Fijo al mes</th>
                  </tr>
                </thead>
                <tbody>
                  {gas.map((g) => (
                    <tr key={g.from} className="border-t border-stone-100">
                      <td className="px-1 py-1.5 capitalize">{quarter.format(parse(g.from))}</td>
                      <td className="tabular px-1 py-1.5 text-right font-bold">{g.tur[t] ? g.tur[t]!.variable.toLocaleString('es-ES', { maximumFractionDigits: 6 }) : '—'}</td>
                      <td className="tabular px-1 py-1.5 text-right">{g.tur[t] ? euro(g.tur[t]!.fixed) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <div className={`${card} p-0`}>
        <Toggle label="🔔 Avisarme cuando salga el precio nuevo del gas" checked={cfg.alerts[me].gas} onChange={(v) => setMyAlert(me, 'gas', v, onError)} />
      </div>
    </section>
  )
}

function GasCard({ g, prev, t, kwhYear, label }: { g: NonNullable<ReturnType<typeof useGas>>[number]; prev: NonNullable<ReturnType<typeof useGas>>[number] | undefined; t: GasTariff; kwhYear: number | null; label: string }) {
  const p = g.tur[t]
  const ch = gasChange(g, prev, t)
  return (
    <div className={card}>
      <p className="text-xs font-bold text-muted">
        {label} · desde el {parse(g.from).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}
      </p>
      {p ? (
        <>
          <p className="tabular mt-1 text-3xl font-extrabold">{p.variable.toLocaleString('es-ES', { maximumFractionDigits: 6 })} €/kWh</p>
          <p className="text-sm text-muted">
            + {euro(p.fixed)} al mes de término fijo
            {ch !== null && <b className={ch > 0 ? 'text-rose-600' : ch < 0 ? 'text-emerald-700' : 'text-ink'}> · {ch > 0 ? `▲ sube ${ch.toLocaleString('es-ES')} %` : ch < 0 ? `▼ baja ${Math.abs(ch).toLocaleString('es-ES')} %` : 'igual'}</b>}
          </p>
          {kwhYear && <p className="mt-1 text-sm">≈ <b>{euro(gasMonthly(p, kwhYear))}</b> al mes con {kwhYear.toLocaleString('es-ES', { useGrouping: 'always' } as Intl.NumberFormatOptions)} kWh al año (sin impuestos ni contador)</p>}
        </>
      ) : (
        <p className="mt-1 text-sm text-muted">Esta resolución no trae precio para {t.replace('TUR', 'TUR ')}.</p>
      )}
      <a href={g.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block text-xs font-bold text-both">
        Ver la resolución en el BOE ↗
      </a>
    </div>
  )
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 px-4 py-3">
      <span className="min-w-0 flex-1 text-sm font-semibold">{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative h-7 w-12 shrink-0 rounded-full bg-stone-200 transition peer-checked:bg-emerald-500 after:absolute after:left-0.5 after:top-0.5 after:size-6 after:rounded-full after:bg-surface after:shadow after:transition peer-checked:after:translate-x-5" />
    </label>
  )
}
