import { useEffect } from 'react'
import { useMeals, useRecipes } from '../../hooks/useMenu'
import { useSection } from '../../hooks/useSection'
import { portions, weekDays, weekStart, ymd } from '../../lib/menu'
import { COLOR_ORDER, dishNutrition, weekBalance } from '../../lib/nutrition'
import type { PersonId } from '../../lib/types'
import { MenuView } from '../food/MenuView'
import { ColorDot } from '../food/Nutrition'
import { NutritionView } from '../food/NutritionView'
import { BodyView } from '../fitness/BodyView'
import { TrainingView } from '../fitness/TrainingView'
import { ActivityView } from '../fitness/ActivityView'
import { useActivity } from '../../hooks/useActivity'
import { sleepText, stepsFmt } from '../../lib/activity'
import { HealthView, upcomingDate, useHealth } from '../health/HealthView'
import { isMedical } from '../../lib/medical'
import type { Plan } from '../../lib/types'
import { useBodyLogs, useRoutines, useTrainingPlans, useWorkouts } from '../../hooks/useFitness'
import { todayGym, weightTrend } from '../../lib/fitness'
import { goalStreak, weekCount } from '../../lib/training'
import { RecipesView } from '../food/RecipesView'
import { RoutesView } from '../routes/RoutesView'
import { routeTotals, useRoutes } from '../routes/useRoutes'
import { kmFmt } from '../../lib/geo'
import { AreaTitle, Tile } from '../hub/Tile'
import type { AreaTitleInfo } from './types'

export type BienestarSection = 'menu' | 'recetas' | 'nutricion' | 'entrenos' | 'rutas' | 'peso' | 'medico' | 'actividad'
const TITLE: Record<BienestarSection, string> = { menu: 'Menú de la semana', recetas: 'Recetas', nutricion: 'Nutrición', entrenos: 'Entrenos', rutas: 'Rutas', peso: 'Peso y medidas', medico: 'Médico', actividad: 'Actividad' }

/** Bienestar: lo que coméis (menú y recetas) y, pronto, entrenos, peso y nutrición. */
export function BienestarView({ me, onError, onTitle, plans = [], onOpenPlan }: { me: PersonId; onError: (m: string) => void; onTitle: (t: AreaTitleInfo | null) => void; plans?: Plan[]; onOpenPlan?: (p: Plan) => void }) {
  const [section, open] = useSection<BienestarSection>('bienestar')
  useEffect(() => {
    onTitle(section ? { title: TITLE[section], crumb: 'Bienestar' } : null)
  }, [section, onTitle])

  if (section === 'menu') return <MenuView me={me} onToast={onError} />
  if (section === 'recetas') return <RecipesView me={me} onError={onError} />
  if (section === 'nutricion') return <NutritionView me={me} onError={onError} />
  if (section === 'entrenos') return <TrainingView me={me} onError={onError} />
  if (section === 'rutas') return <RoutesView me={me} onError={onError} />
  if (section === 'peso') return <BodyView me={me} onError={onError} />
  if (section === 'actividad') return <ActivityView me={me} onError={onError} />
  if (section === 'medico') return <HealthView me={me} onError={onError} plans={plans} onOpenPlan={onOpenPlan} />
  return <BienestarHub me={me} onOpen={open} plans={plans} />
}

