import { useEffect, useMemo, useState } from 'react'
import { collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, setDoc, where, type Timestamp } from 'firebase/firestore'
import { db } from '../lib/firebase'
import { SESSION_TEXT, type ActivityDay, type ActivitySession, type SessionType } from '../lib/activity'
import type { PersonId } from '../lib/types'

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v: unknown) => (typeof v === 'string' ? v : null)

export interface BridgeState {
  connected: boolean
  lastSync: Date | null
  loading: boolean
}

/** Pasos, sueño, pulso y entrenos del reloj (los trae la app puente). Solo los tuyos. */
export function useActivity(me: PersonId) {
  const [days, setDays] = useState<ActivityDay[]>([])
  const [sessions, setSessions] = useState<ActivitySession[]>([])
  const [bridge, setBridge] = useState<BridgeState>({ connected: false, lastSync: null, loading: true })
  const qDays = useMemo(() => query(collection(db, 'activityDays'), where('owner', '==', me)), [me])
  const qSessions = useMemo(() => query(collection(db, 'activitySessions'), where('owner', '==', me)), [me])

  useEffect(
    () =>
      onSnapshot(qDays, (snap) =>
        setDays(
          snap.docs
            .map((d) => {
              const x = d.data()
              return {
                date: str(x.date) ?? '1970-01-01',
                steps: num(x.steps),
                km: num(x.km),
                sleepMin: num(x.sleepMin),
                sleepStart: str(x.sleepStart),
                sleepEnd: str(x.sleepEnd),
                restingHr: num(x.restingHr),
              }
            })
            .sort((a, b) => a.date.localeCompare(b.date)),
        ),
      ),
    [qDays],
  )
  useEffect(
    () =>
      onSnapshot(qSessions, (snap) =>
        setSessions(
          snap.docs
            .map((d) => {
              const x = d.data()
              return {
                id: str(x.id) ?? d.id,
                docId: d.id,
                date: str(x.date) ?? '1970-01-01',
                start: str(x.start) ?? '',
                minutes: num(x.minutes) ?? 0,
                type: (typeof x.type === 'string' && x.type in SESSION_TEXT ? x.type : 'other') as SessionType,
                title: str(x.title),
                km: num(x.km),
                kcal: num(x.kcal),
              }
            })
            .sort((a, b) => b.start.localeCompare(a.start)),
        ),
      ),
    [qSessions],
  )
  useEffect(
    () =>
      onSnapshot(
        doc(db, 'bridgeTokens', me),
        (snap) => {
          const at = snap.get('lastSync') as Timestamp | undefined
          setBridge({ connected: snap.exists(), lastSync: at?.toDate?.() ?? null, loading: false })
        },
        () => setBridge({ connected: false, lastSync: null, loading: false }),
      ),
    [me],
  )
  return { days, sessions: sessions as (ActivitySession & { docId: string })[], bridge }
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** Crea un token nuevo (el anterior deja de valer) y guarda solo su huella. Devuelve el token. */
export async function newBridgeToken(me: PersonId): Promise<string> {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  await setDoc(doc(db, 'bridgeTokens', me), { hash, createdAt: serverTimestamp() }, { merge: true })
  return token
}

export const disconnectBridge = (me: PersonId) => deleteDoc(doc(db, 'bridgeTokens', me))
export const deleteActivitySession = (docId: string) => deleteDoc(doc(db, 'activitySessions', docId))

export const INGEST_URL = `https://europe-west1-${import.meta.env.VITE_FIREBASE_PROJECT_ID}.cloudfunctions.net/healthIngest`
export const BRIDGE_PACKAGE = 'es.nitakitos.puente'
export const BRIDGE_APK = '/puente/nitakitos-puente.apk'

/** Enlace que abre la app puente (con Chrome en Android) ya configurada. */
export const bridgeSetupLink = (person: PersonId, token: string) =>
  `intent://setup?u=${encodeURIComponent(INGEST_URL)}&p=${person}&t=${token}#Intent;scheme=nitakitos-puente;package=${BRIDGE_PACKAGE};end`
export const bridgeOpenLink = `intent://open#Intent;scheme=nitakitos-puente;package=${BRIDGE_PACKAGE};end`
