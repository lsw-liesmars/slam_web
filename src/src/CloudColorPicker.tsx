import { useRef, useState } from 'react'
import { ColorPalette, isHex } from './ColorPalette'
import { defaultHeightLimits, heightPalette, type HeightLimits } from './cloudRenderData'
import type { PointShape } from './CloudViewport'

export type CloudColor = { mode: 'height' | 'solid'; heights: HeightLimits; solid: string }

const heightStorageKey = 'mrdr-z-height'
const heightRamp = `linear-gradient(90deg, ${heightPalette.join(', ')})`
const pointShapeOptions = [['square', '正方形'], ['circle', '圆形']] as const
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

export function CloudColorPicker({ value, onChange, pointShape, onPointShapeChange, saveHeightLimits = true }: {
  value: CloudColor
  onChange: (next: CloudColor) => void
  pointShape: PointShape | null
  onPointShapeChange: (next: PointShape) => void
  saveHeightLimits?: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const colorEdited = useRef(false)
  const [mode, setMode] = useState(value.mode)
  const [solid, setSolid] = useState(value.solid)
  const [heights, setHeights] = useState<[string, string]>([String(value.heights[0]), String(value.heights[1])])
  const [shape, setShape] = useState(pointShape)
  const [error, setError] = useState('')

  function selectMode(next: CloudColor['mode']) {
    colorEdited.current = true
    setMode(next)
    setError('')
  }

  function open() {
    colorEdited.current = false
    setMode(value.mode)
    setSolid(value.solid)
    setHeights([String(value.heights[0]), String(value.heights[1])])
    setShape(pointShape)
    setError('')
    dialog.current?.showModal()
  }

  function applyColor() {
    if (mode === 'solid') {
      const color = solid.trim().toLowerCase()
      if (!isHex(color)) {
        setError('请输入 6 位十六进制颜色，例如 #6bb5fa。')
        return false
      }
      onChange({ ...value, mode, solid: color })
    } else {
      const [low, high] = heights.map((entry) => entry.trim() ? Number(entry) : NaN)
      if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(high - low) || low >= high) {
        setError('请输入有效的 Z 高度范围，最小值要小于最大值。')
        return false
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
    return true
  }

  function apply(event: React.FormEvent) {
    event.preventDefault()
    const shapeChanged = shape !== null && shape !== pointShape
    // A shape-only batch edit keeps each cloud's color.
    if ((colorEdited.current || !shapeChanged) && !applyColor()) return
    if (shapeChanged) onPointShapeChange(shape)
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
        <form onSubmit={apply} noValidate>
          <header className="dialog-header">
            <h2>点云颜色</h2>
            <button className="button quiet icon-button" type="button" aria-label="关闭调色盘" onClick={() => dialog.current?.close()}>×</button>
          </header>
          <div className="cloud-color-section">
            <label className="cloud-color-mode">
              <input type="radio" name="cloud-color-mode" checked={mode === 'solid'} onChange={() => selectMode('solid')} />
              固定颜色
            </label>
            <ColorPalette value={solid} fallback={value.solid}
              onChange={(next) => { setSolid(next); selectMode('solid') }} />
          </div>
          <div className="cloud-color-section">
            <label className="cloud-color-mode">
              <input type="radio" name="cloud-color-mode" checked={mode === 'height'} onChange={() => selectMode('height')} />
              Z 高度
            </label>
            <section className="height-legend" aria-label="Z 高度色带">
              <div className="height-ramp" style={{ background: heightRamp }} />
              <div className="height-labels">
                <span>≤ {heights[0] || '—'} m</span>
                <span>≥ {heights[1] || '—'} m</span>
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
                      selectMode('height')
                    }} />
                </label>
              ))}
            </div>
          </div>
          <div className="cloud-color-section cloud-shape-options" role="group" aria-label="点云形状">
            <span aria-hidden="true">点云形状</span>
            {pointShapeOptions.map(([option, label]) => (
              <label className="cloud-color-mode" key={option}>
                <input type="radio" name="cloud-point-shape" checked={shape === option} onChange={() => setShape(option)} />
                {label}
              </label>
            ))}
          </div>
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
