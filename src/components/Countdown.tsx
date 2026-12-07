import { useNow } from '../hooks/useNow'
import { formatDue, formatLeft, splitDuration, urgencyOf, type Urgency } from '../lib/time'
import { ClockIcon } from './Icons'

export const URGENCY_STYLE: Record<Urgency, string> = {
  overdue: 'bg-rose-100 text-rose-700',
  critical: 'bg-red-100 text-red-700',
  soon: 'bg-orange-100 text-orange-700',
  near: 'bg-violet-100 text-violet-700',
  far: 'bg-stone-100 text-stone-600',
  none: 'bg-stone-100 text-stone-500',
}

/**
 * Chip con la fecha. Si está a menos de 2 días (o ya pasó), añade en palabras lo que queda: «en 2 h 15 min», «hace 1 día».
 * Sin segundos: se actualiza cada medio minuto.
 * Las citas (`event`) no "vencen": al pasar quedan en gris, y si son de todo el día no llevan cuenta atrás.
 */
export function DueChip({ due, allDay, done, event = false }: { due: Date; allDay: boolean; done: boolean; event?: boolean }) {
  const now = useNow(30_000)
  const diff = due.getTime() - now
  const urgency = event && diff < 0 ? 'none' : urgencyOf(diff)
  // Lo de todo el día que vence hoy o mañana ya lo dice la fecha; lo atrasado sí dice desde cuándo.
  const live = !done && (urgency === 'overdue' || ((urgency === 'critical' || urgency === 'soon') && !allDay)) && !(event && allDay)

  return (
    <span
      className={`tabular inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        done ? URGENCY_STYLE.none : URGENCY_STYLE[urgency]
      }`}
    >
      <ClockIcon className={`size-3 ${live && urgency === 'critical' ? 'animate-pulse' : ''}`} />
      {formatDue(due, allDay, now)}
      {live && (
        <>
          <span className="opacity-40">·</span>
          {urgency === 'overdue' ? overdueText(due, now) : formatLeft(diff)}
        </>
      )}
    </span>
  )
}

/** Lo atrasado cuenta días de calendario (el sábado, visto el lunes, es «hace 2 días»); si es de hoy, las horas. */
function overdueText(due: Date, now: number): string {
  const n = new Date(now)
  const days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(due.getFullYear(), due.getMonth(), due.getDate()).getTime()) / 86_400_000)
  return days >= 1 ? `hace ${days} ${days === 1 ? 'día' : 'días'}` : formatLeft(due.getTime() - now)
}

/** Cuenta atrás grande, por bloques, para el plan más cercano. */
export function BigCountdown({ due }: { due: Date }) {
  const now = useNow(30_000)
  const diff = Math.max(0, due.getTime() - now)
  const { d, h, m } = splitDuration(diff)
  const blocks = [
    { v: d, l: d === 1 ? 'día' : 'días' },
    { v: h, l: h === 1 ? 'hora' : 'horas' },
    { v: m, l: 'min' },
  ]
  return (
    <div className="grid grid-cols-3 gap-2">
      {blocks.map((b) => (
        <div key={b.l} className="rounded-2xl bg-white/20 py-2 text-center backdrop-blur-sm">
          <div className="tabular text-2xl font-extrabold leading-none">{b.v}</div>
          <div className="mt-1 text-[10px] font-semibold uppercase tracking-wider opacity-80">{b.l}</div>
        </div>
      ))}
    </div>
  )
}
