import { useCallback, useEffect } from 'react'
import { useHome } from '../../hooks/useHome'
import { useNotes } from '../../hooks/useNotes'
import { usePet } from '../../hooks/usePet'
import { useSection } from '../../hooks/useSection'
import { useShopping } from '../../hooks/useShopping'
import { eur, nextPayment } from '../../lib/home'
import { daysUntil, nextDue } from '../../lib/pet'
import type { PersonId } from '../../lib/types'
import { HomeView } from '../home/HomeView'
import { ChoresSummary, ChoresView } from '../chores/ChoresView'
import { FurnishView, useFurnitureSummary } from '../furniture/FurnishView'
import { NotesView } from '../home/NotesView'
import { PetView } from '../home/PetView'
import { ShoppingView } from '../ShoppingView'
import { PapersView, paperDays, usePapers } from '../papers/PapersView'
import { expiryLevel, monthlyCost, nextRenewal, daysTo } from '../../lib/due'
import { CarView, UpkeepView, useUpkeep } from '../upkeep/UpkeepView'
import { SubsView, useSubs } from '../subs/SubsView'
import { EnergyView, useLightNow } from '../energy/EnergyView'
import { blockText, kwh } from '../../lib/energy'
import { AreaTitle, Tile } from '../hub/Tile'
import type { AreaTitleInfo } from './types'

type Section = 'meroe' | 'compra' | 'gata' | 'notas' | 'papeles' | 'mantenimiento' | 'coche' | 'suscripciones' | 'reto' | 'muebles' | 'luz'
const TITLE: Record<Section, string> = { meroe: 'MEROE', compra: 'Lista de la compra', gata: 'La gata', notas: 'Notas de casa', papeles: 'Papeles', mantenimiento: 'Mantenimiento', coche: 'El coche', suscripciones: 'Suscripciones', reto: 'Reto de tareas', muebles: 'Muebles y deco', luz: 'Luz y gas' }

/** Hogar: la casa (MEROE), la compra, la gata y las notas. Cada cosa es un espacio. */
export function HogarView({ me, onError, onTitle }: { me: PersonId; onError: (m: string) => void; onTitle: (t: AreaTitleInfo | null) => void }) {
  const [section, open] = useSection<Section>('hogar')
  // Estable entre renders: si no, el efecto de título de MEROE se repetiría sin parar.
  const meroeTitle = useCallback((t: string | null) => onTitle(t ? { title: t, crumb: 'Hogar · MEROE' } : { title: 'MEROE', crumb: 'Hogar' }), [onTitle])

  useEffect(() => {
    if (section !== 'meroe') onTitle(section ? { title: TITLE[section], crumb: 'Hogar' } : null)
  }, [section, onTitle])

  if (section === 'meroe') return <HomeView me={me} onError={onError} onTitle={meroeTitle} />
  if (section === 'compra') return <ShoppingView me={me} onToast={onError} />
  if (section === 'gata') return <PetView me={me} onError={onError} />
  if (section === 'notas') return <NotesView me={me} onError={onError} onToast={onError} />
  if (section === 'papeles') return <PapersView me={me} onError={onError} />
  if (section === 'mantenimiento') return <UpkeepView me={me} area="casa" onError={onError} />
  if (section === 'coche') return <CarView me={me} onError={onError} />
  if (section === 'suscripciones') return <SubsView me={me} onError={onError} />
  if (section === 'reto') return <ChoresView me={me} onError={onError} />
  if (section === 'muebles') return <FurnishView me={me} onError={onError} />
  if (section === 'luz') return <EnergyView me={me} onError={onError} />
  return <HogarHub onOpen={open} />
}

