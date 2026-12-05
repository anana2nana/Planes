import { useEffect, useMemo, useRef, useState } from 'react'
import { collection, deleteDoc, doc, getDoc, onSnapshot, query, serverTimestamp, setDoc, where } from 'firebase/firestore'
import { db } from '../../lib/firebase'
import { compressImage } from '../../lib/image'
import { ymd } from '../../lib/fitness'
import type { PersonId } from '../../lib/types'
import { useLayer } from '../../hooks/useLayer'
import { BottomSheet } from '../BottomSheet'
import { CloseIcon, TrashIcon } from '../Icons'

// Fotos de progreso: privadas de cada uno (las reglas solo dejan leer las tuyas). La miniatura va en
// `progressPhotos` y la foto grande aparte en `progressPhotoFull/{id}` (se carga solo al abrirla).

export type Pose = 'frente' | 'lado' | 'espalda'
const POSES: { id: Pose; label: string }[] = [
  { id: 'frente', label: 'De frente' },
  { id: 'lado', label: 'De lado' },
  { id: 'espalda', label: 'De espaldas' },
]
export interface ProgressPhoto {
  id: string
  owner: PersonId
  date: string
  pose: Pose
  note: string
  thumb: string
}

const photos = collection(db, 'progressPhotos')
const full = collection(db, 'progressPhotoFull')
const longFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
const shortFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' })
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const card = 'rounded-3xl bg-surface p-4 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]'

function useProgressPhotos(me: PersonId) {
  const [list, setList] = useState<ProgressPhoto[]>([])
  useEffect(
    () =>
      onSnapshot(query(photos, where('owner', '==', me)), (snap) =>
        setList(
          snap.docs
            .map((d) => {
              const x = d.data()
              return {
                id: d.id,
                owner: x.owner === 'kitos' ? 'kitos' : 'nita',
                date: typeof x.date === 'string' ? x.date : '1970-01-01',
                pose: x.pose === 'lado' || x.pose === 'espalda' ? x.pose : 'frente',
                note: typeof x.note === 'string' ? x.note : '',
                thumb: typeof x.thumb === 'string' ? x.thumb : '',
              } as ProgressPhoto
            })
            .sort((a, b) => b.date.localeCompare(a.date)),
        ),
      ),
    [me],
  )
  return list
}

