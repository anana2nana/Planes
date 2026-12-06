import { useMemo, useState } from 'react'
import { saveRoutine, saveTrainingPlan, saveWorkout } from '../../hooks/useFitness'
import { useLayer } from '../../hooks/useLayer'
import { DAY_SHORT, GROUPS, WEEK_ORDER } from '../../lib/fitness'
import { CHATGPT_PROMPT, buildImport, extractJson, type ImportResult } from '../../lib/importWorkouts'
import { DEFAULT_PLAN, type TrainingPlan } from '../../lib/training'
import type { Athlete as PersonId } from '../../lib/fitness'
import { BottomSheet } from '../BottomSheet'
import { CloseIcon } from '../Icons'
import { ExercisePicker } from './ExercisePicker'

const dateFmt = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
const parse = (s: string) => {
  const [y, m, d] = s.split('-').map(Number)
  return new Date(y, m - 1, d)
}
const card = 'rounded-3xl bg-surface p-4 shadow-[0_4px_16px_-6px_rgba(42,34,51,0.08)]'
const daysText = (days: number[]) => (days.length ? WEEK_ORDER.filter((d) => days.includes(d)).map((d) => DAY_SHORT[d]).join(' · ') : 'Sin día fijo')

/** Importar rutinas e historial (de ChatGPT u otra app): pegar, revisar y guardar. */
export function ImportView({ me, plan, onClose, onError }: { me: PersonId; plan: TrainingPlan | null; onClose: () => void; onError: (m: string) => void }) {
  const close = useLayer('import', onClose)
  const [text, setText] = useState('')
  const [data, setData] = useState<unknown>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [rename, setRename] = useState<Record<string, string>>({})
  const [choosing, setChoosing] = useState<string | null>(null)
  const [usePlan, setUsePlan] = useState(true)
  const [copied, setCopied] = useState(false)

  const result = useMemo((): ImportResult | null => {
    if (!data) return null
    try {
      return buildImport(data, me, rename)
    } catch (e) {
      return null
    }
  }, [data, me, rename])

  const review = () => {
    try {
      const d = extractJson(text)
      const r = buildImport(d, me)
      if (!r.routines.length && !r.workouts.length) throw new Error('No he encontrado ninguna rutina ni ningún entreno en el texto.')
      setData(d)
      setProblem(null)
    } catch (e) {
      setProblem((e as Error).message)
    }
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CHATGPT_PROMPT)
      setCopied(true)
    } catch {
      onError('No se pudo copiar: mantén pulsado el texto y cópialo a mano')
    }
  }
  const save = () => {
    if (!result) return
    for (const r of result.routines) saveRoutine(r, onError)
    for (const w of result.workouts) saveWorkout(w, onError)
    if (usePlan && result.plan) {
      const base = plan ?? DEFAULT_PLAN
      saveTrainingPlan(me, { ...base, days: result.plan.days.length ? result.plan.days : base.days, goal: result.plan.goal ?? base.goal, rotation: result.plan.rotation.length ? result.plan.rotation : base.rotation }, onError)
    }
    onError(`📥 Importado: ${result.routines.length} ${result.routines.length === 1 ? 'rutina' : 'rutinas'} y ${result.workouts.length} ${result.workouts.length === 1 ? 'entreno' : 'entrenos'}`)
    close()
  }

  const first = result?.workouts[0]?.date
  const last = result?.workouts[result.workouts.length - 1]?.date
  const unknownLeft = result?.unknown.filter((n) => !rename[n]) ?? []
  const renamed = Object.entries(rename)

  return (
    <div className="fixed inset-0 z-[45] overflow-y-auto bg-cream animate-fade-in" role="dialog" aria-label="Importar entrenos">
      <div className="pt-safe sticky top-0 z-10 flex items-center gap-2 bg-cream/90 px-3 pb-2 backdrop-blur-xl">
        <button onClick={close} aria-label="Cerrar" className="grid size-10 place-items-center rounded-full bg-surface shadow-sm">
          <CloseIcon className="size-4" />
        </button>
        <h2 className="min-w-0 flex-1 truncate text-lg font-extrabold">📥 Importar rutina e historial</h2>
      </div>

      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-40 pt-1">
        {!result ? (
          <>
            <section className={`${card} space-y-3 text-sm`}>
              <p>
                <b>1.</b> Copia estas instrucciones y pégalas en <b>la conversación de ChatGPT</b> donde tienes tu rutina.
              </p>
              <button onClick={copy} className={`w-full rounded-2xl py-3 font-bold ${copied ? 'bg-emerald-50 text-emerald-700' : 'bg-ink text-cream'}`}>
                {copied ? '✓ Copiadas: ahora pégalas en ChatGPT' : '📋 Copiar instrucciones para ChatGPT'}
              </button>
              <details className="text-xs text-muted">
                <summary className="cursor-pointer font-semibold">Ver las instrucciones</summary>
                <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-stone-50 p-2 text-[11px]">{CHATGPT_PROMPT}</pre>
              </details>
              <p>
                <b>2.</b> ChatGPT te devolverá un texto que empieza por <code>{'{'}</code>. Cópialo entero (en ChatGPT, botón «Copiar» del recuadro) y pégalo aquí:
              </p>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={7}
                placeholder="Pega aquí lo que te ha dado ChatGPT"
                aria-label="Texto para importar"
                className="w-full rounded-xl border border-stone-200 bg-surface px-3 py-2 font-mono text-xs outline-none focus:border-both"
              />
              {problem && <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700">{problem}</p>}
              <button onClick={review} disabled={!text.trim()} className="w-full rounded-2xl bg-ink py-3 font-bold text-cream disabled:opacity-30">
                Revisar antes de importar
              </button>
            </section>
            <p className="px-1 text-xs text-muted">Nada se guarda hasta que lo revises y pulses «Importar». Si importas lo mismo otra vez, se actualiza en vez de duplicarse.</p>
          </>
        ) : (
          <>
            <section className={card}>
              <h3 className="font-extrabold">
                🗂️ {result.routines.length} {result.routines.length === 1 ? 'rutina' : 'rutinas'}
              </h3>
              <ul className="mt-2 space-y-2">
                {result.routines.map((r) => (
                  <li key={r.id} className="rounded-2xl bg-stone-50 p-2.5 text-sm">
                    <span className="block font-bold">{r.name}</span>
                    <span className="block text-xs text-muted">
                      {daysText(r.days)} · {r.exercises.length} ejercicios{r.rest ? ` · descanso ${r.rest} s` : ''}
                    </span>
                    <span className="mt-1 block text-xs text-muted">
                      {r.exercises.map((e) => `${GROUPS[e.group].emoji} ${e.name}${e.group === 'cardio' ? (e.minutes ? ` ${e.minutes} min` : '') : ` ${e.sets}×${e.reps}${e.timed ? ' s' : ''}`}`).join(' · ')}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section className={card}>
              <h3 className="font-extrabold">
                💪 {result.workouts.length} {result.workouts.length === 1 ? 'entreno' : 'entrenos'} del historial
              </h3>
              {first && (
                <p className="mt-0.5 text-sm text-muted">
                  {first === last ? `El ${dateFmt.format(parse(first))}` : `Del ${dateFmt.format(parse(first))} al ${dateFmt.format(parse(last!))}`} ·{' '}
                  {result.workouts.reduce((a, w) => a + w.entries.reduce((b, e) => b + e.sets.length, 0), 0)} series
                </p>
              )}
              <p className="mt-1 text-xs text-muted">Con ellos salen solos «la última vez», tus récords, las gráficas y la racha.</p>
            </section>

            {result.plan && (
              <label className={`${card} flex items-start gap-3`}>
                <input type="checkbox" checked={usePlan} onChange={(e) => setUsePlan(e.target.checked)} className="mt-0.5 size-5 accent-[var(--color-both)]" />
                <span className="text-sm">
                  <b className="block">📅 Usar también su plan</b>
                  <span className="text-muted">
                    {result.plan.days.length ? daysText(result.plan.days) : 'Sin días'}
                    {result.plan.goal ? ` · ${result.plan.goal} por semana` : ''}
                    {result.plan.rotation.length ? ' · alternando sus rutinas' : ''}
                  </span>
                </span>
              </label>
            )}

            {(unknownLeft.length > 0 || renamed.length > 0) && (
              <section className={`${card} space-y-2`}>
                <h3 className="font-extrabold">🔎 Ejercicios que no conozco</h3>
                <p className="text-xs text-muted">Si eliges su equivalente de la base, tendrán fotos, vídeos y se juntarán con lo que ya hayáis hecho. Si no, se guardan con su nombre tal cual.</p>
                <ul className="space-y-1.5">
                  {[...unknownLeft, ...renamed.map(([n]) => n)].map((n) => (
                    <li key={n} className="flex items-center gap-2 rounded-2xl bg-stone-50 p-2.5 text-sm">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold">{n}</span>
                        {rename[n] && <span className="block truncate text-xs text-emerald-700">→ {rename[n]}</span>}
                      </span>
                      {rename[n] ? (
                        <button
                          onClick={() => {
                            const { [n]: _, ...rest } = rename
                            setRename(rest)
                          }}
                          className="shrink-0 text-xs font-bold text-muted"
                        >
                          Deshacer
                        </button>
                      ) : (
                        <button onClick={() => setChoosing(n)} className="shrink-0 rounded-full bg-ink px-3 py-1.5 text-xs font-bold text-cream">
                          Elegir
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {result.warnings.length > 0 && (
              <section className="rounded-3xl bg-amber-50 p-4 text-sm text-amber-800">
                {result.warnings.map((w) => (
                  <p key={w}>⚠️ {w}</p>
                ))}
              </section>
            )}

            <button onClick={() => setData(null)} className="mx-auto block text-sm font-bold text-muted">
              ← Pegar otro texto
            </button>
          </>
        )}
      </main>

      {result && (
        <div className="pb-safe fixed inset-x-0 bottom-0 bg-gradient-to-t from-cream via-cream to-transparent px-4 pt-6">
          <button onClick={save} className="mx-auto mb-3 flex h-13 w-full max-w-2xl items-center justify-center rounded-2xl bg-ink font-bold text-cream">
            Importar
          </button>
        </div>
      )}

      {choosing && (
        <BottomSheet open onClose={() => setChoosing(null)} title={`Equivalente de «${choosing}»`}>
          <ExercisePicker
            me={me}
            onError={onError}
            swapFor={choosing}
            onPick={(ex) => {
              setRename({ ...rename, [choosing]: ex.name })
              setChoosing(null)
            }}
          />
        </BottomSheet>
      )}
    </div>
  )
}
