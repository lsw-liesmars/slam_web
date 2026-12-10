import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CloudColorPicker, defaultCloudColor, type CloudColor } from './CloudColorPicker'
import { CloudViewport, type CloudLayer, type PathLayer, type PointShape } from './CloudViewport'
import type { FilePreviewRequest, FilePreviewResult, FilePreviewUpdate } from './filePreviewWorker'
import { defaultPreviewPointLimit } from './pointCloud'
import { PointLimitControl } from './PointLimitControl'
import { PointSizeControl } from './PointSizeControl'
import { defaultTrajectoryStyle, type TrajectoryStyle } from './trajectory'
import { TrajectoryStylePicker } from './TrajectoryStylePicker'
import { createMapOverlay, useMapWindow, type MapOverlay, type WindowBounds } from './useMapWindow'

type Preview = { id: number; files: File[]; initialOverlay: MapOverlay }
type DropTarget = number | 'page'
type CloudStyle = { color: CloudColor; pointSize: number; pointShape: PointShape; pointLimit: number }
type Adjustment = 'move' | 'resize' | 'footer'
type PreviewDrag = {
  mode: Adjustment
  id: number
  x: number
  y: number
  bounds: WindowBounds
}
const number = new Intl.NumberFormat('zh-CN')
const defaultCloudStyle: CloudStyle = {
  color: defaultCloudColor, pointSize: 1, pointShape: 'square', pointLimit: defaultPreviewPointLimit,
}

function previewCount(result: Exclude<FilePreviewResult, { kind: 'error' }>, visiblePoints: number) {
  if (result.kind === 'path') return `轨迹 ${number.format(result.trajectory.positions.length / 3)} 个位姿`
  const original = `点云 ${number.format(result.cloud.storedPoints)} 点`
  return visiblePoints === result.cloud.storedPoints ? original : `${original} · 显示 ${number.format(visiblePoints)} 点`
}

