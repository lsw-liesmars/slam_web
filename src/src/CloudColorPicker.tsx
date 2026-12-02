import { useRef, useState } from 'react'
import { ColorPalette, isHex } from './ColorPalette'
import { defaultHeightLimits, heightPalette, type HeightLimits } from './cloudRenderData'

export type CloudColor = { mode: 'height' | 'solid'; heights: HeightLimits; solid: string }

const heightStorageKey = 'mrdr-z-height'
const heightRamp = `linear-gradient(90deg, ${heightPalette.join(', ')})`
export const defaultCloudColor: CloudColor = { mode: 'height', heights: defaultHeightLimits, solid: '#6bb5fa' }

export function initialCloudColor(): CloudColor {
  let heights = defaultHeightLimits
  try {
    const value = JSON.parse(localStorage.getItem(heightStorageKey) ?? 'null')
    if (Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)
      && value[0] < value[1] && Number.isFinite(value[1] - value[0])) {
      heights = [value[0], value[1]]
    }
  } catch {
    // The default range also works when browser storage is unavailable.
  }
  return { ...defaultCloudColor, heights }
}

export function CloudColorPicker({ value, onChange, saveHeightLimits = true }: {
  value: CloudColor; onChange: (next: CloudColor) => void; saveHeightLimits?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState(value.mode)
  const [solid, setSolid] = useState(value.solid)
  const [heights, setHeights] = useState<[string, string]>([String(value.heights[0]), String(value.heights[1])])
  const [error, setError] = useState('')

  function open() {
    setMode(value.mode)
    setSolid(value.solid)
    setHeights([String(value.heights[0]), String(value.heights[1])])
    setError('')
    dialog.current?.showModal()
  }

  function apply(event: React.FormEvent) {
    event.preventDefault()
    if (mode === 'solid') {
      const color = solid.trim().toLowerCase()
      if (!isHex(color)) {
        setError('请输入 6 位十六进制颜色，例如 #6bb5fa。')
        return
      }
      onChange({ ...value, mode, solid: color })
    } else {
      const [low, high] = heights.map((entry) => entry.trim() ? Number(entry) : NaN)
      if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(high - low) || low >= high) {
        setError('请输入有效的 Z 高度范围，最小值要小于最大值。')
        return
      }
      const limits: HeightLimits = [low, high]
      onChange({ ...value, mode, heights: limits })
      if (saveHeightLimits) {
        try {
          localStorage.setItem(heightStorageKey, JSON.stringify(limits))
        } catch {
          // Keep the selected range in memory.
        }
      }
    }
    dialog.current?.close()
  }

  return (
    <>
      <button className="button quiet color-button" type="button" onClick={open}>
        <span className="color-sample" style={{
          background: value.mode === 'solid' ? value.solid : heightRamp,
        }} aria-hidden="true" />
        点云颜色
      </button>
      <dialog className="settings-dialog panel" ref={dialog} aria-label="点云颜色">
        <form onSubmit={apply}>
          <header className="dialog-header">
            <h2>点云颜色</h2>
            <button className="button quiet icon-button" type="button" aria-label="关闭调色盘" onClick={() => dialog.current?.close()}>×</button>
          </header>
          <div className="color-modes" role="group" aria-label="配色方式">
            <button className="button quiet" type="button" aria-pressed={mode === 'height'} onClick={() => { setError(''); setMode('height') }}>
              Z 高度
            </button>
            <button className="button quiet" type="button" aria-pressed={mode === 'solid'} onClick={() => { setError(''); setMode('solid') }}>
              固定颜色
            </button>
          </div>
          {mode === 'height' ? (
            <div>
              <section className="height-legend" aria-label="Z 高度色带">
                <div className="height-legend-heading">Z 高度 <span>m</span></div>
                <div className="height-ramp" style={{ background: heightRamp }} />
                <div className="height-labels">
                  <span>≤ {heights[0] || '—'}</span>
                  <span>≥ {heights[1] || '—'}</span>
                </div>
              </section>
              <div className="height-fields">
                {['最小值（m）', '最大值（m）'].map((label, index) => (
                  <label key={label}>
                    {label}
                    <input className="compact-control" type="number" step="any" value={heights[index]}
                      onChange={(event) => {
                        const entry = event.currentTarget.value
                        setHeights((current) => index === 0 ? [entry, current[1]] : [current[0], entry])
                      }} />
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <ColorPalette value={solid} fallback={value.solid}
              onChange={(next) => { setSolid(next); setError('') }} />
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <footer className="dialog-actions">
            <button className="button quiet" type="button" onClick={() => dialog.current?.close()}>取消</button>
            <button className="button primary" type="submit">应用</button>
          </footer>
        </form>
      </dialog>
    </>
  )
}
