// Entrenos dentro de bbs (para María, y para Nita y Kitos si entran por aquí):
// la tarjeta «Hoy toca gimnasio» del inicio y la pantalla de Entrenos de Nitakitos.
import { useRoutines, useTrainingPlans, useWorkouts } from '../hooks/useFitness'
import { GROUPS, routineGroups, todayGym, ymd } from '../lib/fitness'
import { catchUp } from '../lib/training'
import type { BbsPerson } from '../lib/bbs.ts'

/** Lo mismo que «Hoy para ti» de Nitakitos: si hoy toca gimnasio (o conviene recuperar), una tarjeta. */
export function GymTodayCard({ me, onOpen }: { me: BbsPerson; onOpen: () => void }) {
  const { routines } = useRoutines()
  const { workouts } = useWorkouts()
  const plan = useTrainingPlans()[me]
  const today = ymd(new Date())
  const gym = todayGym(routines, workouts, me, today, plan)
  const recover = gym ? null : catchUp(plan, routines, workouts, me, today)
  const card = gym
    ? { emoji: gym.routine ? GROUPS[routineGroups(gym.routine)[0] ?? 'otro'].emoji : '🏋️', title: 'Hoy toca gimnasio', text: gym.routine?.name ?? '¡A entrenar!' }
    : recover
      ? { emoji: '🔄', title: '¿Recuperas hoy el gimnasio?', text: `${recover.routine?.name ?? 'Te falta un día'} · para llegar a tu objetivo` }
      : null
  if (!card) return null
  return (
    <button onClick={onOpen} className="flex w-full items-center gap-3 rounded-3xl bg-surface p-3.5 text-left shadow-[0_4px_16px_-6px_rgba(20,35,31,0.12)] ring-2 ring-amber-300/60 active:scale-[0.99]">
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-amber-50 text-2xl" aria-hidden>
        {card.emoji}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-extrabold">{card.title}</span>
        <span className="block truncate text-sm text-muted">{card.text}</span>
      </span>
      <span className="text-stone-400" aria-hidden>
        ›
      </span>
    </button>
  )
}