function FilePreviewPanel({ id, files, initialOverlay, dragOver, onDock, onClose }: Preview & {
  dragOver: boolean
  onDock: () => void
  onClose: () => void
}) {
  const { overlay, style, toggle, raise, move, resize } = useMapWindow(initialOverlay)
  const floating = overlay !== null
  const windowLabel = floating ? '恢复到工作区' : '悬浮地图'
  const panel = useRef<HTMLElement>(null)
  const footer = useRef<HTMLElement>(null)
  const drag = useRef<PreviewDrag | null>(null)
  const worker = useRef<Worker | null>(null)
  const sentFiles = useRef(0)
  const [footerPercent, setFooterPercent] = useState<number>()
  const [bev, setBev] = useState(false)
  const [grid, setGrid] = useState(true)
  const [failed, setFailed] = useState(false)
  const [results, setResults] = useState<Record<number, FilePreviewResult>>({})
  const [visibility, setVisibility] = useState<Record<number, boolean>>({})
  const [cloudStyles, setCloudStyles] = useState<Record<number, CloudStyle>>({})
  const [pathStyles, setPathStyles] = useState<Record<number, TrajectoryStyle>>({})
  const title = files.map(({ name }) => name).join('、')

  useEffect(() => {
    let instance: Worker | undefined
    const fail = () => {
      instance?.terminate()
      worker.current = null
      setFailed(true)
    }
    try {
      instance = new Worker(new URL('./filePreviewWorker.ts', import.meta.url), { type: 'module' })
      worker.current = instance
      instance.onmessage = ({ data }: MessageEvent<FilePreviewUpdate[]>) => {
        setResults((previous) => {
          const next = { ...previous }
          for (const { index, result } of data) next[index] = result
          return next
        })
      }
      instance.onerror = fail
      instance.onmessageerror = fail
    } catch {
      fail()
    }
    return () => {
      instance?.terminate()
      worker.current = null
      sentFiles.current = 0
    }
  }, [])

  useEffect(() => {
    const offset = sentFiles.current
    if (!worker.current || offset === files.length) return
    try {
      worker.current.postMessage({ type: 'append', offset, files: files.slice(offset) } satisfies FilePreviewRequest)
      sentFiles.current = files.length
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [files])

  const { clouds, paths, cloudIndices, pathIndices, displayed } = useMemo(() => {
    const clouds: CloudLayer[] = []
    const paths: PathLayer[] = []
    const cloudIndices: number[] = []
    const pathIndices: number[] = []
    const displayed: Record<number, number> = {}
    for (const [topic, result] of Object.entries(results)) {
      const index = Number(topic)
      if (result.kind === 'cloud') {
        cloudIndices.push(index)
        if (visibility[index] === false) continue
        const { color, pointSize, pointShape, pointLimit } = cloudStyles[index] ?? defaultCloudStyle
        const visiblePoints = Math.min(pointLimit, result.cloud.positions.length / 3)
        displayed[index] = visiblePoints
        clouds.push({
          topic, cloud: result.cloud, visiblePoints, pointSize, pointShape,
          solidColor: color.mode === 'solid' ? color.solid : null,
        })
      }
      if (result.kind === 'path') {
        pathIndices.push(index)
        if (visibility[index] !== false) {
          paths.push({ topic, trajectory: result.trajectory, style: pathStyles[index] ?? defaultTrajectoryStyle })
        }
      }
    }
    return { clouds, paths, cloudIndices, pathIndices, displayed }
  }, [results, cloudStyles, pathStyles, visibility])
  const hasData = cloudIndices.length > 0 || pathIndices.length > 0
  const loading = !failed && files.some((_, index) => !results[index])

  function changeVisibility(index: number, visible: boolean) {
    setVisibility((current) => ({ ...current, [index]: visible }))
  }

  function changePointLimit(index: number, limit: number) {
    changeCloudStyles([index], (style) => ({ ...style, pointLimit: limit }))
    worker.current?.postMessage({ type: 'limit', index, limit } satisfies FilePreviewRequest)
  }

  function changeCloudStyles(indices: number[], change: (style: CloudStyle) => CloudStyle) {
    setCloudStyles((current) => {
      const next = { ...current }
      for (const index of indices) next[index] = change(current[index] ?? defaultCloudStyle)
      return next
    })
  }

  function changeCloudColor(indices: number[], color: CloudColor) {
    const changes = color.mode === 'solid' ? { mode: color.mode, solid: color.solid } : { mode: color.mode, heights: color.heights }
    changeCloudStyles(indices, (style) => ({ ...style, color: { ...style.color, ...changes } }))
    if (color.mode === 'height') {
      worker.current?.postMessage({ type: 'heights', indices, heights: color.heights } satisfies FilePreviewRequest)
    }
  }

  function cloudControls(indices: number[], showPointLimit = false) {
    const index = indices[0]
    const { color, pointSize, pointShape, pointLimit } = cloudStyles[index] ?? defaultCloudStyle
    const sameShape = indices.every((index) => (cloudStyles[index] ?? defaultCloudStyle).pointShape === pointShape)
    return (
      <div className="preview-style-controls">
        {showPointLimit && (
          <div className="preview-point-limit">
            <PointLimitControl value={pointLimit} onChange={(limit) => changePointLimit(index, limit)} />
          </div>
        )}
        <CloudColorPicker value={color} saveHeightLimits={false} onChange={(color) => changeCloudColor(indices, color)}
          pointShape={sameShape ? pointShape : null}
          onPointShapeChange={(pointShape) => changeCloudStyles(indices, (style) => ({ ...style, pointShape }))} />
        <PointSizeControl value={pointSize}
          onChange={(pointSize) => changeCloudStyles(indices, (style) => ({ ...style, pointSize }))} />
      </div>
    )
  }

  function pathControls(indices: number[]) {
    return (
      <TrajectoryStylePicker value={pathStyles[indices[0]] ?? defaultTrajectoryStyle} onChange={(style) => {
        setPathStyles((current) => {
          const next = { ...current }
          for (const index of indices) next[index] = style
          return next
        })
      }} />
    )
  }

  function adjustmentBounds(mode: Adjustment) {
    return (mode === 'footer' ? footer.current : panel.current)?.getBoundingClientRect()
  }

  function adjust(mode: Adjustment, bounds: WindowBounds, dx: number, dy: number) {
    if (mode === 'footer') {
      const panelHeight = panel.current?.clientHeight
      if (!panelHeight) return
      const percent = 100 * (bounds.height - dy) / panelHeight
      setFooterPercent(Math.min(70, Math.max(0, percent)))
    } else {
      const adjustWindow = mode === 'move' ? move : resize
      adjustWindow(bounds, dx, dy)
    }
  }

  function startDrag(event: PointerEvent<HTMLElement>, mode: Adjustment) {
    const bounds = adjustmentBounds(mode)
    if (!bounds || event.button !== 0 || drag.current) return
    drag.current = { mode, id: event.pointerId, x: event.clientX, y: event.clientY, bounds }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function dragPreview(event: PointerEvent<HTMLElement>) {
    const start = drag.current
    if (start?.id !== event.pointerId) return
    adjust(start.mode, start.bounds, event.clientX - start.x, event.clientY - start.y)
  }

  function finishDrag(event: PointerEvent<HTMLElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null
  }

  function adjustWithKey(event: KeyboardEvent<HTMLButtonElement>, mode: Adjustment) {
    const dx = event.key === 'ArrowLeft' ? -24 : event.key === 'ArrowRight' ? 24 : 0
    const dy = event.key === 'ArrowUp' ? -24 : event.key === 'ArrowDown' ? 24 : 0
    const bounds = adjustmentBounds(mode)
    if (!bounds || (!dy && (!dx || mode === 'footer'))) return
    event.preventDefault()
    adjust(mode, bounds, dx, dy)
  }

  function toggleWindow() {
    const bounds = panel.current?.getBoundingClientRect()
    if (!bounds) return
    if (floating) onDock()
    toggle(bounds)
  }

  return (
    <section ref={panel} className={`panel map-card file-preview${floating ? ' map-overlay' : ''}`} style={style}
      data-docked={!floating} data-file-preview-id={id} aria-label={`本地文件预览 ${title}`}
      onPointerDownCapture={raise} onFocusCapture={raise} onPointerMove={dragPreview}
      onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}>
      <header className="file-preview-header" onPointerDown={(event) => {
        if (floating && !(event.target as HTMLElement).closest('button, label')) startDrag(event, 'move')
      }}>
        <h2 title={title}>{title}</h2>
        <div className="map-actions">
          {floating && (
            <button type="button" className="button quiet icon-button map-grip" aria-label="移动文件预览"
              title="拖动浮窗，或用方向键移动"
              onPointerDown={(event) => startDrag(event, 'move')} onKeyDown={(event) => adjustWithKey(event, 'move')}>
              <span aria-hidden="true">⠿</span>
            </button>
          )}
          <button type="button" className="button quiet icon-button" aria-label={windowLabel} title={windowLabel}
            aria-pressed={floating} onClick={toggleWindow}><span aria-hidden="true">{floating ? '↙' : '↗'}</span></button>
          <button type="button" className="button quiet" aria-pressed={bev} disabled={!hasData}
            title="切换俯视图" onClick={() => setBev((value) => !value)}>BEV</button>
          <button type="button" className="button quiet" aria-pressed={grid} disabled={!hasData}
            onClick={() => setGrid((value) => !value)}>网格</button>
          <button type="button" className="button quiet icon-button" aria-label="关闭文件预览"
            title="关闭文件预览" onClick={onClose}>×</button>
        </div>
      </header>
      {hasData ? (
        <CloudViewport clouds={clouds} paths={paths} bev={bev} gridVisible={grid}
          floatingPosition={overlay} waitingText="" />
      ) : (
        <div className="viewport empty-viewport">
          <div role="status">{loading ? '正在读取文件…' : '没有可预览的数据'}</div>
        </div>
      )}
      <footer ref={footer} className="file-preview-footer"
        style={footerPercent === undefined ? undefined : { height: `${footerPercent}%`, maxHeight: 'none' }}
        onPointerDown={(event) => {
          if (floating && !(event.target as HTMLElement).closest('button, input, label, select, summary, dialog')) startDrag(event, 'move')
        }}>
        <button type="button" className="file-preview-divider" aria-label="调整文件列表高度"
          title="上下拖动，或用上下方向键调整文件列表高度"
          onPointerDown={(event) => startDrag(event, 'footer')} onKeyDown={(event) => adjustWithKey(event, 'footer')} />
        <div className="file-preview-details">
          {(cloudIndices.length > 1 || pathIndices.length > 1) && (
            <details className="preview-bulk-style">
              <summary>批量样式</summary>
              <div className="preview-style-controls">
                {cloudIndices.length > 1 && cloudControls(cloudIndices)}
                {pathIndices.length > 1 && pathControls(pathIndices)}
              </div>
            </details>
          )}
          <ul className="file-preview-list" aria-label="文件读取结果">
            {files.map(({ name }, index) => {
              const result = results[index]
              const loaded = result && result.kind !== 'error'
              const error = result?.kind === 'error' ? result.message : !result && failed ? '无法读取文件，请重试' : ''
              return (
                <li key={index} aria-label={name}>
                  <div className="preview-file-row">
                    <div className="preview-file-info">
                      {loaded ? (
                        <label className="checkbox preview-file-toggle">
                          <input type="checkbox" checked={visibility[index] !== false} aria-label={`显示 ${name}`}
                            onChange={(event) => changeVisibility(index, event.currentTarget.checked)} />
                          <span className="preview-file-name" title={name}>{name}</span>
                        </label>
                      ) : <div className="preview-file-name" title={name}>{name}</div>}
                      {error && <div className="preview-file-error" role="alert" aria-label={`${name}，${error}`}>{error}</div>}
                      {!result && !error && <div role="status">正在读取…</div>}
                      {loaded && <div className="preview-file-count">{previewCount(result, displayed[index] ?? 0)}</div>}
                    </div>
                    {result?.kind === 'cloud' && cloudControls([index], true)}
                    {result?.kind === 'path' && pathControls([index])}
                  </div>
                  {loaded && (
                    <input className="compact-control preview-note" type="text"
                      aria-label={`${name} 的备注`} placeholder="输入备注" />
                  )}
                </li>
              )
            })}
          </ul>
        </div>
        {floating && (
          <div className="resize-strip">
            <button className="resize-handle" type="button" aria-label="调整文件预览大小"
              title="拖动或用方向键调整宽高"
              onPointerDown={(event) => startDrag(event, 'resize')} onKeyDown={(event) => adjustWithKey(event, 'resize')} />
          </div>
        )}
      </footer>
      {dragOver && <div className="file-drop-overlay" aria-hidden="true"><div>松开以添加到此预览</div></div>}
    </section>
  )
}

function isFileDrag(event: DragEvent) {
  return event.dataTransfer?.types.includes('Files')
}

function dropTarget(event: DragEvent): DropTarget {
  const panel = event.target instanceof Element && event.target.closest<HTMLElement>('[data-file-preview-id]')
  return panel ? Number(panel.dataset.filePreviewId) : 'page'
}

export function LocalFilePreviews({ onDock }: { onDock: () => void }) {
  const [previews, setPreviews] = useState<Preview[]>([])
  const [over, setOver] = useState<DropTarget | null>(null)
  const nextId = useRef(0)

  useEffect(() => {
    let depth = 0
    function reset() {
      depth = 0
      setOver(null)
    }
    function enter(event: DragEvent) {
      if (!isFileDrag(event)) return
      event.preventDefault()
      depth++
      setOver(dropTarget(event))
    }
    function leave(event: DragEvent) {
      if (!isFileDrag(event)) return
      if (--depth <= 0 || event.target === document || event.target === document.documentElement) reset()
    }
    function allowDrop(event: DragEvent) {
      if (!isFileDrag(event)) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
      setOver(dropTarget(event))
    }
    function drop(event: DragEvent) {
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (!files.length && !isFileDrag(event)) return
      event.preventDefault()
      reset()
      if (!files.length) return
      const target = dropTarget(event)
      if (target !== 'page') {
        setPreviews((current) => current.map((preview) => preview.id === target
          ? { ...preview, files: [...preview.files, ...files] }
          : preview))
        return
      }
      const width = document.documentElement.clientWidth
      const initialOverlay = createMapOverlay({ left: Math.max(0, (width - 760) / 2), width, height: window.innerHeight })
      const preview = { id: nextId.current++, files, initialOverlay }
      setPreviews((current) => [...current, preview])
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', allowDrop)
    window.addEventListener('drop', drop)
    window.addEventListener('dragend', reset)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', allowDrop)
      window.removeEventListener('drop', drop)
      window.removeEventListener('dragend', reset)
      window.removeEventListener('blur', reset)
    }
  }, [])

  return (
    <>
      {previews.map((preview) => (
        <FilePreviewPanel key={preview.id} {...preview} dragOver={over === preview.id} onDock={onDock}
          onClose={() => setPreviews((current) => current.filter(({ id }) => id !== preview.id))} />
      ))}
      {over === 'page' && (
        <div className="file-drop-overlay" aria-hidden="true">
          <div>松开以预览 .pcd、.ply、.npz、.npy 点云或 .txt 轨迹</div>
        </div>
      )}
    </>
  )
}
