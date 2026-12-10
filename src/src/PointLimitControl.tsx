import { useId, useState } from 'react'
import { pointLimits } from './pointCloud'

const manualOption = '__manual__'

export function PointLimitControl({ value, onChange }: { value: number; onChange: (limit: number) => void }) {
  const [customLimit, setCustomLimit] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const errorId = useId()

  return (
    <>
      <label className="limit-control">
        点云上限
        <select className="compact-control" value={customLimit === null ? value : manualOption}
          onChange={(event) => {
            const selected = event.currentTarget.value
            setInvalid(false)
            if (selected === manualOption) {
              setCustomLimit(String(value))
            } else {
              setCustomLimit(null)
              onChange(Number(selected))
            }
          }}>
          {pointLimits.map((limit) => <option value={limit} key={limit}>{limit / 10_000} 万点</option>)}
          <option value={manualOption}>手动输入…</option>
        </select>
      </label>
      {customLimit !== null && (
        <input className="compact-control custom-point-limit" type="number" aria-label="手动输入点云上限（点）"
          min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={customLimit} autoFocus
          aria-invalid={invalid} aria-describedby={invalid ? errorId : undefined}
          onChange={(event) => { setCustomLimit(event.currentTarget.value); setInvalid(false) }}
          onBlur={(event) => {
            const limit = event.currentTarget.valueAsNumber
            if (!Number.isSafeInteger(limit) || limit < 1) {
              setInvalid(true)
              return
            }
            onChange(limit)
            setCustomLimit(String(limit))
          }}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
      )}
      {invalid && <p className="error point-limit-error" id={errorId} role="alert">点云上限请输入有效的正整数。</p>}
    </>
  )
}
