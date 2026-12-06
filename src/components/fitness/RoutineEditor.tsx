import { useState } from 'react'
import { deleteRoutine, saveRoutine, useExercises } from '../../hooks/useFitness'
import { DAY_SHORT, GROUPS, WEEK_ORDER, kgsText, parseKgs, type Routine, type RoutineExercise } from '../../lib/fitness'
import { findExercise, type Exercise } from '../../lib/exercises'
import type { Athlete as PersonId } from '../../lib/fitness'
import { BottomSheet } from '../BottomSheet'
import { ChevronIcon, PlusIcon, TrashIcon } from '../Icons'
import { ExerciseInfo, ExercisePicker, ExerciseThumb } from './ExercisePicker'

export type RoutineDraft = Omit<Routine, 'id'> & { id?: string }
export const emptyRoutine = (owner: PersonId): RoutineDraft => ({
  owner,
  name: '',
  days: [],
  exercises: [],
  rest: 60,
})

/** Un ejercicio recién elegido, con valores de partida según cómo se mide. */
const fromExercise = (e: Pick<Exercise, 'name' | 'group' | 'measure'>): RoutineExercise =>
  e.group === 'cardio' || e.measure === 'cardio'
    ? { name: e.name, group: 'cardio', sets: 1, reps: 1, kgs: [], minutes: 10, incline: null, timed: false }
    : { name: e.name, group: e.group, sets: 3, reps: e.measure === 'time' ? 30 : 12, kgs: [], minutes: null, incline: null, timed: e.measure === 'time' }

const RESTS = [30, 45, 60, 90, 120]

const small = 'h-9 w-12 rounded-lg border border-stone-200 bg-surface text-center font-bold outline-none focus:border-both'