function HogarHub({ onOpen }: { onOpen: (s: Section) => void }) {
  const { config, items } = useHome()
  const { items: shopping } = useShopping()
  const { profile, care } = usePet()
  const { notes } = useNotes()
  const furn = useFurnitureSummary()
  const light = useLightNow()
  const today = new Date()
  const next = config ? nextPayment(items, config, today) : null
  const pending = shopping.filter((i) => !i.done)
  const due = care.filter((c) => c.last).map((c) => ({ c, days: daysUntil(nextDue(c, today), today) })).sort((a, b) => a.days - b.days)
  const late = due.filter((d) => d.days <= 0)
  const { items: papers } = usePapers()
  const { items: upkeep } = useUpkeep()
  const upDue = (area: 'casa' | 'coche') =>
    upkeep
      .filter((u) => u.area === area && u.last)
      .map((u) => ({ u, days: daysUntil(nextDue(u, today), today) }))
      .sort((a, b) => a.days - b.days)
  const casaDue = upDue('casa')
  const cocheDue = upDue('coche')
  const { items: subs } = useSubs()
  const activeSubs = subs.filter((s) => s.active)
  const subsMonth = activeSubs.reduce((t, s) => t + monthlyCost(s.price, s.period), 0)
  const nextSub = activeSubs.map((s) => ({ s, d: daysTo(nextRenewal(s.from, s.period, today), today) })).sort((a, b) => a.d - b.d)[0]
  const expiring = papers.filter((p) => ['soon', 'urgent', 'expired'].includes(expiryLevel(paperDays(p)))).sort((a, b) => (a.expires ?? '').localeCompare(b.expires ?? ''))

  return (
    <div className="space-y-5">
      <ChoresSummary onOpen={() => onOpen('reto')} />
      <section>
        <AreaTitle>La casa</AreaTitle>
        <div className="grid grid-cols-2 gap-3">
          <Tile emoji="🏗️" title="MEROE" onClick={() => onOpen('meroe')} wide>
            {!config ? (
              'Plan de pagos, hipoteca, ahorro y muebles de la cooperativa'
            ) : next ? (
              <>
                Próximo pago: <b className="tabular text-ink">{eur(next.amount)}</b> el {next.date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                <span className="block">Plan de pagos · Hipoteca · ¿Llegamos? · Muebles</span>
              </>
            ) : (
              'Plan de pagos · Hipoteca · ¿Llegamos? · Muebles'
            )}
          </Tile>
          <Tile emoji="🛋️" title="Muebles y deco" onClick={() => onOpen('muebles')} muted={furn.total === 0}>
            {furn.total === 0 ? 'Por habitaciones, opciones de cualquier tienda y avisos si bajan de precio' : `${furn.open} por comprar${furn.chosen ? ` · ${furn.chosen} elegidas` : ''}`}
            {furn.drops > 0 && <span className="block font-bold text-emerald-700">📉 {furn.drops} {furn.drops === 1 ? 'ha bajado' : 'han bajado'} de precio</span>}
          </Tile>
          <Tile emoji="⚡" title="Luz y gas" onClick={() => onOpen('luz')} muted={!light}>
            {light?.price != null ? (
              <>
                {light.level === 'green' ? '🟢' : light.level === 'red' ? '🔴' : '🟡'} Ahora <b className="tabular text-ink">{kwh(light.price)}</b>
                <span className="block">{light.green ? `Barata: ${blockText(light.green)}` : 'Hoy ya no hay horas baratas'}</span>
              </>
            ) : (
              'Precio de la luz por horas, aviso cuando esté barata y el gas regulado'
            )}
          </Tile>
          <Tile emoji="🛒" title="Compra" onClick={() => onOpen('compra')} muted={pending.length === 0}>
            {pending.length === 0 ? (
              'Nada apuntado'
            ) : (
              <>
                <b className="text-ink">{pending.length}</b> {pending.length === 1 ? 'cosa' : 'cosas'}
                <span className="block truncate">{pending.slice(0, 3).map((i) => i.name).join(' · ')}</span>
              </>
            )}
          </Tile>
          <Tile emoji="🧾" title="Garantías y documentos" onClick={() => onOpen('papeles')} muted={papers.length === 0}>
            {expiring.length > 0 ? (
              <b className="text-rose-600">{expiring.length === 1 ? `Caduca pronto: ${expiring[0].title}` : `${expiring.length} caducan pronto`}</b>
            ) : papers.length === 0 ? (
              'Tickets, DNI, seguros… y aviso antes de que caduquen'
            ) : (
              `${papers.length} guardados · todo al día`
            )}
          </Tile>
          <Tile emoji="📝" title="Notas" onClick={() => onOpen('notas')} muted={notes.length === 0}>
            {notes.length === 0 ? 'Wifi, tallas, teléfonos…' : <span className="block truncate">{notes.slice(0, 3).map((n) => n.title).join(' · ')}</span>}
          </Tile>
        </div>
      </section>
      <section>
        <AreaTitle>Los de casa</AreaTitle>
        <div className="grid grid-cols-2 gap-3">
          <Tile emoji="🐱" title={profile?.name || 'La gata'} onClick={() => onOpen('gata')} muted={!profile && care.length === 0}>
            {late.length > 0 ? (
              <b className="text-rose-600">{late.length === 1 ? `Toca: ${late[0].c.title}` : `${late.length} cuidados pendientes`}</b>
            ) : due[0] ? (
              <>
                Próximo: <b className="text-ink">{due[0].c.title}</b>
                <span className="block">{due[0].days === 1 ? 'mañana' : `en ${due[0].days} días`}</span>
              </>
            ) : care.length > 0 ? (
              'Apunta cuándo fue la última vez de cada cuidado'
            ) : (
              'Vacunas, desparasitar, peso, veterinario…'
            )}
          </Tile>
          <Tile emoji="🧰" title="Mantenimiento" onClick={() => onOpen('mantenimiento')} muted={!upkeep.some((u) => u.area === 'casa')}>
            {casaDue[0] && casaDue[0].days <= 0 ? (
              <b className="text-rose-600">Toca: {casaDue[0].u.title}</b>
            ) : casaDue[0] ? (
              <>
                Próximo: <b className="text-ink">{casaDue[0].u.title}</b>
                <span className="block">{casaDue[0].days === 1 ? 'mañana' : casaDue[0].days < 60 ? `en ${casaDue[0].days} días` : `en ${Math.round(casaDue[0].days / 30.4)} meses`}</span>
              </>
            ) : (
              'Caldera, filtros, detector de humo… cada cuánto toca'
            )}
          </Tile>
          <Tile emoji="🚗" title="El coche" onClick={() => onOpen('coche')} muted={!upkeep.some((u) => u.area === 'coche') && !papers.some((p) => p.kind === 'coche')}>
            {cocheDue[0] && cocheDue[0].days <= 7 ? <b className={cocheDue[0].days <= 0 ? 'text-rose-600' : 'text-ink'}>{cocheDue[0].days <= 0 ? `Toca: ${cocheDue[0].u.title}` : `${cocheDue[0].u.title} en ${cocheDue[0].days} días`}</b> : 'ITV, seguro, aceite, ruedas…'}
          </Tile>
          <Tile emoji="💳" title="Suscripciones" onClick={() => onOpen('suscripciones')} muted={activeSubs.length === 0}>
            {activeSubs.length === 0 ? (
              'Netflix, gimnasio, móvil… cuánto suman'
            ) : (
              <>
                <b className="tabular text-ink">{eur(Math.round(subsMonth))}</b> al mes
                {nextSub && <span className="block truncate">{nextSub.s.name}: {nextSub.d === 0 ? 'hoy' : nextSub.d === 1 ? 'mañana' : `en ${nextSub.d} días`}</span>}
              </>
            )}
          </Tile>
        </div>
      </section>
    </div>
  )
}
