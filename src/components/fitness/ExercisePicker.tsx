// Base de ejercicios: buscar, filtrar por músculo y máquina, favoritos, ficha con fotos,
// ejercicios vuestros y «cambiar por uno parecido». Se usa para elegir (rutinas, entrenos) y para mirar.
import { useEffect, useMemo, useRef, useState } from 'react'
import { deleteCustomExercise, saveCustomExercise, toggleFavExercise, useExercises } from '../../hooks/useFitness'
import { useLayer } from '../../hooks/useLayer'
import { EQUIPMENT, EQUIPMENT_ORDER, MUSCLES, exerciseFacts, findExercise, photoOf, searchExercises, similarExercises, type Equipment, type Exercise, type Measure } from '../../lib/exercises'
import { GROUPS, GROUP_ORDER, type MuscleGroup } from '../../lib/fitness'
import { squarePhoto } from '../../lib/image'
import type { Athlete as PersonId } from '../../lib/fitness'
import { BottomSheet } from '../BottomSheet'
import { ChevronIcon, CloseIcon, PlusIcon, TrashIcon } from '../Icons'

type Props = {
  me: PersonId
  onError: (m: string) => void
  /** Elegir: tocar un ejercicio lo añade. Sin esto, solo se mira (biblioteca). */
  onPick?: (e: Exercise) => void
  /** Cambiar este por otro: arriba salen los parecidos. */
  swapFor?: string
  exclude?: string[]
  initialGroup?: MuscleGroup
}

