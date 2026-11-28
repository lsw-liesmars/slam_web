import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CloudColorPicker, initialCloudColor, type CloudColor } from './CloudColorPicker'
import { CloudViewport, type CloudLayer, type PathLayer } from './CloudViewport'
import type { MapSource } from './cloudWorker'
import { defaultPointLimit, pointLimits, type PointLimit } from './pointCloud'
import { guessTopicKind, topicPattern, type TopicKind } from './rosTopics'
import { defaultTrajectoryStyle, type TrajectoryStyle } from './trajectory'
import { TrajectoryStylePicker } from './TrajectoryStylePicker'
import { useCloudStream } from './useCloudStream'

export type MapSize = { width?: number; height?: number }
export type TopicRow = {
  id: number
  topic: string
  pointSize: number
  color: CloudColor
  pathStyle: TrajectoryStyle
  pathVisible: boolean
}

export function makeTopicRow(id: number, topic = ''): TopicRow {
  return { id, topic, pointSize: 1, color: initialCloudColor(), pathStyle: defaultTrajectoryStyle, pathVisible: true }
}

type MapPanelProps = {
  rows: TopicRow[]
  topics: string[]
  topicKinds: Record<string, TopicKind>
  url: string
  enabled: boolean
  size: MapSize | undefined
  onResize: (size: MapSize | undefined) => void
  onChangeRows: (update: (current: TopicRow[]) => TopicRow[]) => void
  onAddTopic: (topic: string, kind?: TopicKind) => void
  onRemove: () => void
}

type Size = { width: number; height: number }
type Drag = Size & { x: number; y: number; pointer: number; initialSize: MapSize | undefined; heightOnly: boolean }

const number = new Intl.NumberFormat('zh-CN')
const minPointSize = 1
const maxPointSize = 5
const manualOption = '__manual__'

function formatDuration(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0')).join(':')
}

function PointSizeControl({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <div className="point-size">
      <label>
        点大小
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
      </label>
    </div>
  )
}

