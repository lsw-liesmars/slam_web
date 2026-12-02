import { useState } from 'react'

const minPointSize = 1
const maxPointSize = 5

export function PointSizeControl({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  const [draft, setDraft] = useState<{ text: string; size: number } | null>(null)
  const activeDraft = draft?.size === value ? draft : null
  return (
    <div className="point-size">
      <span>点大小</span>
      <input type="range" aria-label="调整点大小" min={minPointSize} max={maxPointSize} step="0.1"
        value={value} onChange={(event) => { setDraft(null); onChange(event.currentTarget.valueAsNumber) }} />
      <input className="compact-control" type="number" aria-label="点大小数值"
        min={minPointSize} max={maxPointSize} step="0.1" value={activeDraft?.text ?? value}
        onChange={(event) => {
          const { value: text, valueAsNumber } = event.currentTarget
          const valid = valueAsNumber >= minPointSize && valueAsNumber <= maxPointSize
          setDraft({ text, size: valid ? valueAsNumber : value })
          if (valid) onChange(valueAsNumber)
        }}
        onBlur={(event) => {
          const next = event.currentTarget.valueAsNumber
          if (activeDraft && Number.isFinite(next)) {
            onChange(Math.round(Math.min(maxPointSize, Math.max(minPointSize, next)) * 10) / 10)
          }
          setDraft(null)
        }}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
    </div>
  )
}
