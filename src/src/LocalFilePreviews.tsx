import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { CloudViewport, type CloudLayer, type PathLayer } from './CloudViewport'
import type { FilePreviewResult } from './filePreviewWorker'
import { defaultTrajectoryStyle } from './trajectory'
import { createMapOverlay, useMapWindow, type MapOverlay, type WindowBounds } from './useMapWindow'

type Preview = { id: number; files: File[]; initialOverlay: MapOverlay }
type Adjustment = 'move' | 'resize'
type WindowDrag = {
  mode: Adjustment
  id: number
  x: number
  y: number
  bounds: WindowBounds
  onSummary: boolean
  moved: boolean
}
const number = new Intl.NumberFormat('zh-CN')
const summaryDragThreshold = 5

function previewCount(result: Exclude<FilePreviewResult, { kind: 'error' }>) {
  return result.kind === 'cloud'
    ? `点云 ${number.format(result.cloud.storedPoints)} 点`
    : `轨迹 ${number.format(result.trajectory.positions.length / 3)} 个位姿`
}

function FilePreviewPanel({ files, initialOverlay, onClose }: Preview & { onClose: () => void }) {
  const { style, raise, move, resize } = useMapWindow(initialOverlay)
  const panel = useRef<HTMLElement>(null)
  const drag = useRef<WindowDrag | null>(null)
  const suppressSummaryClick = useRef(false)
  const [bev, setBev] = useState(false)
  const [grid, setGrid] = useState(true)
  const [results, setResults] = useState<FilePreviewResult[] | null>(null)
  const title = files.map(({ name }) => name).join('、')

  useEffect(() => {
    let worker: Worker | undefined
    const fail = () => {
      worker?.terminate()
      setResults(files.map(({ name }) => ({ kind: 'error', name, message: '无法读取文件，请重试' })))
    }
    try {
      worker = new Worker(new URL('./filePreviewWorker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<FilePreviewResult[]>) => {
        setResults(data)
        worker?.terminate()
      }
      worker.onerror = fail
      worker.onmessageerror = fail
      worker.postMessage(files)
    } catch {
      fail()
    }
    return () => worker?.terminate()
  }, [files])

  const { clouds, paths } = useMemo(() => {
    const clouds: CloudLayer[] = []
    const paths: PathLayer[] = []
    results?.forEach((result, index) => {
      const topic = String(index)
      if (result.kind === 'cloud') clouds.push({
        topic, cloud: result.cloud, visiblePoints: result.cloud.positions.length / 3, solidColor: null, pointSize: 1,
      })
      if (result.kind === 'path') paths.push({ topic, trajectory: result.trajectory, style: defaultTrajectoryStyle })
    })
    return { clouds, paths }
  }, [results])
  const hasData = clouds.length > 0 || paths.length > 0

  function startDrag(event: PointerEvent<HTMLElement>, mode: Adjustment, summary?: HTMLElement) {
    const bounds = panel.current?.getBoundingClientRect()
    if (!bounds || event.button !== 0 || drag.current) return
    drag.current = {
      mode, id: event.pointerId, x: event.clientX, y: event.clientY, bounds,
      onSummary: Boolean(summary), moved: false,
    }
    const handle = summary ?? event.currentTarget
    handle.setPointerCapture(event.pointerId)
  }

  function startFooterDrag(event: PointerEvent<HTMLElement>) {
    const target = event.target as HTMLElement
    if (target.closest('button, input, label')) return
    const summary = target.closest('summary')
    if (summary && event.button === 0 && !drag.current) suppressSummaryClick.current = false
    startDrag(event, 'move', summary ?? undefined)
  }

  function dragWindow(event: PointerEvent<HTMLElement>) {
    const start = drag.current
    if (start?.id !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (start.onSummary && !start.moved) {
      if (Math.hypot(dx, dy) < summaryDragThreshold) return
      start.moved = true
      suppressSummaryClick.current = true
    }
    const adjust = start.mode === 'move' ? move : resize
    adjust(start.bounds, dx, dy)
  }

  function finishDrag(event: PointerEvent<HTMLElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null
  }

  function adjustWithKey(event: KeyboardEvent<HTMLButtonElement>, mode: Adjustment) {
    const dx = event.key === 'ArrowLeft' ? -24 : event.key === 'ArrowRight' ? 24 : 0
    const dy = event.key === 'ArrowUp' ? -24 : event.key === 'ArrowDown' ? 24 : 0
    const bounds = panel.current?.getBoundingClientRect()
    if (!bounds || (!dx && !dy)) return
    event.preventDefault()
    const adjust = mode === 'move' ? move : resize
    adjust(bounds, dx, dy)
  }

  return (
    <section ref={panel} className="panel map-card map-overlay file-preview" style={style}
      data-docked="false" aria-label={`本地文件预览 ${title}`}
      onPointerDownCapture={raise} onFocusCapture={raise} onPointerMove={dragWindow}
      onPointerUp={finishDrag} onPointerCancel={finishDrag} onLostPointerCapture={finishDrag}>
      <header className="file-preview-header" onPointerDown={(event) => {
        if (!(event.target as HTMLElement).closest('button, label')) startDrag(event, 'move')
      }}>
        <h2 title={title}>{title}</h2>
        <div className="map-actions">
          <button type="button" className="button quiet icon-button map-grip" aria-label="移动文件预览"
            title="拖动浮窗，或用方向键移动"
            onPointerDown={(event) => startDrag(event, 'move')} onKeyDown={(event) => adjustWithKey(event, 'move')}>
            <span aria-hidden="true">⠿</span>
          </button>
          <button type="button" className="button quiet" aria-pressed={bev} disabled={!hasData}
            title="切换俯视图" onClick={() => setBev((value) => !value)}>BEV</button>
          <button type="button" className="button quiet" aria-pressed={grid} disabled={!hasData}
            onClick={() => setGrid((value) => !value)}>网格</button>
          <button type="button" className="button quiet icon-button" aria-label="关闭文件预览"
            title="关闭文件预览" onClick={onClose}>×</button>
        </div>
      </header>
      {hasData ? (
        <CloudViewport clouds={clouds} paths={paths} bev={bev} gridVisible={grid} waitingText="" />
      ) : (
        <div className="viewport empty-viewport">
          <div role="status">{results ? '没有可预览的数据' : '正在读取文件…'}</div>
        </div>
      )}
      <footer className="file-preview-footer" onPointerDown={startFooterDrag}>
        {results && (
          <ul className="file-preview-list" aria-label="文件读取结果">
            {results.map((result, index) => (
              <li key={index} title={files.length > 1 ? result.name : undefined}>
                {result.kind === 'error' ? (
                  <span className="preview-file-error" role="alert"
                    aria-label={`${result.name}，${result.message}`}>{result.message}</span>
                ) : (
                  <details>
                    <summary onClick={(event) => {
                      if (event.detail > 0 && suppressSummaryClick.current) event.preventDefault()
                    }}>{previewCount(result)}</summary>
                    <input className="compact-control preview-folder-path" type="text" spellCheck={false}
                      aria-label={`${result.name} 的文件夹路径`} placeholder="粘贴文件夹路径"
                      defaultValue={files[index].webkitRelativePath?.split('/').slice(0, -1).join('/')} />
                  </details>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className="resize-strip">
          <button className="resize-handle" type="button" aria-label="调整文件预览大小"
            title="拖动或用方向键调整宽高"
            onPointerDown={(event) => startDrag(event, 'resize')} onKeyDown={(event) => adjustWithKey(event, 'resize')} />
        </div>
      </footer>
    </section>
  )
}

function isFileDrag(event: DragEvent) {
  return event.dataTransfer?.types.includes('Files')
}

export function LocalFilePreviews() {
  const [previews, setPreviews] = useState<Preview[]>([])
  const [over, setOver] = useState(false)
  const nextId = useRef(0)

  useEffect(() => {
    let depth = 0
    function reset() {
      depth = 0
      setOver(false)
    }
    function enter(event: DragEvent) {
      if (!isFileDrag(event)) return
      event.preventDefault()
      depth++
      setOver(true)
    }
    function leave(event: DragEvent) {
      if (!isFileDrag(event)) return
      if (--depth <= 0 || event.target === document || event.target === document.documentElement) reset()
    }
    function allowDrop(event: DragEvent) {
      if (!isFileDrag(event)) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
      setOver(true)
    }
    function drop(event: DragEvent) {
      const files = Array.from(event.dataTransfer?.files ?? [])
      if (!files.length && !isFileDrag(event)) return
      event.preventDefault()
      reset()
      if (!files.length) return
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
        <FilePreviewPanel key={preview.id} {...preview}
          onClose={() => setPreviews((current) => current.filter(({ id }) => id !== preview.id))} />
      ))}
      {over && (
        <div className="file-drop-overlay" aria-hidden="true">
          <div>松开以预览 .pcd 点云或 .txt 轨迹</div>
        </div>
      )}
    </>
  )
}
