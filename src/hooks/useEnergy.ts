// Luz (PVPC) y gas (TUR): precios que guarda el servidor en rates/ y preferencias en config/energy.
import { doc, onSnapshot, setDoc } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { useEffect, useState } from 'react'
import { db, functions } from '../lib/firebase'
import type { GasPeriod, GasTariff, HourPrice } from '../lib/energy'
import type { PersonId } from '../lib/types'

export interface EnergyAlerts {
  green: boolean
  tomorrow: boolean
  gas: boolean
}
export interface EnergyConfig {
  alerts: Record<PersonId, EnergyAlerts>
  gasTariff: GasTariff
  /** Consumo de gas al año (kWh), para calcular lo que sale al mes. */
  gasKwh: number | null
}

const parseHours = (v: unknown): HourPrice[] | null =>
  Array.isArray(v) ? v.filter((x) => x && typeof x.h === 'number' && typeof x.p === 'number').map((x) => ({ h: x.h, p: x.p })) : null

/** Los precios de un día (null mientras carga o si aún no están). */
export function usePvpc(date: string) {
  const [state, setState] = useState<{ date: string; hours: HourPrice[] | null; loading: boolean }>({ date, hours: null, loading: true })
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'rates', `pvpc-${date}`),
        (d) => setState({ date, hours: parseHours(d.get('hours')), loading: false }),
        () => setState({ date, hours: null, loading: false }),
      ),
    [date],
  )
  return state.date === date ? state : { date, hours: null, loading: true }
}

export function useGas() {
  const [history, setHistory] = useState<GasPeriod[] | null>(null)
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'rates', 'gas'),
        (d) => {
          const h = d.get('history')
          setHistory(Array.isArray(h) ? [...(h as GasPeriod[])].sort((a, b) => b.from.localeCompare(a.from)) : [])
        },
        () => setHistory([]),
      ),
    [],
  )
  return history
}

const one = (v: Partial<EnergyAlerts> | undefined): EnergyAlerts => ({ green: v?.green === true, tomorrow: v?.tomorrow === true, gas: v?.gas !== false })
export function useEnergyConfig(): EnergyConfig {
  const [cfg, setCfg] = useState<EnergyConfig>({ alerts: { nita: one(undefined), kitos: one(undefined) }, gasTariff: 'TUR1', gasKwh: null })
  useEffect(
    () =>
      onSnapshot(doc(db, 'config', 'energy'), (d) => {
        const x = d.data() ?? {}
        setCfg({
          alerts: { nita: one(x.alerts?.nita), kitos: one(x.alerts?.kitos) },
          gasTariff: x.gasTariff === 'TUR2' || x.gasTariff === 'TUR3' ? x.gasTariff : 'TUR1',
          gasKwh: typeof x.gasKwh === 'number' && x.gasKwh > 0 ? x.gasKwh : null,
        })
      }),
    [],
  )
  return cfg
}

export function saveEnergyConfig(patch: Record<string, unknown>, onError: (m: string) => void) {
  setDoc(doc(db, 'config', 'energy'), patch, { merge: true }).catch((e: Error) => onError(e.message))
}
export const setMyAlert = (me: PersonId, key: keyof EnergyAlerts, value: boolean, onError: (m: string) => void) => saveEnergyConfig({ alerts: { [me]: { [key]: value } } }, onError)

/** Pide al servidor que baje ya los precios (luz de hoy y mañana, y el gas del BOE). */
export const refreshEnergy = () => httpsCallable<void, { light: boolean; gas: boolean; checkedDays: number }>(functions, 'energyNow', { timeout: 300_000 })()
