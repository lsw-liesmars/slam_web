import { useRef, useState } from 'react'
import { defaultHeightLimits, heightPalette, type HeightLimits } from './cloudRenderData'

export type CloudColor = { mode: 'height' | 'solid'; heights: HeightLimits; solid: string }

const heightStorageKey = 'mrdr-z-height'
const swatches = [
  ['#a7d5ff', '#9be8ba', '#ffed98', '#ffcf9d', '#ffaaa7', '#ecc1fc', '#fffdf5', '#bcc5d1'],
  ['#6bb5fa', '#63d99d', '#ffe05b', '#ffac65', '#fa777f', '#d58fea', '#e4e0d5', '#8793a5'],
  ['#2a89ea', '#23bf84', '#efc337', '#fc8639', '#ee485e', '#b45ed5', '#bfb8a8', '#5c6677'],
  ['#245ab0', '#339869', '#c99b20', '#c95224', '#b72f55', '#8645ab', '#877d70', '#394355'],
  ['#203a79', '#1e694c', '#856510', '#8d381e', '#7a2144', '#553279', '#544941', '#1a202d'],
].flat()
const isHex = (value: string) => /^#[0-9a-f]{6}$/i.test(value)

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
  return { mode: 'height', heights, solid: '#6bb5fa' }
}

export function CloudColorPicker({ value, onChange }: { value: CloudColor; onChange: (next: CloudColor) => void }) {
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
      try {
        localStorage.setItem(heightStorageKey, JSON.stringify(limits))
      } catch {
        // Keep the selected range in memory.
      }
    }
    dialog.current?.close()
  }

  return (
    <>
      <button className="button quiet color-button" type="button" onClick={open}>
        <span className="color-sample" style={{
          background: value.mode === 'solid' ? value.solid : `linear-gradient(90deg, ${heightPalette.join(', ')})`,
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
          ) : (
            <>
              <div className="color-palette" role="group" aria-label="预设颜色">
                {swatches.map((color) => (
                  <button className="swatch" key={color} type="button" aria-label={color} title={color}
                    style={{ backgroundColor: color }} aria-pressed={solid.toLowerCase() === color}
                    onClick={() => { setSolid(color); setError('') }} />
                ))}
              </div>
              <div className="custom-color">
                <label className="custom-color-label">
                  <input type="color" value={isHex(solid) ? solid : value.solid}
                    onChange={(event) => { setSolid(event.currentTarget.value); setError('') }} />
                  自定义
                </label>
                <input className="compact-control hex-input" aria-label="十六进制颜色" type="text"
                  value={solid} onChange={(event) => setSolid(event.currentTarget.value)}
                  autoComplete="off" spellCheck={false} maxLength={7} />
              </div>
            </>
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