export function ExercisePicker({ me, onError, onPick, swapFor, exclude = [], initialGroup }: Props) {
  const { exercises, custom, favs } = useExercises(me)
  const [q, setQ] = useState('')
  const [group, setGroup] = useState<MuscleGroup | null>(swapFor ? null : (initialGroup ?? null))
  const [equipment, setEquipment] = useState<Equipment | null>(null)
  const [onlyFavs, setOnlyFavs] = useState(false)
  const [detail, setDetail] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [limit, setLimit] = useState(40)
  const taken = useMemo(() => new Set(exclude.map((e) => e.toLowerCase())), [exclude])

  const current = swapFor ? (exercises.find((e) => e.name.toLowerCase() === swapFor.toLowerCase()) ?? exercises.find((e) => e.aliases?.some((a) => a.toLowerCase() === swapFor.toLowerCase())) ?? null) : null
  const similar = useMemo(() => (current ? similarExercises(exercises, current) : []), [exercises, current])
  const list = useMemo(() => searchExercises(exercises, { q, group, equipment, only: onlyFavs ? favs : null }), [exercises, q, group, equipment, onlyFavs, favs])
  useEffect(() => setLimit(40), [q, group, equipment, onlyFavs])
  const opened = detail ? exercises.find((e) => e.id === detail) : null

  const pick = (e: Exercise) => (onPick ? onPick(e) : setDetail(e.id))
  const row = (e: Exercise) => <Row key={e.id} e={e} fav={favs.includes(e.id)} taken={taken.has(e.name.toLowerCase())} onPick={() => pick(e)} onInfo={() => setDetail(e.id)} picking={!!onPick} />

  return (
    <div className="space-y-3">
      {current && similar.length > 0 && !q && (
        <section>
          <h3 className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted">Parecidos a «{current.name}»</h3>
          <ul className="space-y-1.5">{similar.map(row)}</ul>
          <h3 className="mb-1 mt-4 text-xs font-bold uppercase tracking-wide text-muted">O cualquier otro</h3>
        </section>
      )}
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        type="search"
        placeholder="Buscar: prensa, glúteo, polea…"
        aria-label="Buscar ejercicio"
        className="h-11 w-full rounded-xl border border-stone-200 bg-surface px-3 font-semibold outline-none focus:border-both"
      />
      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1" role="group" aria-label="Grupo muscular">
        <Chip on={onlyFavs} onClick={() => setOnlyFavs(!onlyFavs)}>
          ⭐ Favoritos{favs.length ? ` ${favs.length}` : ''}
        </Chip>
        {GROUP_ORDER.filter((g) => g !== 'otro').map((g) => (
          <Chip key={g} on={group === g} onClick={() => setGroup(group === g ? null : g)}>
            {GROUPS[g].emoji} {GROUPS[g].label}
          </Chip>
        ))}
        <Chip on={group === 'otro'} onClick={() => setGroup(group === 'otro' ? null : 'otro')}>
          {GROUPS.otro.emoji} {GROUPS.otro.label}
        </Chip>
      </div>
      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1" role="group" aria-label="Material">
        {EQUIPMENT_ORDER.filter((x) => exercises.some((e) => e.equipment === x && (!group || e.group === group))).map((x) => (
          <Chip key={x} small on={equipment === x} onClick={() => setEquipment(equipment === x ? null : x)}>
            {EQUIPMENT[x].label}
          </Chip>
        ))}
      </div>

      {list.length === 0 ? (
        <div className="rounded-2xl bg-stone-50 p-4 text-center text-sm text-muted">
          <p>{onlyFavs && !favs.length ? 'Aún no tienes favoritos: toca la ⓘ de un ejercicio y márcalo con ⭐.' : 'No hay ninguno así.'}</p>
          {(group || equipment || onlyFavs) && (
            <button
              type="button"
              onClick={() => {
                setGroup(null)
                setEquipment(null)
                setOnlyFavs(false)
              }}
              className="mt-2 font-bold text-ink"
            >
              Quitar filtros
            </button>
          )}
        </div>
      ) : (
        <ul className="space-y-1.5">{list.slice(0, limit).map(row)}</ul>
      )}
      {list.length > limit && (
        <button type="button" onClick={() => setLimit(limit + 60)} className="w-full rounded-xl bg-stone-100 py-2.5 text-sm font-bold text-muted">
          Ver más ({list.length - limit})
        </button>
      )}

      <button
        type="button"
        onClick={() => setCreating(true)}
        className="flex w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-stone-200 py-2.5 text-sm font-bold text-muted"
      >
        <PlusIcon className="size-4" /> {q.trim() ? `Crear «${q.trim()}»` : 'Crear un ejercicio vuestro'}
      </button>
      <p className="text-center text-[11px] text-muted">
        {exercises.length} ejercicios{custom.some((c) => !c.base) ? `, ${custom.filter((c) => !c.base).length} vuestros` : ''} · fotos de free-exercise-db (dominio público)
      </p>

      {opened && (
        <ExerciseDetail
          key={opened.id}
          ex={opened}
          all={exercises}
          me={me}
          fav={favs.includes(opened.id)}
          onError={onError}
          onClose={() => setDetail(null)}
          onOpen={setDetail}
          onPick={onPick && !taken.has(opened.name.toLowerCase()) ? () => onPick(opened) : undefined}
          pickLabel={swapFor ? 'Cambiar por este' : 'Añadir'}
        />
      )}
      {creating && <CustomExerciseForm me={me} initialName={q.trim()} initialGroup={group ?? current?.group ?? 'pierna'} onClose={() => setCreating(false)} onError={onError} />}
    </div>
  )
}

function Chip({ on, onClick, small, children }: { on: boolean; onClick: () => void; small?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`shrink-0 rounded-full font-semibold ${small ? 'px-2.5 py-1 text-xs' : 'px-3 py-1.5 text-sm'} ${on ? 'bg-ink text-cream' : 'bg-stone-100'}`}
    >
      {children}
    </button>
  )
}

export function ExerciseThumb({ e, className = 'size-12' }: { e: Pick<Exercise, 'id' | 'photo' | 'img' | 'group'>; className?: string }) {
  const src = photoOf(e)
  const [broken, setBroken] = useState(false)
  return src && !broken ? (
    <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} className={`${className} shrink-0 rounded-xl bg-white object-cover`} />
  ) : (
    <span className={`${className} grid shrink-0 place-items-center rounded-xl bg-stone-100 text-xl`} aria-hidden>
      {GROUPS[e.group].emoji}
    </span>
  )
}