/** Crear o cambiar una rutina: nombre, qué días y sus ejercicios con series × repeticiones. */
export function RoutineEditor({ draft, onClose, onError }: { draft: RoutineDraft; onClose: () => void; onError: (m: string) => void }) {
  const [d, setD] = useState(draft)
  const [picking, setPicking] = useState(draft.exercises.length === 0)
  const [confirm, setConfirm] = useState(false)
  const [swap, setSwap] = useState<number | null>(null)
  const [info, setInfo] = useState<number | null>(null)
  const { exercises } = useExercises(draft.owner)
  const dirty = JSON.stringify(d) !== JSON.stringify(draft)
  const setEx = (i: number, e: RoutineExercise) => setD({ ...d, exercises: d.exercises.map((x, j) => (j === i ? e : x)) })
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir
    if (j < 0 || j >= d.exercises.length) return
    const ex = [...d.exercises]
    ;[ex[i], ex[j]] = [ex[j], ex[i]]
    setD({ ...d, exercises: ex })
  }
  const save = () => {
    if (!d.name.trim()) return
    saveRoutine({ ...d, name: d.name.trim(), days: [...d.days].sort() }, onError)
    onClose()
  }

  return (
    <BottomSheet
      open
      onClose={onClose}
      title={draft.id ? 'Editar rutina' : 'Nueva rutina'}
      footer={
        !draft.id || dirty ? (
          <button onClick={save} disabled={!d.name.trim()} className="h-13 w-full rounded-2xl bg-ink font-bold text-cream disabled:opacity-30">
            {draft.id ? 'Guardar cambios' : 'Guardar rutina'}
          </button>
        ) : undefined
      }
    >
      <div className="space-y-5">
        <input
          autoFocus={!draft.id}
          value={d.name}
          onChange={(e) => setD({ ...d, name: e.target.value })}
          placeholder="Pecho y tríceps, Pierna…"
          aria-label="Nombre de la rutina"
          maxLength={60}
          className="w-full border-0 border-b-2 border-stone-100 bg-transparent py-2 text-xl font-bold outline-none placeholder:text-stone-300 focus:border-both"
          style={{ fontSize: 20 }}
        />

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">Qué días (opcional: así te digo «hoy toca»)</span>
          <div className="flex gap-1.5">
            {WEEK_ORDER.map((day) => {
              const on = d.days.includes(day)
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  aria-label={['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][day]}
                  onClick={() =>
                    setD({
                      ...d,
                      days: on ? d.days.filter((x) => x !== day) : [...d.days, day],
                    })
                  }
                  className={`size-10 rounded-full text-sm font-bold ${on ? 'bg-ink text-cream' : 'bg-stone-100'}`}
                >
                  {DAY_SHORT[day]}
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-muted">Descanso entre series</span>
          <div className="flex flex-wrap gap-1.5">
            {RESTS.map((r) => {
              const on = (d.rest ?? 90) === r
              return (
                <button
                  key={r}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setD({ ...d, rest: r })}
                  className={`h-9 rounded-full px-3.5 text-sm font-bold ${on ? 'bg-ink text-cream' : 'bg-stone-100'}`}
                >
                  {r < 60 ? `${r} s` : r % 60 ? `${Math.floor(r / 60)} min ${r % 60} s` : `${r / 60} min`}
                </button>
              )
            })}
          </div>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-semibold text-muted">Ejercicios</span>
          {d.exercises.map((e, i) => (
            <div key={`${e.name}-${i}`} className="rounded-2xl bg-stone-50 p-2.5">
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setInfo(i)} aria-label={`Cómo se hace ${e.name}`} className="flex min-w-0 flex-1 items-center gap-2.5 text-left active:opacity-70">
                  <ExerciseThumb e={findExercise(e.name, exercises) ?? { id: '', photo: null, img: false, group: e.group }} className="size-11" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold">{e.name}</span>
                    <span className="block text-[11px] text-muted">
                      {GROUPS[e.group].label} · <span className="font-bold text-both">Cómo se hace ›</span>
                    </span>
                  </span>
                </button>
                <span className="flex flex-col">
                  {i > 0 && (
                    <button type="button" onClick={() => move(i, -1)} aria-label="Subir" className="grid size-6 place-items-center text-muted">
                      <ChevronIcon className="size-3.5 -rotate-90" />
                    </button>
                  )}
                  {i < d.exercises.length - 1 && (
                    <button type="button" onClick={() => move(i, 1)} aria-label="Bajar" className="grid size-6 place-items-center text-muted">
                      <ChevronIcon className="size-3.5 rotate-90" />
                    </button>
                  )}
                </span>
                <button type="button" onClick={() => setSwap(i)} aria-label={`Cambiar ${e.name} por otro parecido`} className="grid size-8 place-items-center text-sm text-muted">
                  🔁
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setD({
                      ...d,
                      exercises: d.exercises.filter((_, j) => j !== i),
                    })
                  }
                  aria-label={`Quitar ${e.name}`}
                  className="grid size-8 place-items-center text-rose-600"
                >
                  <TrashIcon className="size-4" />
                </button>
              </div>
              {e.group === 'cardio' ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-8 text-xs font-semibold text-muted">
                  <label className="flex items-center gap-1">
                    <input
                      value={e.minutes ?? ''}
                      onChange={(x) => setEx(i, { ...e, minutes: Math.min(300, Number(x.target.value) || 0) || null })}
                      inputMode="numeric"
                      aria-label={`Minutos de ${e.name}`}
                      className={small}
                    />
                    min
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      value={e.incline ?? ''}
                      onChange={(x) => setEx(i, { ...e, incline: Math.min(30, Number(x.target.value.replace(',', '.')) || 0) || null })}
                      inputMode="decimal"
                      aria-label={`Inclinación de ${e.name}`}
                      placeholder="–"
                      className={small}
                    />
                    % inclinación
                  </label>
                </div>
              ) : (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-8 text-xs font-semibold text-muted">
                  <span className="flex items-center gap-1">
                    <input
                      value={e.sets || ''}
                      onChange={(x) => setEx(i, { ...e, sets: Math.min(10, Number(x.target.value) || 0) })}
                      inputMode="numeric"
                      aria-label={`Series de ${e.name}`}
                      className={small}
                    />
                    ×
                    <input
                      value={e.reps || ''}
                      onChange={(x) => setEx(i, { ...e, reps: Math.min(e.timed ? 600 : 100, Number(x.target.value) || 0) })}
                      inputMode="numeric"
                      aria-label={`${e.timed ? 'Segundos' : 'Repeticiones'} de ${e.name}`}
                      className={small}
                    />
                    {e.timed ? 'seg' : 'rep'}
                  </span>
                  <KgsInput value={e.kgs} label={e.name} onChange={(kgs) => setEx(i, { ...e, kgs })} />
                </div>
              )}
            </div>
          ))}
          {picking ? (
            <div className="rounded-2xl border-2 border-dashed border-stone-200 p-3">
              <ExercisePicker
                me={d.owner}
                onError={onError}
                initialGroup={d.exercises[d.exercises.length - 1]?.group}
                exclude={d.exercises.map((e) => e.name)}
                onPick={(ex) =>
                  setD((x) => ({
                    ...x,
                    exercises: [...x.exercises, fromExercise(ex)],
                  }))
                }
              />
              <button type="button" onClick={() => setPicking(false)} className="mt-3 w-full text-sm font-bold text-muted">
                Listo
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setPicking(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-stone-200 py-2.5 text-sm font-bold text-muted"
            >
              <PlusIcon className="size-4" /> Añadir ejercicio
            </button>
          )}
        </div>

        {draft.id &&
          (confirm ? (
            <div className="flex items-center gap-2 rounded-2xl bg-rose-50 p-3">
              <p className="flex-1 text-sm font-semibold text-rose-700">¿Borrar la rutina? (los entrenos hechos se quedan)</p>
              <button
                onClick={() => {
                  deleteRoutine(draft.id!).catch((e: Error) => onError(e.message))
                  onClose()
                }}
                className="rounded-xl bg-rose-600 px-3 py-2 text-sm font-bold text-white"
              >
                Borrar
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="mx-auto flex items-center gap-1 text-sm font-semibold text-rose-600">
              <TrashIcon className="size-4" /> Borrar rutina
            </button>
          ))}
      </div>
      {info !== null && d.exercises[info] && <ExerciseInfo name={d.exercises[info].name} group={d.exercises[info].group} me={d.owner} onError={onError} onClose={() => setInfo(null)} />}
      {swap !== null && d.exercises[swap] && (
        <BottomSheet open onClose={() => setSwap(null)} title={`Cambiar «${d.exercises[swap].name}»`}>
          <ExercisePicker
            me={d.owner}
            onError={onError}
            swapFor={d.exercises[swap].name}
            exclude={d.exercises.map((e) => e.name)}
            onPick={(ex) => {
              const old = d.exercises[swap]
              const fresh = fromExercise(ex)
              // Si se mide igual, se quedan las series, repeticiones y kilos de antes.
              setEx(swap, fresh.group === old.group || (fresh.group !== 'cardio' && old.group !== 'cardio' && !!fresh.timed === !!old.timed) ? { ...old, name: ex.name, group: fresh.group } : fresh)
              setSwap(null)
            }}
          />
        </BottomSheet>
      )}
    </BottomSheet>
  )
}

/** Kilos de cada serie, escritos como «20 / 20 / 30» (al salir del campo se ordena el texto). */
function KgsInput({ value, label, onChange }: { value: number[] | undefined; label: string; onChange: (kgs: number[]) => void }) {
  const [text, setText] = useState(kgsText(value))
  return (
    <label className="flex min-w-0 flex-1 items-center gap-1">
      <input
        value={text}
        onChange={(x) => {
          setText(x.target.value)
          onChange(parseKgs(x.target.value))
        }}
        onBlur={() => setText(kgsText(parseKgs(text)))}
        inputMode="text"
        placeholder="20 / 20 / 30"
        aria-label={`Kilos de ${label}`}
        className="h-9 w-28 min-w-0 rounded-lg border border-stone-200 bg-surface px-2 text-center font-bold text-ink outline-none placeholder:font-normal placeholder:text-stone-300 focus:border-both"
      />
      kg
    </label>
  )
}
