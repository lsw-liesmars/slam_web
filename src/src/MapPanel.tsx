import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { CloudColorPicker, initialCloudColor, type CloudColor } from './CloudColorPicker'
import { CloudViewport, type CloudLayer, type CloudViewportHandle, type PathLayer } from './CloudViewport'
import type { MapSource } from './cloudWorker'
import { downloadFile } from './downloadFile'
import { defaultPointLimit, pointLimits } from './pointCloud'
import { guessTopicKind, topicPattern, type TopicKind } from './rosTopics'
import { defaultTrajectoryStyle, type TrajectoryStyle } from './trajectory'
import { TrajectoryStylePicker } from './TrajectoryStylePicker'
import { useCloudStream } from './useCloudStream'
import { overlayInset, useMapWindow } from './useMapWindow'

export type MapSize = { width?: number; height?: number }
export type TopicRow = {
  id: number
  cloudTopic: string
  pathTopic: string
  pointSize: number
  color: CloudColor
  pathStyle: TrajectoryStyle
  pathVisible: boolean
}

export function makeTopicRow(id: number): TopicRow {
  return { id, cloudTopic: '', pathTopic: '', pointSize: 1, color: initialCloudColor(), pathStyle: defaultTrajectoryStyle, pathVisible: true }
}

export const topicFields = { cloud: 'cloudTopic', path: 'pathTopic' } as const
const topicColumns = [{ kind: 'cloud', label: '点云' }, { kind: 'path', label: '轨迹' }] as const

type MapPanelProps = {
  id: number
  rows: TopicRow[]
  topics: string[]
  topicKinds: Record<string, TopicKind>
  defaultFrame: string
  url: string
  enabled: boolean
  size: MapSize | undefined
  onResize: (size: MapSize | undefined) => void
  onChangeRows: (update: (current: TopicRow[]) => TopicRow[]) => void
  onAddTopic: (topic: string, kind?: TopicKind) => void
  onRemove: () => void
}

type Bounds = Pick<DOMRect, 'width' | 'height' | 'left' | 'top'>
type Drag = Bounds & { x: number; y: number; pointer: number; initialSize: MapSize | undefined; heightOnly: boolean }
type WindowDrag = { x: number; y: number; pointer: number; bounds: Bounds }

const number = new Intl.NumberFormat('zh-CN')
const minPointSize = 1
const maxPointSize = 5
const manualOption = '__manual__'

