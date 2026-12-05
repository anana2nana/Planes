import { useState } from 'react'
import { BRIDGE_APK, bridgeOpenLink, bridgeSetupLink, deleteActivitySession, disconnectBridge, INGEST_URL, newBridgeToken, useActivity } from '../../hooks/useActivity'
import { saveWorkout, useWorkouts } from '../../hooks/useFitness'
import { SESSION_TEXT, lastDays, sessionToWorkout, setupCode, sleepText, stepsFmt, syncedText, weekSummary } from '../../lib/activity'
import { ymd } from '../../lib/fitness'
import type { PersonId } from '../../lib/types'
import { BarChart } from '../home/Charts'

const card = 'rounded-3xl bg-surface p-4 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]'
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const dayFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric' })
const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'short' })
const timeOf = (iso: string | null) => (iso && iso.length >= 16 ? iso.slice(11, 16) : null)
const km = (v: number) => `${v.toLocaleString('es-ES', { maximumFractionDigits: 1 })} km`

/** Actividad del reloj y el móvil (Health Connect, con la app puente): pasos, sueño, pulso y entrenos. */
export function ActivityView({ me, onError }: { me: PersonId; onError: (m: string) => void }) {
  const { days, sessions, bridge } = useActivity(me)
  const { workouts } = useWorkouts()
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const today = ymd(new Date())
  const color = me === 'nita' ? 'var(--color-nita)' : 'var(--color-kitos)'
  const week = lastDays(days, today, 7)
  const todayDay = week[6].day
  const lastNight = [...days].reverse().find((d) => d.sleepMin !== null && d.date >= ymd(new Date(Date.now() - 2 * 86400000)))
  const sum = weekSummary(days, today)
  const added = new Set(workouts.filter((w) => w.owner === me).map((w) => w.id))
  const recent = sessions.filter((s) => s.date >= ymd(new Date(Date.now() - 30 * 86400000)))

  const connect = async () => {
    setBusy(true)
    try {
      const token = await newBridgeToken(me)
      setCode(setupCode(INGEST_URL, me, token))
      window.location.href = bridgeSetupLink(me, token)
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const copyCode = async () => {
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      onError('📋 Código copiado: pégalo en la app puente')
    } catch {
      onError('No se pudo copiar: mantén pulsado el código y cópialo a mano')
    }
  }

  return (
    <div className="space-y-5">
      <p className="px-1 text-xs font-semibold text-muted">🔒 Solo lo ves tú: ni {me === 'nita' ? 'Kitos' : 'Nita'} puede verlo.</p>

      {!bridge.loading && !bridge.connected && (
        <section className={`${card} space-y-3 text-sm`}>
          <h3 className="text-base font-extrabold">⌚ Conecta tu reloj y tu móvil</h3>
          <p className="text-muted">
            Una app pequeñita (la «app puente») lee de <b>Health Connect</b> tus pasos, cómo dormiste, tu pulso en reposo, tu peso y los entrenos que apunta el reloj, y los trae aquí. Se instala una vez y luego va sola.
          </p>
          <p>
            <b>1.</b> Descárgala e instálala. Android te dirá que viene «de fuera de la Play Store»: dale a <b>Ajustes → Permitir de esta fuente</b> y luego a <b>Instalar</b>.
          </p>
          <a href={BRIDGE_APK} download className="block w-full rounded-2xl bg-stone-100 py-3 text-center font-bold">
            ⬇️ Descargar la app puente
          </a>
          <p>
            <b>2.</b> Vuelve aquí y pulsa <b>Conectar</b>. Se abrirá la app puente: dale a <b>Dar permisos</b> y marca todo.
          </p>
          <button onClick={connect} disabled={busy} className="w-full rounded-2xl bg-ink py-3 font-bold text-cream disabled:opacity-40">
            🔗 Conectar
          </button>
        </section>
      )}

      {code && (
        <section className={`${card} space-y-2 text-sm`}>
          <p className="font-bold">¿No se ha abierto la app puente?</p>
          <p className="text-muted">Copia este código, abre la app puente y pégalo en «Pegar código».</p>
          <p className="break-all rounded-xl bg-stone-50 p-2 font-mono text-[11px]">{code}</p>
          <button onClick={copyCode} className="w-full rounded-2xl bg-stone-100 py-2.5 font-bold">
            📋 Copiar código
          </button>
        </section>
      )}

      {bridge.connected && (
        <>
          <section className="grid grid-cols-3 gap-2">
            <Stat emoji="👣" label="Pasos hoy" value={todayDay?.steps != null ? stepsFmt.format(todayDay.steps) : '—'} sub={todayDay?.km ? km(todayDay.km) : undefined} />
            <Stat emoji="😴" label="Esta noche" value={lastNight ? sleepText(lastNight.sleepMin) : '—'} sub={lastNight && timeOf(lastNight.sleepStart) ? `${timeOf(lastNight.sleepStart)}–${timeOf(lastNight.sleepEnd)}` : undefined} />
            <Stat emoji="❤️" label="En reposo" value={sum.restingHr ? `${sum.restingHr} ppm` : '—'} sub={sum.restingHr ? 'media semana' : undefined} />
          </section>

          <section className={card}>
            <h3 className="font-extrabold">👣 Pasos de la semana</h3>
            {sum.steps !== null ? (
              <p className="mt-0.5 text-sm text-muted">
                Media: <b className="text-ink">{stepsFmt.format(sum.steps)}</b> al día
                {sum.stepsBefore !== null && sum.stepsBefore > 0 && (
                  <> · {sum.steps >= sum.stepsBefore ? '↑' : '↓'} {Math.abs(Math.round(((sum.steps - sum.stepsBefore) / sum.stepsBefore) * 100))} % que la anterior</>
                )}
                {sum.activeDays > 0 && <> · {sum.activeDays} {sum.activeDays === 1 ? 'día' : 'días'} de más de 7.500</>}
              </p>
            ) : (
              <p className="mt-0.5 text-sm text-muted">Aún no hay pasos de días anteriores.</p>
            )}
            <div className="mt-2">
              <BarChart title="Pasos por día" color={color} points={week.map((d) => ({ x: d.date, y: d.day?.steps ?? 0 }))} formatY={(v) => stepsFmt.format(Math.round(v))} formatX={(x) => dayFmt.format(parse(x))} />
            </div>
          </section>

          {week.some((d) => d.day?.sleepMin != null) && (
            <section className={card}>
              <h3 className="font-extrabold">😴 Sueño</h3>
              <p className="mt-0.5 text-sm text-muted">Media: {sleepText(sum.sleepMin)} por noche</p>
              <div className="mt-2">
                <BarChart title="Horas de sueño" color={color} points={week.map((d) => ({ x: d.date, y: (d.day?.sleepMin ?? 0) / 60 }))} formatY={(v) => sleepText(Math.round(v * 60))} formatX={(x) => dayFmt.format(parse(x))} />
              </div>
            </section>
          )}

          <section className={card}>
            <h3 className="font-extrabold">⏱️ Lo que ha apuntado el reloj</h3>
            {recent.length === 0 ? (
              <p className="mt-1 text-sm text-muted">Nada en el último mes. Cuando el reloj (o Mi Fitness, Zepp, Google Fit…) apunte un paseo o un entreno, saldrá aquí.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {recent.map((s) => {
                  const t = SESSION_TEXT[s.type]
                  const w = sessionToWorkout(s, me)
                  const isIn = added.has(w.id)
                  return (
                    <li key={s.docId} className="flex items-center gap-2 rounded-2xl bg-stone-50 p-2.5 text-sm">
                      <span className="text-xl" aria-hidden>
                        {t.emoji}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{s.title ?? t.name}</span>
                        <span className="block text-xs text-muted">
                          {dateFmt.format(parse(s.date))}
                          {timeOf(s.start) && ` · ${timeOf(s.start)}`} · {s.minutes} min{s.km ? ` · ${km(s.km)}` : ''}
                        </span>
                      </span>
                      {isIn ? (
                        <span className="shrink-0 text-xs font-bold text-emerald-700">✓ En Entrenos</span>
                      ) : (
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <button
                            onClick={() => {
                              saveWorkout(w, onError)
                              onError('💪 Añadido a tus entrenos')
                            }}
                            className="rounded-full bg-ink px-3 py-1.5 text-xs font-bold text-cream"
                          >
                            ➕ A Entrenos
                          </button>
                          <button onClick={() => deleteActivitySession(s.docId).catch((e: Error) => onError(e.message))} className="text-[11px] font-semibold text-muted">
                            Quitar
                          </button>
                        </span>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="mt-2 text-xs text-muted">«A Entrenos» lo suma a tu semana, tu racha y los retos. El peso que llega va solo a ⚖️ Peso y medidas.</p>
          </section>

          <section className={`${card} space-y-2 text-sm`}>
            <p>
              <b>⌚ App puente conectada</b>
              <span className="block text-muted">Último envío: {syncedText(bridge.lastSync, new Date())}. Se sincroniza sola cada pocas horas.</span>
            </p>
            <a href={bridgeOpenLink} className="block w-full rounded-2xl bg-stone-100 py-2.5 text-center font-bold">
              🔄 Abrir la app puente para sincronizar ya
            </a>
            <div className="flex justify-between pt-1 text-xs font-bold text-muted">
              <button onClick={connect} disabled={busy}>
                Volver a conectar
              </button>
              <button
                onClick={() => {
                  if (confirm('¿Desconectar? La app puente dejará de poder enviar nada (lo que ya ha llegado se queda).')) disconnectBridge(me).catch((e: Error) => onError(e.message))
                }}
              >
                Desconectar
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

function Stat({ emoji, label, value, sub }: { emoji: string; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-3xl bg-surface p-3 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]">
      <span className="text-lg" aria-hidden>
        {emoji}
      </span>
      <span className="mt-1 block text-base font-extrabold leading-tight">{value}</span>
      <span className="block text-[11px] text-muted">{label}</span>
      {sub && <span className="block text-[11px] text-muted">{sub}</span>}
    </div>
  )
}