function BienestarHub({ me, onOpen, plans }: { me: PersonId; onOpen: (s: BienestarSection) => void; plans: Plan[] }) {
  const days = weekDays(weekStart(new Date()))
  const today = ymd(new Date())
  const { meals } = useMeals(days[0], days[6])
  const recipes = useRecipes()
  const todays = meals.filter((m) => m.date === today && m.eat[me] !== 'fuera').sort((a, b) => Number(a.slot === 'cena') - Number(b.slot === 'cena'))
  const left = days.filter((d) => d >= today && !meals.some((m) => m.date === d && m.slot === 'comida')).length
  const recipeById = new Map(recipes.map((r) => [r.id, r]))
  const balance = weekBalance(meals.filter((m) => portions(m.eat) > 0).map((m) => dishNutrition(m, m.recipeId ? recipeById.get(m.recipeId) : null).color))
  const colored = balance.green + balance.yellow + balance.red
  const { routines } = useRoutines()
  const { workouts } = useWorkouts()
  const mine = workouts.filter((w) => w.owner === me)
  const plan = useTrainingPlans()[me]
  const toca = todayGym(routines, workouts, me, today, plan)
  const goal = plan?.goal ?? 0
  const st = { thisWeek: weekCount(workouts, me, today), weeks: goalStreak(workouts, me, today, goal) }
  const { logs } = useBodyLogs(me)
  const trend = weightTrend(logs, today)
  const { items: health } = useHealth(me)
  const { items: routes } = useRoutes()
  const activity = useActivity(me)
  const stepsToday = activity.days.find((d) => d.date === today)?.steps ?? null
  const sleptLast = activity.days.find((d) => d.date === today)?.sleepMin ?? null
  const rt = routeTotals(routes, today)
  const nextHealth = health
    .map((h) => ({ h, d: upcomingDate(h, today) }))
    .filter((x): x is { h: (typeof health)[number]; d: string } => x.d !== null)
    .concat(
      plans
        .filter((p) => p.kind === 'event' && p.dueAt && (p.assignee === me || p.assignee === 'both') && isMedical(p))
        .map((p) => ({ h: { title: p.title } as (typeof health)[number], d: ymd(p.dueAt!.toDate()) }))
        .filter((x) => x.d >= today),
    )
    .sort((a, b) => a.d.localeCompare(b.d))[0]

  return (
    <div className="space-y-5">
      <section>
        <AreaTitle>Alimentación</AreaTitle>
        <div className="grid grid-cols-2 gap-3">
          <Tile emoji="🍝" title="Menú" onClick={() => onOpen('menu')} wide>
            {todays.length > 0 ? (
              todays.map((m) => (
                <span key={m.id} className="block truncate">
                  {m.slot === 'cena' ? 'Cena' : 'Comida'}: <b className="text-ink">{m.title}</b>
                  {m.eat[me] === 'taper' && ' 🥡'}
                </span>
              ))
            ) : (
              <span className="block">Hoy no hay nada apuntado</span>
            )}
            {left > 0 && <span className="block">Faltan {left} {left === 1 ? 'comida' : 'comidas'} por planear esta semana</span>}
          </Tile>
          <Tile emoji="📖" title="Recetas" onClick={() => onOpen('recetas')} muted={recipes.length === 0}>
            {recipes.length === 0 ? 'Importa las tuyas o guarda vídeos' : `${recipes.length} ${recipes.length === 1 ? 'receta' : 'recetas'}`}
          </Tile>
          <Tile emoji="🥗" title="Nutrición" onClick={() => onOpen('nutricion')} muted={colored === 0}>
            {colored === 0 ? (
              'Colores por plato y cómo vais en la semana'
            ) : (
              <>
                <span className="flex items-center gap-2">
                  {COLOR_ORDER.map((c) => (
                    <span key={c} className="flex items-center gap-1">
                      <ColorDot color={c} className="size-2.5" /> <b className="text-ink">{balance[c]}</b>
                    </span>
                  ))}
                </span>
                {balance.verdict && <span className="mt-0.5 block">{balance.text}</span>}
              </>
            )}
          </Tile>
        </div>
      </section>
      <section>
        <AreaTitle>Salud</AreaTitle>
        <div className="grid grid-cols-2 gap-3">
          <Tile emoji="🏋️" title="Entrenos" onClick={() => onOpen('entrenos')} muted={mine.length === 0 && !routines.some((r) => r.owner === me)}>
            {toca && (
              <span className="block">
                Hoy toca: <b className="text-ink">{toca.routine?.name ?? 'gimnasio'}</b>
              </span>
            )}
            {mine.length === 0 && !toca ? (
              'Rutinas, series y kilos (con tu última marca)'
            ) : goal > 0 ? (
              <span className="block">
                {st.thisWeek} de {goal} esta semana{st.thisWeek >= goal ? ' ✅' : ''}
              </span>
            ) : (
              !toca && (
                <span className="block">
                  {st.thisWeek} {st.thisWeek === 1 ? 'día' : 'días'} esta semana
                </span>
              )
            )}
            {st.weeks > 1 && <span className="block">🔥 {st.weeks} semanas seguidas</span>}
          </Tile>
          <Tile emoji="⌚" title="Actividad" onClick={() => onOpen('actividad')} muted={!activity.bridge.connected}>
            {activity.bridge.connected ? (
              <>
                {stepsToday !== null && (
                  <span className="block">
                    <b className="text-ink">{stepsFmt.format(stepsToday)}</b> pasos hoy
                  </span>
                )}
                {sleptLast !== null && <span className="block">😴 {sleepText(sleptLast)}</span>}
                {stepsToday === null && sleptLast === null && 'Pasos, sueño y pulso del reloj'}
              </>
            ) : (
              'Pasos, sueño y entrenos del reloj (Health Connect)'
            )}
          </Tile>
          <Tile emoji="🥾" title="Rutas" onClick={() => onOpen('rutas')} wide muted={routes.length === 0}>
            {routes.length === 0 ? (
              'Paseos y senderismo con el GPS del móvil, en el mapa (y las que queréis hacer)'
            ) : (
              <>
                {rt.monthCount > 0 ? (
                  <>
                    Este mes: <b className="text-ink">{kmFmt(rt.monthKm)}</b> en {rt.monthCount} {rt.monthCount === 1 ? 'ruta' : 'rutas'}
                  </>
                ) : (
                  `${kmFmt(rt.totalKm)} andados en total`
                )}
                {rt.wantCount > 0 && <span className="block">{rt.wantCount} por hacer</span>}
              </>
            )}
          </Tile>
          <Tile emoji="⚖️" title="Peso y medidas" onClick={() => onOpen('peso')} muted={!trend.last}>
            {trend.last ? (
              <>
                <b className="text-ink">{trend.last.kg.toLocaleString('es-ES', { maximumFractionDigits: 1 })} kg</b>
                {trend.change !== null && ` · ${trend.change > 0 ? '+' : trend.change < 0 ? '−' : '±'}${Math.abs(trend.change).toLocaleString('es-ES')} en un mes`}
                <span className="block">🔒 Solo tú</span>
              </>
            ) : (
              'Lo tuyo, con su gráfica (solo lo ves tú)'
            )}
          </Tile>
          <Tile emoji="🩺" title="Médico" onClick={() => onOpen('medico')} wide muted={!nextHealth && health.length === 0}>
            {nextHealth ? (
              <>
                Próximo: <b className="text-ink">{nextHealth.h.title}</b> el {new Date(nextHealth.d + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })} · 🔒 solo tú
              </>
            ) : (
              'Tu ficha (alergias, grupo sanguíneo…), citas, vacunas y medicación · 🔒 solo tú'
            )}
          </Tile>
        </div>
      </section>
    </div>
  )
}
