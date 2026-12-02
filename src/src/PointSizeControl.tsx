import { useState } from 'react'

const minPointSize = 1

export function PointSizeControl({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  const [draft, setDraft] = useState<{ text: string; size: number } | null>(null)
  const [sliderMax, setSliderMax] = useState(10)
  const activeDraft = draft?.size === value ? draft : null
  const rangeMax = Math.max(sliderMax, Math.ceil(value))
  return (
    <div className="point-size">
      <span>点大小</span>
      <input type="range" aria-label="调整点大小" min={minPointSize} max={rangeMax} step="0.1"
        value={value} onChange={(event) => {
          setDraft(null)
          setSliderMax(rangeMax)
          onChange(event.currentTarget.valueAsNumber)
        }} />
      <input className="compact-control" type="number" aria-label="点大小数值"
        min={minPointSize} step="0.1" value={activeDraft?.text ?? value}
        onChange={(event) => {
          const { value: text, valueAsNumber } = event.currentTarget
          const valid = Number.isFinite(valueAsNumber) && valueAsNumber >= minPointSize
          setDraft({ text, size: valid ? valueAsNumber : value })
          if (valid) onChange(valueAsNumber)
        }}
        onBlur={(event) => {
          const next = event.currentTarget.valueAsNumber
          if (activeDraft && Number.isFinite(next)) {
            onChange(Number(Math.max(minPointSize, next).toFixed(1)))
          }
          setDraft(null)
        }}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
    </div>
  )
}