function Row({ e, fav, taken, onPick, onInfo, picking }: { e: Exercise; fav: boolean; taken: boolean; onPick: () => void; onInfo: () => void; picking: boolean }) {
  return (
    <li className="flex items-center gap-1 rounded-2xl bg-surface shadow-sm ring-1 ring-stone-100">
      <button type="button" disabled={taken} onClick={onPick} className="flex min-w-0 flex-1 items-center gap-3 p-1.5 text-left active:scale-[0.99] disabled:opacity-40">
        <ExerciseThumb e={e} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold">
            {fav && <span aria-label="Favorito">⭐ </span>}
            {e.name}
          </span>
          <span className="block truncate text-[11px] text-muted">
            {e.custom ? 'Vuestro · ' : ''}
            {exerciseFacts(e)}
          </span>
        </span>
        {picking && !taken && <PlusIcon className="mr-1 size-4 shrink-0 text-muted" />}
      </button>
      <button type="button" onClick={onInfo} aria-label={`Ver ${e.name}`} className="grid size-10 shrink-0 place-items-center rounded-full text-base text-muted">
        ⓘ
      </button>
    </li>
  )
}

/** Ficha de un ejercicio: las dos fotos (inicio y final) alternando, músculos, consejo, vuestra foto y parecidos. */
function ExerciseDetail({
  ex,
  all,
  me,
  fav,
  onError,
  onClose,
  onOpen,
  onPick,
  pickLabel,
  unknown = false,
}: {
  ex: Exercise
  all: Exercise[]
  me: PersonId
  fav: boolean
  onError: (m: string) => void
  onClose: () => void
  onOpen: (id: string) => void
  onPick?: () => void
  pickLabel: string
  /** No está en la base de ejercicios (un nombre escrito a mano): solo vídeos y parecidos. */
  unknown?: boolean
}) {
  const close = useLayer('exercise', onClose)
  const [frame, setFrame] = useState<0 | 1>(0)
  const [editing, setEditing] = useState(false)
  const [note, setNote] = useState(ex.note)
  const file = useRef<HTMLInputElement>(null)
  const similar = useMemo(() => similarExercises(all, ex, 6), [all, ex])
  useEffect(() => {
    if (!ex.img || ex.photo) return
    const t = setInterval(() => setFrame((f) => (f ? 0 : 1)), 1100)
    return () => clearInterval(t)
  }, [ex.img, ex.photo])

  // Vuestra foto o nota de un ejercicio del catálogo: un documento `base-<id>`.
  const saveOverride = (patch: { photo?: string | null; note?: string }) => {
    if (ex.custom) {
      saveCustomExercise({ id: ex.id, base: null, name: ex.name, group: ex.group, equipment: ex.equipment, measure: ex.measure, photo: ex.photo, note: ex.note, by: me, ...patch }, onError)
      return
    }
    const photo = patch.photo !== undefined ? patch.photo : ex.photo
    const n = patch.note !== undefined ? patch.note : ex.note
    if (!photo && !n.trim()) deleteCustomExercise(`base-${ex.id}`).catch((e: Error) => onError(e.message))
    else saveCustomExercise({ id: `base-${ex.id}`, base: ex.id, name: ex.name, group: ex.group, equipment: ex.equipment, measure: ex.measure, photo, note: n, by: me }, onError)
  }
  // La nota se guarda sola mientras escribes (y al salir con el «atrás» del móvil, que no avisa con onBlur).
  const pending = useRef<string | null>(null)
  const saveRef = useRef(saveOverride)
  saveRef.current = saveOverride
  const flushNote = () => {
    const n = pending.current
    pending.current = null
    if (n !== null) saveRef.current({ note: n.trim() })
  }
  useEffect(() => {
    if (note === ex.note || note.trim() === ex.note.trim()) {
      pending.current = null
      return
    }
    pending.current = note
    const t = setTimeout(flushNote, 700)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note])
  useEffect(() => () => flushNote(), [])
  const onFile = async (f: File | undefined) => {
    if (!f) return
    try {
      saveOverride({ photo: await squarePhoto(f, 480) })
    } catch (e) {
      onError(`No se pudo usar la foto: ${(e as Error).message}`)
    }
  }
  const src = photoOf(ex, frame)

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto bg-cream animate-fade-in" role="dialog" aria-label={ex.name}>
      <div className="pt-safe sticky top-0 z-10 flex items-center gap-2 bg-cream/90 px-3 pb-2 backdrop-blur-xl">
        <button onClick={close} aria-label="Volver" className="grid size-10 place-items-center rounded-full bg-surface shadow-sm">
          <ChevronIcon className="size-4 rotate-180" />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-extrabold">{ex.name}</h2>
        {!unknown && <button
          onClick={() => toggleFavExercise(me, ex.id, !fav, onError)}
          aria-pressed={fav}
          aria-label={fav ? 'Quitar de favoritos' : 'Añadir a favoritos'}
          className={`grid size-10 place-items-center rounded-full text-lg shadow-sm ${fav ? 'bg-amber-100' : 'bg-surface grayscale'}`}
        >
          ⭐
        </button>}
      </div>
      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-32">
        <div className="relative overflow-hidden rounded-3xl bg-white">
          {src ? (
            <img src={src} alt={`${ex.name}${ex.img && !ex.photo ? (frame ? ' (final)' : ' (inicio)') : ''}`} className="aspect-[3/2] w-full object-contain" />
          ) : (
            <div className="grid aspect-[3/2] place-items-center text-6xl" aria-hidden>
              {GROUPS[ex.group].emoji}
            </div>
          )}
          {ex.photo && <span className="absolute left-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-bold text-white">📷 Vuestra foto</span>}
        </div>
        {ex.photo && ex.img && (
          <div className="grid grid-cols-2 gap-2">
            {[0, 1].map((f) => (
              <img key={f} src={`/ex/${ex.id}/${f}.webp`} alt={f ? 'Final del movimiento' : 'Inicio del movimiento'} className="aspect-[3/2] w-full rounded-2xl bg-white object-contain" />
            ))}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          <span className="rounded-full bg-stone-100 px-2.5 py-1">
            {GROUPS[ex.group].emoji} {GROUPS[ex.group].label}
          </span>
          <span className="rounded-full bg-stone-100 px-2.5 py-1">{EQUIPMENT[ex.equipment].label}</span>
          {ex.measure !== 'reps' && <span className="rounded-full bg-stone-100 px-2.5 py-1">{ex.measure === 'time' ? '⏱️ Por tiempo' : '🏃 Minutos y km'}</span>}
          {ex.custom && <span className="rounded-full bg-both/15 px-2.5 py-1">Vuestro</span>}
        </div>

        {!unknown && (<section className="space-y-2 rounded-3xl bg-surface p-4 text-sm">
          <h3 className="font-extrabold">🏋️ En vuestro gimnasio</h3>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onBlur={flushNote}
            rows={2}
            maxLength={500}
            placeholder="Una nota: cuál es la máquina, la altura del asiento…"
            aria-label="Nota"
            className="w-full resize-none rounded-xl border border-stone-200 bg-surface px-3 py-2 outline-none focus:border-both"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => file.current?.click()} className="rounded-xl bg-stone-100 px-3 py-2 font-bold">
              📷 {ex.photo ? 'Cambiar la foto' : 'Poner una foto de la máquina'}
            </button>
            {ex.photo && (
              <button type="button" onClick={() => saveOverride({ photo: null })} className="rounded-xl px-3 py-2 font-bold text-rose-600">
                Quitar foto
              </button>
            )}
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
        </section>)}
        {unknown && (
          <p className="rounded-2xl bg-stone-100 px-3.5 py-2.5 text-sm text-muted">Este no está en la base de ejercicios, así que no tiene dibujos. Mira los vídeos o cámbialo por uno parecido (🔁).</p>
        )}
        <a
          href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`cómo hacer ${ex.name} técnica gimnasio`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-3xl bg-rose-50 p-4 active:scale-[0.99]"
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-rose-600 text-lg text-white" aria-hidden>
            ▶
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-extrabold text-rose-700">Ver vídeos de cómo se hace</span>
            <span className="block text-xs text-rose-700/80">Se abre YouTube con la búsqueda hecha</span>
          </span>
        </a>
        {(ex.muscles.length > 0 || ex.secondary.length > 0) && (
          <section className="rounded-3xl bg-surface p-4 text-sm">
            {ex.muscles.length > 0 && (
              <p>
                <b>Trabaja:</b> {ex.muscles.map((m) => MUSCLES[m] ?? m).join(', ')}
              </p>
            )}
            {ex.secondary.length > 0 && (
              <p className="mt-1 text-muted">
                <b className="text-ink">También:</b> {ex.secondary.map((m) => (MUSCLES[m] ?? m).toLowerCase()).join(', ')}
              </p>
            )}
          </section>
        )}
        {ex.tip && (
          <section className="rounded-3xl bg-surface p-4 text-sm">
            <h3 className="mb-1 font-extrabold">💡 Cómo se hace</h3>
            <p className="leading-relaxed">{ex.tip}</p>
          </section>
        )}


        {similar.length > 0 && (
          <section>
            <h3 className="mb-1.5 font-extrabold">🔁 Parecidos</h3>
            <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4">
              {similar.map((s) => (
                <button key={s.id} onClick={() => onOpen(s.id)} className="w-28 shrink-0 text-left">
                  <ExerciseThumb e={s} className="aspect-[3/2] w-28" />
                  <span className="mt-1 line-clamp-2 block text-xs font-bold leading-tight">{s.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {ex.custom && (
          <button type="button" onClick={() => setEditing(true)} className="mx-auto block text-sm font-bold text-muted">
            ✏️ Editar este ejercicio
          </button>
        )}
      </main>

      {onPick && (
        <div className="pb-safe fixed inset-x-0 bottom-0 bg-gradient-to-t from-cream via-cream to-transparent px-4 pt-6">
          <button
            onClick={() => {
              onPick()
              close()
            }}
            className="mx-auto mb-3 flex h-13 w-full max-w-2xl items-center justify-center gap-2 rounded-2xl bg-ink font-bold text-cream"
          >
            <PlusIcon className="size-4" /> {pickLabel}
          </button>
        </div>
      )}
      {editing && <CustomExerciseForm me={me} existing={ex} onClose={() => setEditing(false)} onDeleted={close} onError={onError} />}
    </div>
  )
}

const MEASURES: [Measure, string][] = [
  ['reps', 'Series y kilos'],
  ['time', 'Por tiempo'],
  ['cardio', 'Minutos y km'],
]

/** Crear o editar un ejercicio vuestro (p. ej. una máquina concreta de Synergym). */
function CustomExerciseForm({
  me,
  existing,
  initialName = '',
  initialGroup = 'pierna',
  onClose,
  onDeleted,
  onError,
}: {
  me: PersonId
  existing?: Exercise
  initialName?: string
  initialGroup?: MuscleGroup
  onClose: () => void
  onDeleted?: () => void
  onError: (m: string) => void
}) {
  const [name, setName] = useState(existing?.name ?? initialName)
  const [group, setGroup] = useState<MuscleGroup>(existing?.group ?? initialGroup)
  const [equipment, setEquipment] = useState<Equipment>(existing?.equipment ?? (initialGroup === 'cardio' ? 'cardio' : 'maquina'))
  const [measure, setMeasure] = useState<Measure>(existing?.measure ?? (initialGroup === 'cardio' ? 'cardio' : 'reps'))
  const [photo, setPhoto] = useState<string | null>(existing?.photo ?? null)
  const [note, setNote] = useState(existing?.note ?? '')
  const [confirm, setConfirm] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const save = () => {
    if (!name.trim()) return
    saveCustomExercise({ id: existing?.id, base: null, name: name.trim(), group, equipment, measure, photo, note: note.trim(), by: me }, onError)
    onClose()
  }
  return (
    <BottomSheet
      open
      onClose={onClose}
      title={existing ? 'Editar ejercicio' : 'Ejercicio vuestro'}
      footer={
        <button onClick={save} disabled={!name.trim()} className="h-13 w-full rounded-2xl bg-ink font-bold text-cream disabled:opacity-30">
          Guardar
        </button>
      }
    >
      <div className="space-y-4">
        <input
          autoFocus={!existing}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Hip thrust en máquina…"
          aria-label="Nombre"
          maxLength={80}
          className="w-full border-0 border-b-2 border-stone-100 bg-transparent py-2 text-xl font-bold outline-none placeholder:text-stone-300 focus:border-both"
          style={{ fontSize: 20 }}
        />
        <Field label="Grupo">
          {GROUP_ORDER.map((g) => (
            <Chip
              key={g}
              on={group === g}
              onClick={() => {
                setGroup(g)
                if (g === 'cardio') {
                  setEquipment('cardio')
                  setMeasure('cardio')
                } else if (measure === 'cardio') setMeasure('reps')
              }}
            >
              {GROUPS[g].emoji} {GROUPS[g].label}
            </Chip>
          ))}
        </Field>
        <Field label="Con qué">
          {EQUIPMENT_ORDER.map((x) => (
            <Chip key={x} small on={equipment === x} onClick={() => setEquipment(x)}>
              {EQUIPMENT[x].label}
            </Chip>
          ))}
        </Field>
        <Field label="Cómo se apunta">
          {MEASURES.map(([m, label]) => (
            <Chip key={m} small on={measure === m} onClick={() => setMeasure(m)}>
              {label}
            </Chip>
          ))}
        </Field>
        <div className="flex items-center gap-3">
          {photo ? <img src={photo} alt="Foto del ejercicio" className="size-20 rounded-2xl object-cover" /> : <span className="grid size-20 place-items-center rounded-2xl bg-stone-100 text-3xl">📷</span>}
          <div className="space-y-1">
            <button type="button" onClick={() => file.current?.click()} className="rounded-xl bg-stone-100 px-3 py-2 text-sm font-bold">
              {photo ? 'Cambiar foto' : 'Hacer o elegir foto'}
            </button>
            {photo && (
              <button type="button" onClick={() => setPhoto(null)} className="block px-3 text-sm font-bold text-rose-600">
                Quitar
              </button>
            )}
          </div>
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) setPhoto(await squarePhoto(f, 480).catch(() => null))
            }}
          />
        </div>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="Nota (opcional): dónde está, cómo se ajusta…"
          aria-label="Nota"
          className="w-full resize-none rounded-xl border border-stone-200 bg-surface px-3 py-2 outline-none focus:border-both"
        />
        {existing &&
          (confirm ? (
            <div className="flex items-center gap-2 rounded-2xl bg-rose-50 p-3">
              <p className="flex-1 text-sm font-semibold text-rose-700">¿Borrarlo? (los entrenos hechos se quedan)</p>
              <button
                onClick={() => {
                  deleteCustomExercise(existing.id).catch((e: Error) => onError(e.message))
                  onClose()
                  onDeleted?.()
                }}
                className="rounded-xl bg-rose-600 px-3 py-2 text-sm font-bold text-white"
              >
                Borrar
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="mx-auto flex items-center gap-1 text-sm font-semibold text-rose-600">
              <TrashIcon className="size-4" /> Borrar ejercicio
            </button>
          ))}
      </div>
    </BottomSheet>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="mb-1.5 block text-xs font-semibold text-muted">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

/** La biblioteca a pantalla completa (desde Entrenos → Ejercicios). */
export function ExerciseLibrary({ me, onError, onClose }: { me: PersonId; onError: (m: string) => void; onClose: () => void }) {
  const close = useLayer('exerciseLibrary', onClose)
  return (
    <div className="fixed inset-0 z-[45] overflow-y-auto bg-cream animate-fade-in" role="dialog" aria-label="Ejercicios">
      <div className="pt-safe sticky top-0 z-10 flex items-center gap-2 bg-cream/90 px-3 pb-2 backdrop-blur-xl">
        <button onClick={close} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full bg-surface shadow-sm">
          <CloseIcon className="size-4" />
        </button>
        <h2 className="flex-1 text-lg font-extrabold">📚 Ejercicios</h2>
      </div>
      <main className="mx-auto max-w-2xl px-4 pb-16">
        <ExercisePicker me={me} onError={onError} />
      </main>
    </div>
  )
}

/**
 * Ficha de un ejercicio a partir de su nombre (desde una rutina o un entreno): busca en la base
 * (también por alias y en los vuestros); si no está, una ficha mínima con vídeos y parecidos.
 */
export function ExerciseInfo({ name, group, me, onError, onClose }: { name: string; group: MuscleGroup; me: PersonId; onError: (m: string) => void; onClose: () => void }) {
  const { exercises, favs } = useExercises(me)
  const found = findExercise(name, exercises)
  const [openId, setOpenId] = useState<string | null>(null)
  const ex: Exercise =
    (openId ? exercises.find((e) => e.id === openId) : null) ??
    found ?? { id: `?${name}`, name, group, equipment: group === 'cardio' ? 'cardio' : 'otro', muscles: [], secondary: [], measure: group === 'cardio' ? 'cardio' : 'reps', level: '', img: false, photo: null, note: '', custom: false }
  return <ExerciseDetail key={ex.id} ex={ex} all={exercises} me={me} fav={favs.includes(ex.id)} onError={onError} onClose={onClose} onOpen={setOpenId} pickLabel="" unknown={!found && !openId} />
}
