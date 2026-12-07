import { useState } from 'react'
import { useLayer } from '../../hooks/useLayer'
import { GROUPS, type Workout } from '../../lib/fitness'
import { setsText, workoutText } from '../../lib/workoutText'
import { CloseIcon } from '../Icons'
import { ATHLETE_META, AthleteAvatar } from './athletes'

const dateFmt = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const EFFORT = ['', '😌 Fácil', '💪 Justo', '🥵 Muy duro']

/** Copia el entreno como tabla para ChatGPT (si el móvil no deja, se puede seleccionar a mano). */
export async function copyWorkout(w: Workout, history: Workout[], onError: (m: string) => void): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(workoutText(w, history, { prompt: true }))
    onError('📋 Copiado: pégalo en ChatGPT')
    return true
  } catch {
    onError('No se pudo copiar solo: mantén pulsado el texto y cópialo a mano')
    return false
  }
}

/** Un entreno para mirar (de otra persona, o el tuyo recién acabado), con «Copiar para ChatGPT». */
export function WorkoutDetail({ workout: w, history, saved, onEdit, onClose, onError }: { workout: Workout; history: Workout[]; saved?: boolean; onEdit?: () => void; onClose: () => void; onError: (m: string) => void }) {
  const close = useLayer('workoutDetail', onClose)
  const [showText, setShowText] = useState(false)
  const who = ATHLETE_META[w.owner]
  return (
    <div className="fixed inset-0 z-[45] overflow-y-auto bg-cream animate-fade-in" role="dialog" aria-label={w.name}>
      <div className="pt-safe sticky top-0 z-10 flex items-center gap-2 bg-cream/90 px-3 pb-2 backdrop-blur-xl">
        <button onClick={close} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full bg-surface shadow-sm">
          <CloseIcon className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-extrabold">{w.name}</p>
          <p className="flex items-center gap-1.5 text-xs text-muted first-letter:uppercase">
            <AthleteAvatar who={w.owner} className="size-4 text-[8px]" /> {who.name} · {dateFmt.format(parse(w.date))}
          </p>
        </div>
        {onEdit && (
          <button onClick={onEdit} className="rounded-full bg-surface px-3 py-2 text-sm font-bold shadow-sm">
            ✏️ Editar
          </button>
        )}
      </div>
      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-32 pt-2">
        {saved && <p className="rounded-3xl bg-emerald-50 p-4 text-center font-extrabold text-emerald-800">💪 ¡Entreno guardado!</p>}
        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          {w.duration ? <span className="rounded-full bg-surface px-2.5 py-1">⏱️ {w.duration} min</span> : null}
          <span className="rounded-full bg-surface px-2.5 py-1">
            {w.entries.length} {w.entries.length === 1 ? 'ejercicio' : 'ejercicios'}
          </span>
          {w.deload && <span className="rounded-full bg-emerald-50 px-2.5 py-1">🌿 Suave</span>}
          {w.with && <span className="rounded-full bg-surface px-2.5 py-1">👫 Con {ATHLETE_META[w.with].name}</span>}
        </div>
        <ul className="divide-y divide-stone-100 overflow-hidden rounded-3xl bg-surface shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]">
          {w.entries.map((e, i) => (
            <li key={i} className="px-4 py-3">
              <p className="flex items-center gap-2 text-sm font-bold">
                <span aria-hidden>{GROUPS[e.group]?.emoji}</span>
                <span className="min-w-0 flex-1 truncate">{e.name}</span>
                {e.effort ? <span className="shrink-0 text-xs font-semibold text-muted">{EFFORT[e.effort]}</span> : null}
              </p>
              <p className="mt-0.5 text-sm text-muted">{setsText(e) || '—'}</p>
            </li>
          ))}
        </ul>
        {w.notes.trim() && <p className="rounded-3xl bg-surface p-4 text-sm">📝 {w.notes}</p>}
        <section className="space-y-2 rounded-3xl bg-surface p-4">
          <button onClick={() => copyWorkout(w, history, onError).then((ok) => !ok && setShowText(true))} className="w-full rounded-2xl bg-ink py-3 font-bold text-cream">
            📋 Copiar para ChatGPT
          </button>
          <p className="text-xs text-muted">Copia una tabla con cada ejercicio, las series y la vez anterior, lista para pegar en ChatGPT y pedirle consejo.</p>
          <button onClick={() => setShowText((v) => !v)} className="tap text-xs font-bold text-muted">
            {showText ? 'Ocultar el texto' : 'Ver el texto'}
          </button>
          {showText && <pre className="max-h-80 select-text overflow-auto whitespace-pre-wrap rounded-xl bg-stone-50 p-3 text-[11px] leading-snug">{workoutText(w, history, { prompt: true })}</pre>}
        </section>
      </main>
    </div>
  )
}