function useFullPhoto(p: ProgressPhoto | null) {
  const [src, setSrc] = useState<string | null>(null)
  const id = p?.id ?? null
  useEffect(() => {
    setSrc(null)
    if (!id) return
    let alive = true
    getDoc(doc(full, id))
      .then((d) => alive && setSrc(typeof d.data()?.data === 'string' ? d.data()!.data : null))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [id])
  return src ?? p?.thumb ?? null
}

/** Fotos de progreso (solo tuyas): añadir, ver y comparar la primera con la última. */
export function ProgressPhotos({ me, onError }: { me: PersonId; onError: (m: string) => void }) {
  const list = useProgressPhotos(me)
  const input = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState<{ file: File; preview: string } | null>(null)
  const [open, setOpen] = useState<ProgressPhoto | null>(null)
  const [compare, setCompare] = useState(false)
  const poses = POSES.filter((p) => list.filter((x) => x.pose === p.id).length >= 2)

  return (
    <section className="space-y-2">
      <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-muted">Fotos de progreso</h2>
      <div className={card}>
        {list.length === 0 ? (
          <p className="text-sm text-muted">Una foto cada pocas semanas (misma luz, mismo sitio) y verás cambios que el peso no cuenta. 🔒 Solo las ves tú.</p>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {list.slice(0, 9).map((p) => (
              <button key={p.id} onClick={() => setOpen(p)} className="relative overflow-hidden rounded-2xl bg-stone-100" aria-label={`Foto ${POSES.find((x) => x.id === p.pose)!.label.toLowerCase()} del ${longFmt.format(parse(p.date))}`}>
                <img src={p.thumb} alt="" className="aspect-[3/4] w-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent px-1.5 pb-1 pt-4 text-left text-[10px] font-bold text-white">{shortFmt.format(parse(p.date))}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mt-3 flex gap-2">
          <button onClick={() => input.current?.click()} className="h-11 flex-1 rounded-2xl bg-stone-100 text-sm font-bold">
            📷 Añadir foto
          </button>
          {poses.length > 0 && (
            <button onClick={() => setCompare(true)} className="h-11 flex-1 rounded-2xl bg-ink text-sm font-bold text-cream">
              ↔️ Antes y ahora
            </button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) setAdding({ file: f, preview: URL.createObjectURL(f) })
          }}
        />
      </div>
      {adding && (
        <AddSheet
          me={me}
          file={adding.file}
          preview={adding.preview}
          onClose={() => {
            URL.revokeObjectURL(adding.preview)
            setAdding(null)
          }}
          onError={onError}
        />
      )}
      {open && <Viewer photo={open} onClose={() => setOpen(null)} onError={onError} />}
      {compare && <Compare list={list} poses={poses.map((p) => p.id)} onClose={() => setCompare(false)} />}
    </section>
  )
}

function AddSheet({ me, file, preview, onClose, onError }: { me: PersonId; file: File; preview: string; onClose: () => void; onError: (m: string) => void }) {
  const [date, setDate] = useState(ymd(new Date()))
  const [pose, setPose] = useState<Pose>('frente')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    try {
      const [big, small] = await Promise.all([compressImage(file, 1400), compressImage(file, 360)])
      const ref = doc(photos)
      // Sin esperar al servidor (funciona sin conexión).
      setDoc(doc(full, ref.id), { owner: me, data: big.dataUrl }).catch((e: Error) => onError(e.message))
      setDoc(ref, { owner: me, date, pose, note: note.trim(), thumb: small.dataUrl, createdAt: serverTimestamp() }).catch((e: Error) => onError(e.message))
      onError('📷 Foto guardada (solo la ves tú)')
      onClose()
    } catch (e) {
      onError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <BottomSheet
      open
      onClose={onClose}
      title="Foto de progreso"
      footer={
        <button onClick={save} disabled={busy} className="h-13 w-full rounded-2xl bg-ink font-bold text-cream disabled:opacity-40">
          {busy ? 'Guardando…' : 'Guardar foto'}
        </button>
      }
    >
      <div className="space-y-4">
        <img src={preview} alt="" className="mx-auto max-h-64 rounded-2xl object-contain" />
        <div className="flex gap-1.5">
          {POSES.map((p) => (
            <button key={p.id} aria-pressed={pose === p.id} onClick={() => setPose(p.id)} className={`flex-1 rounded-full py-2 text-sm font-bold ${pose === p.id ? 'bg-ink text-cream' : 'bg-stone-100'}`}>
              {p.label}
            </button>
          ))}
        </div>
        <input type="date" value={date} max={ymd(new Date())} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Fecha" className="h-11 w-full rounded-xl border border-stone-200 bg-surface px-3 font-semibold" />
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={120} placeholder="Nota (opcional): por la mañana, tras 3 meses…" aria-label="Nota" className="h-11 w-full rounded-xl border border-stone-200 bg-surface px-3 outline-none focus:border-both" />
        <p className="text-xs text-muted">🔒 Solo la ves tú. Ni la otra persona ni el resto de la app pueden verla.</p>
      </div>
    </BottomSheet>
  )
}

function Viewer({ photo, onClose, onError }: { photo: ProgressPhoto; onClose: () => void; onError: (m: string) => void }) {
  const close = useLayer('progressPhoto', onClose)
  const src = useFullPhoto(photo)
  const [confirm, setConfirm] = useState(false)
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white animate-fade-in" role="dialog" aria-label="Foto de progreso">
      <div className="pt-safe flex items-center gap-2 px-3 pb-2">
        <button onClick={close} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full bg-white/15">
          <CloseIcon className="size-4" />
        </button>
        <div className="min-w-0 flex-1">
          <p className="font-bold">{longFmt.format(parse(photo.date))}</p>
          <p className="truncate text-xs opacity-70">
            {POSES.find((p) => p.id === photo.pose)!.label}
            {photo.note && ` · ${photo.note}`}
          </p>
        </div>
        {confirm ? (
          <button
            onClick={() => {
              deleteDoc(doc(full, photo.id)).catch(() => {})
              deleteDoc(doc(photos, photo.id)).catch((e: Error) => onError(e.message))
              close()
            }}
            className="rounded-full bg-rose-600 px-3 py-2 text-sm font-bold"
          >
            ¿Borrarla?
          </button>
        ) : (
          <button onClick={() => setConfirm(true)} aria-label="Borrar foto" className="grid size-10 place-items-center rounded-full bg-white/15">
            <TrashIcon className="size-4" />
          </button>
        )}
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">{src && <img src={src} alt="" className="max-h-full max-w-full rounded-xl object-contain" />}</div>
    </div>
  )
}

/** La primera y la última foto de una postura, una al lado de la otra (o cualquier par que elijas). */
function Compare({ list, poses, onClose }: { list: ProgressPhoto[]; poses: Pose[]; onClose: () => void }) {
  const close = useLayer('progressCompare', onClose)
  const [pose, setPose] = useState<Pose>(poses[0])
  const same = useMemo(() => list.filter((p) => p.pose === pose).sort((a, b) => a.date.localeCompare(b.date)), [list, pose])
  const [a, setA] = useState(0)
  const [b, setB] = useState(same.length - 1)
  useEffect(() => {
    setA(0)
    setB(same.length - 1)
  }, [same.length, pose])
  const before = same[Math.min(a, same.length - 1)] ?? null
  const after = same[Math.min(b, same.length - 1)] ?? null
  const srcA = useFullPhoto(before)
  const srcB = useFullPhoto(after)
  const days = before && after ? Math.round((parse(after.date).getTime() - parse(before.date).getTime()) / 86_400_000) : 0
  const pick = (value: number, set: (n: number) => void, label: string) => (
    <select value={value} onChange={(e) => set(Number(e.target.value))} aria-label={label} className="w-full rounded-lg bg-white/15 px-2 py-1.5 text-sm font-bold text-white">
      {same.map((p, i) => (
        <option key={p.id} value={i} className="text-ink">
          {shortFmt.format(parse(p.date))}
        </option>
      ))}
    </select>
  )
  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white animate-fade-in" role="dialog" aria-label="Antes y ahora">
      <div className="pt-safe flex items-center gap-2 px-3 pb-2">
        <button onClick={close} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full bg-white/15">
          <CloseIcon className="size-4" />
        </button>
        <p className="flex-1 font-bold">↔️ Antes y ahora{days > 0 && <span className="font-semibold opacity-70"> · {days < 60 ? `${days} días` : `${Math.round(days / 30)} meses`}</span>}</p>
      </div>
      {poses.length > 1 && (
        <div className="flex gap-1.5 px-3 pb-2">
          {POSES.filter((p) => poses.includes(p.id)).map((p) => (
            <button key={p.id} aria-pressed={pose === p.id} onClick={() => setPose(p.id)} className={`flex-1 rounded-full py-1.5 text-sm font-bold ${pose === p.id ? 'bg-white text-black' : 'bg-white/15'}`}>
              {p.label}
            </button>
          ))}
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-1.5 px-1.5">
        {[
          { src: srcA, sel: pick(a, setA, 'Antes'), label: 'Antes' },
          { src: srcB, sel: pick(b, setB, 'Ahora'), label: 'Ahora' },
        ].map((x) => (
          <div key={x.label} className="flex min-h-0 flex-col gap-1.5">
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-xl bg-white/5">{x.src && <img src={x.src} alt={x.label} className="max-h-full max-w-full object-contain" />}</div>
            <div className="pb-safe pb-2">
              <p className="mb-1 text-xs font-bold uppercase tracking-wider opacity-70">{x.label}</p>
              {x.sel}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
