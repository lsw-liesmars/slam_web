import { useRef, useState } from 'react'
import { ColorPalette, isHex } from './ColorPalette'
import type { TrajectoryStyle } from './trajectory'

const minWidth = 0.5
const maxWidth = 16

export function TrajectoryStylePicker({ value, onChange }: {
  value: TrajectoryStyle; onChange: (style: TrajectoryStyle) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [color, setColor] = useState(value.color)
  const [width, setWidth] = useState(String(value.width))
  const [error, setError] = useState('')

  function open() {
    setColor(value.color)
    setWidth(String(value.width))
    setError('')
    dialog.current?.showModal()
  }

  function apply(event: React.FormEvent) {
    event.preventDefault()
    const next = color.trim().toLowerCase()
    if (!isHex(next)) {
      setError('请输入 6 位十六进制颜色，例如 #fff0d5。')
      return
    }
    onChange({ color: next, width: Number(width) })
    dialog.current?.close()
  }

  return (
    <>
      <button className="button quiet" type="button" onClick={open}>
        <span className="path-swatch" style={{ backgroundColor: value.color }} aria-hidden="true" />轨迹样式
      </button>
      <dialog className="settings-dialog panel" ref={dialog} aria-label="轨迹样式">
        <form onSubmit={apply}>
          <header className="dialog-header">
            <h2>轨迹样式</h2>
            <button className="button quiet icon-button" type="button" aria-label="关闭轨迹样式"
              onClick={() => dialog.current?.close()}>×</button>
          </header>
          <div className="trajectory-width">
            <label>轨迹线宽（px）
              <input className="compact-control" type="number" required min={minWidth} max={maxWidth} step="0.5"
                value={width} onChange={(event) => setWidth(event.currentTarget.value)} />
            </label>
            <input type="range" aria-label="调整轨迹线宽" min={minWidth} max={maxWidth} step="0.5"
              value={Number(width) >= minWidth && Number(width) <= maxWidth ? width : value.width}
              onChange={(event) => setWidth(event.currentTarget.value)} />
          </div>
          <ColorPalette value={color} fallback={value.color} onChange={(next) => { setColor(next); setError('') }} />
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
