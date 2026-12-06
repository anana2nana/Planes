// Quién entrena (Nita, Kitos y María) para las pantallas de Entrenos: nombre, colores y avatar.
import { ATHLETE_NAME, type Athlete } from '../../lib/fitness'

export const ATHLETE_META: Record<Athlete, { name: string; initial: string; solid: string; soft: string }> = {
  nita: { name: ATHLETE_NAME.nita, initial: 'N', solid: 'bg-nita', soft: 'bg-nita-soft' },
  kitos: { name: ATHLETE_NAME.kitos, initial: 'K', solid: 'bg-kitos', soft: 'bg-kitos-soft' },
  maria: { name: ATHLETE_NAME.maria, initial: 'M', solid: 'bg-amber-500', soft: 'bg-amber-100' },
}

export function AthleteAvatar({ who, className = 'size-6 text-[10px]' }: { who: Athlete; className?: string }) {
  return (
    <span className={`${className} grid shrink-0 place-items-center rounded-full font-extrabold text-white ${ATHLETE_META[who].solid}`}>{ATHLETE_META[who].initial}</span>
  )
}