function TopicDetails({ topic, controls, children }: { topic: string; controls: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  return (
    <section className="map-details">
      <div className="details-header">
        <button className="details-toggle" type="button" title={topic} aria-expanded={open}
          aria-controls={bodyId} onClick={() => setOpen((current) => !current)}>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span> {topic}
        </button>
        <div className="topic-settings">{controls}</div>
      </div>
      <div id={bodyId} className="details-body" hidden={!open}>{children}</div>
    </section>
  )
}

function PointSizeControl({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="point-size">
      <span>点大小</span>
      <input type="range" aria-label="调整点大小" min={minPointSize} max={maxPointSize} step="0.1"
          value={value} onChange={(event) => { setDraft(null); onChange(event.currentTarget.valueAsNumber) }} />
      <input className="compact-control" type="number" aria-label="点大小数值"
          min={minPointSize} max={maxPointSize} step="0.1" value={draft ?? value}
          onChange={(event) => {
            const { value, valueAsNumber } = event.currentTarget
            setDraft(value)
            if (valueAsNumber >= minPointSize && valueAsNumber <= maxPointSize) onChange(valueAsNumber)
          }}
          onBlur={(event) => {
            const next = event.currentTarget.valueAsNumber
            if (Number.isFinite(next)) {
              onChange(Math.round(Math.min(maxPointSize, Math.max(minPointSize, next)) * 10) / 10)
            }
            setDraft(null)
          }}
          onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
    </div>
  )
}

export function MapPanel({
  id, rows, topics, topicKinds, defaultFrame, url, enabled, size, onResize, onChangeRows, onAddTopic, onRemove,
}: MapPanelProps) {
  const mapWindow = useMapWindow()
  const { overlay, setOverlay } = mapWindow
  const floating = overlay !== null
  const [pointLimit, setPointLimit] = useState(defaultPointLimit)
  const [customPointLimit, setCustomPointLimit] = useState<string | null>(null)
  const [pointLimitError, setPointLimitError] = useState(false)
  const pointLimitErrorId = useId()
  const [frameOverride, setFrameOverride] = useState<string | null>(null)
  const [grid, setGrid] = useState(true)
  const [bev, setBev] = useState(false)
  const [exportingImage, setExportingImage] = useState(false)
  const [imageFeedback, setImageFeedback] = useState<{ text: string; error: boolean } | null>(null)
  const [tick, setTick] = useState(() => Date.now())
  const [manualTopic, setManualTopic] = useState('')
  const [manualKind, setManualKind] = useState<TopicKind>('cloud')
  const [manualError, setManualError] = useState('')
  const manualTitle = useId()
  const panel = useRef<HTMLElement>(null)
  const viewport = useRef<CloudViewportHandle>(null)
  const topicList = useRef<HTMLDivElement>(null)
  const topicDialog = useRef<HTMLDialogElement>(null)
  const manualRow = useRef(0)
  const pendingFocus = useRef<number | null>(null)
  const drag = useRef<Drag | null>(null)
  const windowDrag = useRef<WindowDrag | null>(null)

  const frame = frameOverride?.trim().replace(/^\/+/, '') || defaultFrame
  const selections = useMemo(() => rows.flatMap((row) => topicColumns.flatMap(({ kind }) => {
    const topic = row[topicFields[kind]]
    const knownKind = topicKinds[topic]
    return topic && (!knownKind || kind === knownKind) ? [{ row, topic, kind }] : []
  })), [rows, topicKinds])
  const sources = useMemo(() => selections.map(({ row, topic, kind }): MapSource => (
    kind === 'cloud' ? { topic, kind, heights: row.color.heights } : { topic, kind }
  )), [selections])
  const stream = useCloudStream(url, sources, enabled, pointLimit)
  const { clouds, paths } = stream
  const { cloudLayers, pathLayers, metrics, displayedPoints, original } = useMemo(() => {
    const cloudLayers: CloudLayer[] = []
    const pathLayers: PathLayer[] = []
    let remaining = pointLimit
    let original: number | null = null
    const metrics = selections.map(({ row, topic, kind }) => {
      const cloud = kind === 'cloud' ? clouds[topic] : undefined
      const path = kind === 'path' ? paths[topic] : undefined
      const layerFrame = cloud?.frame ?? path?.frame
      const matches = !layerFrame || frame === layerFrame.replace(/^\/+/, '')
      let visiblePoints = 0
      if (cloud) {
        original = (original ?? 0) + cloud.storedPoints
        if (matches) {
          visiblePoints = Math.min(remaining, cloud.positions.length / 3)
          remaining -= visiblePoints
          if (visiblePoints) cloudLayers.push({
            topic, cloud, visiblePoints, pointSize: row.pointSize,
            solidColor: row.color.mode === 'solid' ? row.color.solid : null,
          })
        }
      }
      if (matches && row.pathVisible && path?.positions.length) {
        pathLayers.push({ topic, trajectory: path, style: row.pathStyle })
      }
      return { row, topic, kind, cloud, path, matches, visiblePoints }
    })
    return { cloudLayers, pathLayers, metrics, displayedPoints: pointLimit - remaining, original }
  }, [selections, clouds, paths, pointLimit, frame])

  useEffect(() => {
    if (!sources.length) return
    setTick(Date.now())
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [sources.length])

  useEffect(() => {
    const needsCorrection = (row: TopicRow) => topicKinds[row.cloudTopic] === 'path' || topicKinds[row.pathTopic] === 'cloud'
    if (!rows.some(needsCorrection)) return
    onChangeRows((current) => {
      const moved: TopicRow[] = []
      let nextId = Math.max(...current.map(({ id }) => id)) + 1
      const corrected = current.map((row) => {
        if (!needsCorrection(row)) return row
        const cloudIsPath = topicKinds[row.cloudTopic] === 'path'
        const pathIsCloud = topicKinds[row.pathTopic] === 'cloud'
        if (cloudIsPath && pathIsCloud) return { ...row, cloudTopic: row.pathTopic, pathTopic: row.cloudTopic }
        const from = cloudIsPath ? 'cloudTopic' : 'pathTopic'
        const to = cloudIsPath ? 'pathTopic' : 'cloudTopic'
        if (!row[to]) return { ...row, [from]: '', [to]: row[from] }
        moved.push({ ...makeTopicRow(nextId++), [to]: row[from] })
        return { ...row, [from]: '' }
      })
      return [...corrected, ...moved]
    })
  }, [rows, topicKinds, onChangeRows])

  useEffect(() => {
    if (pendingFocus.current === null) return
    const select = topicList.current?.querySelector<HTMLSelectElement>(`[data-row="${pendingFocus.current}"]`)
    select?.focus()
    pendingFocus.current = null
  }, [rows.length])

  function changeRow(id: number, values: Partial<Omit<TopicRow, 'id'>>) {
    onChangeRows((current) => current.map((row) => row.id === id ? { ...row, ...values } : row))
  }

  function addRow() {
    const id = Math.max(...rows.map((row) => row.id)) + 1
    pendingFocus.current = id
    onChangeRows((current) => [...current, makeTopicRow(id)])
  }

  async function exportImage(toClipboard: boolean) {
    if (!viewport.current || exportingImage) return
    if (toClipboard && (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')) {
      setImageFeedback({ text: '当前页面无法写入图片到剪切板，可使用「保存图片到本地」。', error: true })
      return
    }

    setExportingImage(true)
    setImageFeedback(null)
    try {
      const image = viewport.current.captureImage()
      if (toClipboard) {
        // Start the write during the click so it keeps the browser's user activation.
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })])
        setImageFeedback({ text: '地图图片已复制到剪切板。', error: false })
      } else {
        downloadFile(await image, `map-${id}.png`)
      }
    } catch {
      setImageFeedback({
        text: toClipboard ? '复制地图图片失败。请检查剪切板权限，或使用「保存图片到本地」。' : '保存地图图片失败，请重试。',
        error: true,
      })
    } finally {
      setExportingImage(false)
    }
  }

  function selectTopic(id: number, kind: TopicKind, next: string) {
    if (next === manualOption) {
      manualRow.current = id
      setManualTopic('')
      setManualKind(kind)
      setManualError('')
      topicDialog.current?.showModal()
    } else {
      changeRow(id, { [topicFields[kind]]: next })
    }
  }

  function submitTopic(event: React.FormEvent) {
    event.preventDefault()
    const topic = manualTopic.trim()
    if (!topic) return
    const knownKind = topicKinds[topic]
    if (knownKind && knownKind !== manualKind) {
      setManualError(`此 topic 是${knownKind === 'cloud' ? '点云' : '轨迹'}，请在对应的下拉框中选择。`)
      return
    }
    const field = topicFields[manualKind]
    if (rows.some((row) => (row.id !== manualRow.current || row[field] !== topic)
      && (row.cloudTopic === topic || row.pathTopic === topic))) {
      setManualError('当前地图已订阅此 topic。')
      return
    }
    onAddTopic(topic, manualKind)
    changeRow(manualRow.current, { [field]: topic })
    topicDialog.current?.close()
  }

  function moveOverlay(start: Bounds, dx: number, dy: number) {
    const left = Math.max(overlayInset, Math.min(document.documentElement.clientWidth - start.width - overlayInset, start.left + dx))
    const top = Math.max(overlayInset, Math.min(window.innerHeight - start.height - overlayInset, start.top + dy))
    setOverlay((current) => current && { ...current, left, top })
  }

  function startWindowDrag(event: PointerEvent<HTMLElement>) {
    mapWindow.raise()
    if (!floating || event.button !== 0 || windowDrag.current) return
    const target = event.target as Element
    const grip = target.closest<HTMLButtonElement>('.map-grip')
    if (!grip && target.closest('.viewport, dialog, button, input, select, textarea, label, a, [contenteditable]')) return

    const card = event.currentTarget
    windowDrag.current = {
      pointer: event.pointerId, x: event.clientX, y: event.clientY, bounds: card.getBoundingClientRect(),
    }
    event.preventDefault()
    grip?.focus({ preventScroll: true })
    card.setPointerCapture(event.pointerId)
  }

  function dragWindow(event: PointerEvent<HTMLElement>) {
    const start = windowDrag.current
    if (start?.pointer === event.pointerId) moveOverlay(start.bounds, event.clientX - start.x, event.clientY - start.y)
  }

  function resizeFrom(start: Bounds, initialSize: MapSize | undefined, dx: number, dy: number) {
    if (overlay) {
      const maxWidth = document.documentElement.clientWidth - start.left - overlayInset
      const maxHeight = window.innerHeight - start.top - overlayInset
      const width = Math.min(maxWidth, Math.max(260, start.width + dx))
      const height = Math.min(maxHeight, Math.max(220, start.height + dy))
      setOverlay((current) => current && { ...current, width, height })
      return
    }
    const maxWidth = panel.current?.closest('.workspace')?.clientWidth ?? window.innerWidth
    onResize({
      width: dx === 0 ? initialSize?.width : Math.min(maxWidth, Math.max(0, start.width + dx)),
      height: dy === 0 ? initialSize?.height : Math.max(220, start.height + dy),
    })
  }

  const style = {
    '--map-width': size?.width === undefined ? undefined : `${size.width}px`,
    '--map-height': size?.height === undefined ? undefined : `${size.height}px`,
    '--floating-left': overlay && `${overlay.left}px`,
    '--floating-top': overlay && `${overlay.top}px`,
    '--floating-width': overlay && `${overlay.width}px`,
    '--floating-height': overlay && `${overlay.height}px`,
    '--floating-layer': overlay?.layer,
  } as CSSProperties
  const waitingText = metrics.some(({ cloud, path }) => cloud || path) ? '当前没有可显示的点云或轨迹'
    : stream.connection === 'connected' ? '等待所选 topic 的点云或轨迹'
    : stream.connection === 'disconnected' ? '等待连接 rosbridge' : '正在连接 rosbridge'
  const firstTopic = sources[0]?.topic
  const mapLabel = firstTopic ? `地图 ${firstTopic}` : '空白地图'
  const windowLabel = floating ? '恢复到工作区' : '悬浮地图'

  return (
    <section ref={panel} className={`panel map-card${size?.width === undefined ? '' : ' resized'}${overlay ? ' map-overlay' : ''}`} style={style}
      data-map-id={id} data-docked={!floating} aria-label={mapLabel}
      onPointerDownCapture={startWindowDrag} onPointerMove={dragWindow} onFocusCapture={mapWindow.raise}
      onLostPointerCapture={(event) => {
        if (windowDrag.current?.pointer === event.pointerId) windowDrag.current = null
      }}>
      <header className="panel-header">
        <div className="topic-list" ref={topicList}>
          {rows.map((row, i) => (
            <div className="topic-row" key={row.id}>
              {topicColumns.map(({ kind, label }) => {
                const topic = row[topicFields[kind]]
                const options = topics.filter((name) => name === topic || (topicKinds[name] ?? guessTopicKind(name)) === kind)
                if (topic && !options.includes(topic)) options.push(topic)
                return (
                  <label className="topic-field" key={kind}>
                    <span>{label}</span>
                    <select className="compact-control topic-select" data-row={row.id} value={topic} title={topic}
                      aria-label={`${label} Topic ${i + 1}`} onChange={(event) => selectTopic(row.id, kind, event.currentTarget.value)}>
                      <option value="">选择{label} topic</option>
                      {options.map((name) => (
                        <option value={name} key={name} disabled={topic !== name && sources.some((source) => source.topic === name)}>
                          {name}
                        </option>
                      ))}
                      <option value={manualOption}>手动输入 topic…</option>
                    </select>
                  </label>
                )
              })}
              {rows.length > 1 && (
                <button type="button" className="button quiet icon-button" aria-label={`移除第 ${i + 1} 行 Topic`}
                  title="移除本行" onClick={() => onChangeRows((current) => current.length > 1
                    ? current.filter(({ id }) => id !== row.id) : current)}>×</button>
              )}
            </div>
          ))}
        </div>
        <div className="map-actions">
          {floating && (
            <button type="button" className="button quiet icon-button map-grip" aria-label="移动悬浮地图"
              title="拖动悬浮地图，或使用方向键移动"
              onKeyDown={(event) => {
                const dx = event.key === 'ArrowLeft' ? -24 : event.key === 'ArrowRight' ? 24 : 0
                const dy = event.key === 'ArrowUp' ? -24 : event.key === 'ArrowDown' ? 24 : 0
                const bounds = panel.current?.getBoundingClientRect()
                if (!bounds || (!dx && !dy)) return
                event.preventDefault()
                moveOverlay(bounds, dx, dy)
              }}><span aria-hidden="true">⠿</span></button>
          )}
          <button type="button" className="button quiet icon-button" aria-label="新增 Topic 行"
            title="新增一行点云和轨迹 Topic" onClick={addRow}>+</button>
          <button type="button" className="button quiet icon-button" aria-label={windowLabel} title={windowLabel}
            aria-pressed={floating} onClick={() => {
              const bounds = panel.current?.getBoundingClientRect()
              if (bounds) mapWindow.toggle(bounds)
            }}><span aria-hidden="true">{floating ? '↙' : '↗'}</span></button>
          <button type="button" className="button quiet" aria-pressed={bev} title="切换俯视图"
            onClick={() => setBev((value) => !value)} disabled={!firstTopic}>BEV</button>
          <button type="button" className="button quiet icon-button" aria-label="移除地图"
            title="移除地图" onClick={onRemove}>×</button>
        </div>
      </header>

      {firstTopic ? (
        <CloudViewport ref={viewport} clouds={cloudLayers} paths={pathLayers} bev={bev} gridVisible={grid}
          waitingText={stream.errors[''] || waitingText}>
          {metrics.some(({ kind }) => kind === 'cloud') && (
            <div className="viewport-stats">
              <span title="当前地图实际绘制的点数">当前地图点云 {number.format(displayedPoints)} 点</span>
              <span title="所有已选点云保留的有效 XYZ 点">原始点云 {original === null ? '—' : `${number.format(original)} 点`}</span>
            </div>
          )}
        </CloudViewport>
      ) : (
        <div className="viewport empty-viewport">
          <div><span className="target" aria-hidden="true" />从上方下拉框选择点云或轨迹 topic</div>
        </div>
      )}

      <div className="viewer-footer">
        <label className="limit-control">
          点云上限
          <select className="compact-control" value={customPointLimit === null ? pointLimit : manualOption}
            onChange={(event) => {
              const value = event.currentTarget.value
              setPointLimitError(false)
              if (value === manualOption) {
                setCustomPointLimit(String(pointLimit))
              } else {
                setCustomPointLimit(null)
                setPointLimit(Number(value))
              }
            }}>
            {pointLimits.map((limit) => <option value={limit} key={limit}>{limit / 10_000} 万点</option>)}
            <option value={manualOption}>手动输入…</option>
          </select>
        </label>
        {customPointLimit !== null && (
          <input className="compact-control custom-point-limit" type="number" aria-label="手动输入点云上限（点）"
            min={1} max={Number.MAX_SAFE_INTEGER} step={1} value={customPointLimit} autoFocus
            aria-invalid={pointLimitError} aria-describedby={pointLimitError ? pointLimitErrorId : undefined}
            onChange={(event) => { setCustomPointLimit(event.currentTarget.value); setPointLimitError(false) }}
            onBlur={(event) => {
              const value = event.currentTarget.valueAsNumber
              if (!Number.isSafeInteger(value) || value < 1) {
                setPointLimitError(true)
                return
              }
              setPointLimit(value)
              setCustomPointLimit(String(value))
            }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        )}
        <label className="frame-control">
          坐标系
          <input className="compact-control" type="text" value={frameOverride ?? defaultFrame}
            placeholder={defaultFrame} autoComplete="off" spellCheck={false}
            onChange={(event) => setFrameOverride(event.currentTarget.value)}
            onBlur={(event) => {
              const value = event.currentTarget.value.trim().replace(/^\/+/, '')
              setFrameOverride(!value || value === defaultFrame ? null : value)
            }}
            onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        </label>
        <div className="viewer-grid-export">
          <label className="checkbox">
            <input type="checkbox" checked={grid} onChange={(event) => setGrid(event.currentTarget.checked)} />网格
          </label>
          <button className="button quiet" type="button" disabled={!original}
            title="保存当前地图所有已选点云的原始 XYZ 数据"
            onClick={() => stream.exportCloud()}>点云-本地</button>
          <button className="button quiet" type="button" disabled={!firstTopic || exportingImage}
            onClick={() => void exportImage(true)}>图片-剪切板</button>
          <button className="button quiet" type="button" disabled={!firstTopic || exportingImage}
            onClick={() => void exportImage(false)}>图片-本地</button>
        </div>
        {pointLimitError && <p className="error viewer-error" id={pointLimitErrorId} role="alert">点云上限请输入有效的正整数。</p>}
        {stream.exportError && <p className="error viewer-error" role="alert">{stream.exportError}</p>}
        {imageFeedback && (
          <p className={imageFeedback.error ? 'error viewer-message' : 'viewer-message'}
            role={imageFeedback.error ? 'alert' : 'status'}>{imageFeedback.text}</p>
        )}
      </div>

      {metrics.length > 0 && (
        <div className="map-details-list">
          {metrics.map(({ row, topic, kind, cloud, path, matches, visiblePoints }) => {
            const { id } = row
            const stale = cloud && (stream.connection !== 'connected' || tick - cloud.receivedAt > 3500)
            const status = !matches ? `坐标系不一致（地图使用 ${frame}）`
              : kind === 'path' ? path ? `${number.format(path.positions.length / 3)} 个位姿` : '等待轨迹'
                : !cloud ? '等待点云' : stale ? '保留已接收点云' : '已收到点云'
            return (
              <TopicDetails key={`${id}-${kind}`} topic={topic}
                controls={kind === 'cloud' ? (
                  <>
                    <CloudColorPicker value={row.color} onChange={(color) => changeRow(id, { color })} />
                    <PointSizeControl value={row.pointSize} onChange={(pointSize) => changeRow(id, { pointSize })} />
                    <button className="button quiet" type="button" disabled={!cloud?.storedPoints}
                      onClick={() => stream.exportCloud(topic)}>保存原始点云</button>
                  </>
                ) : (
                  <>
                    <TrajectoryStylePicker value={row.pathStyle} onChange={(pathStyle) => changeRow(id, { pathStyle })} />
                    <label className="checkbox">
                      <input type="checkbox" checked={row.pathVisible}
                        onChange={(event) => changeRow(id, { pathVisible: event.currentTarget.checked })} />显示轨迹
                    </label>
                    <button className="button quiet" type="button" disabled={!path?.poseCount}
                      onClick={() => stream.exportTrajectory(topic)}>保存原始轨迹</button>
                  </>
                )}>
                <dl className="metrics">
                  <div><dt>{kind === 'cloud' ? '点云状态' : '轨迹状态'}</dt><dd title={status}>{status}</dd></div>
                  <div><dt>坐标系</dt><dd>{cloud?.frame ?? path?.frame ?? '—'}</dd></div>
                  {kind === 'cloud' && (
                    <>
                      <div><dt>原始点云</dt><dd>{cloud ? number.format(cloud.storedPoints) : '—'}</dd></div>
                      <div><dt>显示点数</dt><dd>{cloud ? number.format(visiblePoints) : '—'}</dd></div>
                      <div><dt>ROS 时间</dt><dd>{cloud?.stamp ?? '—'}</dd></div>
                      {cloud?.voxelSize && <div><dt>体素边长</dt><dd>{cloud.voxelSize.toPrecision(3)} m</dd></div>}
                    </>
                  )}
                </dl>
                {stream.errors[topic] && <p className="error" role="alert">{stream.errors[topic]}</p>}
              </TopicDetails>
            )
          })}
        </div>
      )}

      <footer className="resize-strip">
        <button className="resize-handle" type="button" aria-label="调整地图大小"
          title={overlay ? '拖动调整宽高，按住 Ctrl 只调整高度' : '拖动调整宽高，按住 Ctrl 只调整高度，双击恢复自动布局'}
          onPointerDown={(event) => {
            const bounds = panel.current?.getBoundingClientRect()
            if (event.button !== 0 || !bounds) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = {
              width: bounds.width, height: bounds.height, left: bounds.left, top: bounds.top, initialSize: size,
              x: event.clientX, y: event.clientY, pointer: event.pointerId, heightOnly: event.ctrlKey,
            }
          }}
          onPointerMove={(event) => {
            const start = drag.current
            if (start?.pointer !== event.pointerId) return
            const heightOnly = start.heightOnly || event.ctrlKey
            resizeFrom(start, heightOnly ? size : start.initialSize,
              heightOnly ? 0 : event.clientX - start.x, event.clientY - start.y)
          }}
          onLostPointerCapture={() => { drag.current = null }}
          onDoubleClick={() => { if (!overlay) onResize(undefined) }}
          onKeyDown={(event) => {
            const dx = event.ctrlKey ? 0 : event.key === 'ArrowLeft' ? -32 : event.key === 'ArrowRight' ? 32 : 0
            const dy = event.key === 'ArrowUp' ? -32 : event.key === 'ArrowDown' ? 32 : 0
            const bounds = panel.current?.getBoundingClientRect()
            if ((dx || dy) && bounds) {
              event.preventDefault()
              resizeFrom(bounds, size, dx, dy)
            }
          }}
        />
      </footer>

      <dialog className="settings-dialog panel" ref={topicDialog} aria-labelledby={manualTitle}>
        <form onSubmit={submitTopic}>
          <header className="dialog-header"><h2 id={manualTitle}>手动输入{manualKind === 'cloud' ? '点云' : '轨迹'} topic</h2></header>
          <label className="topic-input">ROS 话题名称
            <input className="compact-control" type="text" required pattern={topicPattern}
              placeholder={manualKind === 'cloud' ? '/aft_pgo_map_1' : '/aft_pgo_path_1'} value={manualTopic} onChange={(event) => {
                setManualTopic(event.currentTarget.value)
                setManualError('')
              }} autoComplete="off" spellCheck={false} />
          </label>
          {manualError && <p className="error" role="alert">{manualError}</p>}
          <footer className="dialog-actions">
            <button className="button quiet" type="button" onClick={() => topicDialog.current?.close()}>取消</button>
            <button className="button primary" type="submit">监听</button>
          </footer>
        </form>
      </dialog>
    </section>
  )
}
