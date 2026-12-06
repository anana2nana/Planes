// «🎲 Planes / 🏋️ Entrenos» de bbs. Lo usan la app sola (en su cabecera) y la baldosa de Nitakitos.
import { useState } from 'react'

export type BbsTab = 'planes' | 'entrenos'

export function useBbsTab(): [BbsTab, (t: BbsTab) => void, (t: BbsTab) => void] {
  const [tab, setTabState] = useState<BbsTab>(() => {
    try {
      return localStorage.getItem('bbs.tab') === 'entrenos' ? 'entrenos' : 'planes'
    } catch {
      return 'planes'
    }
  })
  const setTab = (t: BbsTab) => {
    setTabState(t)
    window.scrollTo({ top: 0 })
    try {
      localStorage.setItem('bbs.tab', t)
    } catch {
      /* sin almacenamiento: da igual */
    }
  }
  return [tab, setTab, setTabState]
}

export function BbsTabSwitch({ tab, onChange, className = '' }: { tab: BbsTab; onChange: (t: BbsTab) => void; className?: string }) {
  return (
    <div className={`grid grid-cols-2 gap-1 rounded-2xl bg-stone-100 p-1 ${className}`} role="tablist" aria-label="Apartado">
      {(
        [
          ['planes', '🎲 Planes'],
          ['entrenos', '🏋️ Entrenos'],
        ] as const
      ).map(([id, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} onClick={() => onChange(id)} className={`h-10 rounded-xl text-sm font-bold transition ${tab === id ? 'bg-surface text-ink shadow-sm' : 'text-muted'}`}>
          {label}
        </button>
      ))}
    </div>
  )
}