export function MapPanel({
  rows, topics, topicKinds, url, enabled, size, onResize, onChangeRows, onAddTopic, onRemove,
}: MapPanelProps) {
  const [pointLimit, setPointLimit] = useState<PointLimit>(defaultPointLimit)
  const [grid, setGrid] = useState(true)
  const [bev, setBev] = useState(false)
  const [tick, setTick] = useState(() => Date.now())
  const [manualTopic, setManualTopic] = useState('')
  const [manualKind, setManualKind] = useState<TopicKind>('cloud')
  const [manualError, setManualError] = useState('')
  const panel = useRef<HTMLElement>(null)
  const topicList = useRef<HTMLDivElement>(null)
  const topicDialog = useRef<HTMLDialogElement>(null)
  const manualRow = useRef(0)
  const nextRow = useRef(1)
  const pendingFocus = useRef<number | null>(null)
  const drag = useRef<Drag | null>(null)

  const sources = useMemo(() => rows.flatMap((row): MapSource[] => {
    if (!row.topic) return []
    const kind = topicKinds[row.topic] ?? guessTopicKind(row.topic)
    return [kind === 'cloud' ? { topic: row.topic, kind, heights: row.color.heights } : { topic: row.topic, kind }]
  }), [rows, topicKinds])
  const stream = useCloudStream(url, sources, enabled, pointLimit)
  const { clouds, paths } = stream
  const { cloudLayers, pathLayers, metrics, frame, received, original, cloudCount } = useMemo(() => {
    const rowByTopic = new Map(rows.map((row) => [row.topic, row]))
    const layers = sources.map((source) => {
      const cloud = source.kind === 'cloud' ? clouds[source.topic]?.cloud : undefined
      const path = source.kind === 'path' ? paths[source.topic]?.trajectory : undefined
      return { source, cloud, path, frame: cloud?.frame ?? path?.frame }
    })
    const frame = layers.find(({ frame }) => frame && frame !== '—')?.frame
    const cloudLayers: CloudLayer[] = []
    const pathLayers: PathLayer[] = []
    let remaining: number = pointLimit
    let cloudCount = 0
    let received = 0
    let original = 0
    const metrics = layers.map(({ source, cloud, path, frame: layerFrame }) => {
      const { topic, kind } = source
      const row = rowByTopic.get(topic)!
      const matches = !frame || !layerFrame || frame === layerFrame
      let visiblePoints = 0
      if (kind === 'cloud') cloudCount++
      if (cloud) {
        received++
        original += cloud.storedPoints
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
      return { row, kind, cloud, path, matches, visiblePoints }
    })
    return { cloudLayers, pathLayers, metrics, frame, received, original, cloudCount }
  }, [sources, rows, clouds, paths, pointLimit])

  useEffect(() => {
    if (!sources.length) return
    setTick(Date.now())
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [sources.length])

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
    const id = nextRow.current++
    pendingFocus.current = id
    onChangeRows((current) => [...current, makeTopicRow(id)])
  }

  function selectTopic(id: number, next: string) {
    if (next === manualOption) {
      manualRow.current = id
      setManualTopic('')
      setManualKind('cloud')
      setManualError('')
      topicDialog.current?.showModal()
    } else {
      changeRow(id, { topic: next })
    }
  }

  function submitTopic(event: React.FormEvent) {
    event.preventDefault()
    const topic = manualTopic.trim()
    if (!topic) return
    if (rows.some((row) => row.id !== manualRow.current && row.topic === topic)) {
      setManualError('当前地图已订阅此 topic。')
      return
    }
    onAddTopic(topic, topicKinds[topic] ?? manualKind)
    changeRow(manualRow.current, { topic })
    topicDialog.current?.close()
  }

  function resizeFrom(start: Size, initialSize: MapSize | undefined, dx: number, dy: number) {
    const maxWidth = panel.current?.parentElement?.clientWidth ?? window.innerWidth
    onResize({
      width: dx === 0 ? initialSize?.width : Math.min(maxWidth, Math.max(0, start.width + dx)),
      height: dy === 0 ? initialSize?.height : Math.max(220, start.height + dy),
    })
  }

  const style = {
    '--map-width': size?.width === undefined ? undefined : `${size.width}px`,
    '--map-height': size?.height === undefined ? undefined : `${size.height}px`,
  } as CSSProperties
  const waitingText = stream.connection === 'connected' ? '等待所选 topic 的点云或轨迹'
    : stream.connection === 'disconnected' ? '等待连接 rosbridge' : '正在连接 rosbridge'
  const firstTopic = sources[0]?.topic

  return (
    <section ref={panel} className={size?.width === undefined ? 'panel map-card' : 'panel map-card resized'} style={style}
      aria-label={firstTopic ? `地图 ${firstTopic}` : '空白地图'}>
      <header className="panel-header">
        <div className="topic-list" ref={topicList}>
          {rows.map(({ id, topic }, i) => (
            <div className="topic-row" key={id}>
              <label className="topic-field">
                <span>Topic</span>
                <select className="compact-control topic-select" data-row={id} value={topic} title={topic}
                  aria-label={`Topic ${i + 1}`} onChange={(event) => selectTopic(id, event.currentTarget.value)}>
                  <option value="">选择点云或轨迹 topic</option>
                  {(topic && !topics.includes(topic) ? [...topics, topic] : topics).map((name) =>
                    <option value={name} key={name} disabled={topic !== name && sources.some((source) => source.topic === name)}>
                      {name}
                    </option>)}
                  <option value={manualOption}>手动输入 topic…</option>
                </select>
              </label>
              {rows.length > 1 && (
                <button type="button" className="button quiet icon-button" aria-label={`移除 Topic ${i + 1}`}
                  title="移除此 topic" onClick={() => onChangeRows((current) => current.filter((row) => row.id !== id))}>×</button>
              )}
            </div>
          ))}
        </div>
        <div className="map-actions">
          <button type="button" className="button quiet icon-button" aria-label="新增 topic"
            title="新增 topic" onClick={addRow}>+</button>
          <button type="button" className="button quiet" aria-pressed={bev} title="切换俯视图"
            onClick={() => setBev((value) => !value)} disabled={!firstTopic}>BEV</button>
          <button type="button" className="button quiet icon-button" aria-label="移除地图"
            title="移除地图" onClick={onRemove}>×</button>
        </div>
      </header>

      {firstTopic ? (
        <CloudViewport clouds={cloudLayers} paths={pathLayers} bev={bev} gridVisible={grid}
          waitingText={stream.errors[''] || waitingText}>
          {cloudCount > 0 && (
            <div className="viewport-stats">
              <span title="已收到消息的点云 topic 数">已收到点云 {received}/{cloudCount}</span>
              <span title="所有已选点云保留的有效 XYZ 点">原始点云 {received ? `${number.format(original)} 点` : '—'}</span>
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
          <select className="compact-control" value={pointLimit}
            onChange={(event) => setPointLimit(Number(event.currentTarget.value) as PointLimit)}>
            {pointLimits.map((limit) => <option value={limit} key={limit}>{limit / 10_000} 万点</option>)}
          </select>
        </label>
      </div>

      {metrics.length > 0 && (
        <div className="map-details-list">
          {metrics.map(({ row, kind, cloud, path, matches, visiblePoints }, i) => {
            const { id, topic } = row
            const startedAt = kind === 'cloud' ? clouds[topic]?.startedAt : paths[topic]?.startedAt
            const elapsed = startedAt ? Math.floor(Math.max(0, tick - startedAt) / 1000) : 0
            const stale = cloud && (stream.connection !== 'connected' || tick - cloud.receivedAt > 3500)
            const status = !matches ? `坐标系不一致（地图使用 ${frame}）`
              : kind === 'path' ? path ? `${number.format(path.positions.length / 3)} 个位姿` : '等待轨迹'
                : !cloud ? '等待点云' : stale ? '保留已接收点云' : '已收到点云'
            return (
              <details className="map-details" key={id}>
                <summary title={topic}>{topic}</summary>
                <div className="topic-settings">
                  {kind === 'cloud' ? (
                    <>
                      <CloudColorPicker value={row.color} onChange={(color) => changeRow(id, { color })} />
                      <PointSizeControl value={row.pointSize} onChange={(pointSize) => changeRow(id, { pointSize })} />
                    </>
                  ) : (
                    <>
                      <TrajectoryStylePicker value={row.pathStyle} onChange={(pathStyle) => changeRow(id, { pathStyle })} />
                      <label className="checkbox">
                        <input type="checkbox" checked={row.pathVisible}
                          onChange={(event) => changeRow(id, { pathVisible: event.currentTarget.checked })} />显示轨迹
                      </label>
                    </>
                  )}
                  {i === 0 && (
                    <label className="checkbox">
                      <input type="checkbox" checked={grid} onChange={(event) => setGrid(event.currentTarget.checked)} />网格（整张地图）
                    </label>
                  )}
                </div>
                <dl className="metrics">
                  <div><dt>{kind === 'cloud' ? '点云状态' : '轨迹状态'}</dt><dd title={status}>{status}</dd></div>
                  <div><dt>坐标系</dt><dd>{cloud?.frame ?? path?.frame ?? '—'}</dd></div>
                  <div><dt>运行时长</dt><dd role="timer">{formatDuration(elapsed)}</dd></div>
                  {kind === 'cloud' && (
                    <>
                      <div><dt>原始点云</dt><dd>{cloud ? number.format(cloud.storedPoints) : '—'}</dd></div>
                      <div><dt>显示点数</dt><dd>{cloud ? number.format(visiblePoints) : '—'}</dd></div>
                      <div><dt>ROS 时间</dt><dd>{cloud?.stamp ?? '—'}</dd></div>
                      {cloud?.voxelSize && <div><dt>体素边长</dt><dd>{cloud.voxelSize.toPrecision(3)} m</dd></div>}
                    </>
                  )}
                </dl>
                {kind === 'cloud' && (
                  <button className="button quiet" type="button" disabled={!cloud?.storedPoints}
                    onClick={() => stream.exportCloud(topic)}>保存原始点云（PCD）</button>
                )}
                {stream.errors[topic] && <p className="error" role="alert">{stream.errors[topic]}</p>}
              </details>
            )
          })}
        </div>
      )}

      <footer className="resize-strip">
        <button className="resize-handle" type="button" aria-label="调整地图大小"
          title="拖动调整宽高，按住 Ctrl 只调整高度，双击恢复自动布局"
          onPointerDown={(event) => {
            const bounds = panel.current?.getBoundingClientRect()
            if (event.button !== 0 || !bounds) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = {
              width: bounds.width, height: bounds.height, initialSize: size,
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
          onDoubleClick={() => onResize(undefined)}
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

      <dialog className="settings-dialog panel" ref={topicDialog} aria-label="手动输入 topic">
        <form onSubmit={submitTopic}>
          <header className="dialog-header"><h2>点云或轨迹 topic</h2></header>
          <label className="topic-input">ROS 话题名称
            <input className="compact-control" type="text" required pattern={topicPattern}
              placeholder="/aft_pgo_map_1" value={manualTopic} onChange={(event) => {
                const topic = event.currentTarget.value
                setManualTopic(topic)
                setManualKind(topicKinds[topic] ?? guessTopicKind(topic))
                setManualError('')
              }} autoComplete="off" spellCheck={false} />
          </label>
          <label className="topic-input">消息类型
            <select className="compact-control" value={topicKinds[manualTopic] ?? manualKind}
              disabled={!!topicKinds[manualTopic]} onChange={(event) => setManualKind(event.currentTarget.value as TopicKind)}>
              <option value="cloud">点云（sensor_msgs/PointCloud2）</option>
              <option value="path">轨迹（nav_msgs/Path）</option>
            </select>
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
