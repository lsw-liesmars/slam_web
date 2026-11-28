import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CloudColorPicker, initialCloudColor } from './CloudColorPicker'
import { CloudViewport } from './CloudViewport'
import { defaultPointLimit, pointLimits, type PointLimit } from './pointCloud'
import { cloudSource, topicPattern } from './rosTopics'
import { defaultTrajectoryStyle } from './trajectory'
import { TrajectoryStylePicker } from './TrajectoryStylePicker'
import { useCloudStream } from './useCloudStream'

export type MapSize = { width?: number; height?: number }

type MapPanelProps = {
  topic: string
  isPath: boolean
  topics: string[]
  url: string
  enabled: boolean
  size: MapSize | undefined
  onResize: (size: MapSize | undefined) => void
  onChangeTopic: (topic: string) => void
  onAddTopic: (topic: string) => void
  onRemove: () => void
}

type Size = { width: number; height: number }
type Drag = Size & { x: number; y: number; pointer: number; initialSize: MapSize | undefined }

const number = new Intl.NumberFormat('zh-CN')
const defaultPointSize = 1
const minPointSize = 1
const maxPointSize = 5
const manualOption = '__manual__'

function formatDuration(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((part) => String(part).padStart(2, '0')).join(':')
}

export function MapPanel({
  topic, topics, isPath, url, enabled, size, onResize, onChangeTopic, onAddTopic, onRemove,
}: MapPanelProps) {
  const [manualTopic, setManualTopic] = useState('')
  const [pointLimit, setPointLimit] = useState<PointLimit>(defaultPointLimit)
  const [pointSize, setPointSize] = useState(defaultPointSize)
  const [sizeText, setSizeText] = useState(String(defaultPointSize))
  const [color, setColor] = useState(initialCloudColor)
  const [grid, setGrid] = useState(true)
  const [pathVisible, setPathVisible] = useState(true)
  const [pathStyle, setPathStyle] = useState(defaultTrajectoryStyle)
  const [bev, setBev] = useState(false)
  const [fitRequest, setFitRequest] = useState(0)
  const [tick, setTick] = useState(0)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const panel = useRef<HTMLElement>(null)
  const topicDialog = useRef<HTMLDialogElement>(null)
  const drag = useRef<Drag | null>(null)
  const source = useMemo(() => cloudSource(topic, isPath), [topic, isPath])
  const { connection, cloud, trajectory, error, exportCloud } = useCloudStream(url, source, enabled, pointLimit, color.heights)
  const matchingFrame = !cloud || !trajectory || cloud.frame === trajectory.frame
  const trajectoryStatus = !source?.pathTopic ? '—'
    : !trajectory ? '等待轨迹'
    : !matchingFrame ? '坐标系不一致'
    : `${number.format(trajectory.positions.length / 3)} 个位姿`
  const hasData = cloud !== null || trajectory !== null
  const elapsed = startedAt === null ? 0 : Math.floor(Math.max(0, tick - startedAt) / 1000)
  const visiblePoints = cloud ? cloud.positions.length / 3 : 0
  const stale = cloud && (connection !== 'connected' || tick - cloud.receivedAt > 3500)
  const waitingText = connection === 'connected'
    ? source?.topic
      ? cloud ? '当前消息没有可显示的点' : `等待 ${source.topic} 的点云`
      : trajectory ? '当前消息没有可显示的轨迹' : `等待 ${source?.pathTopic} 的轨迹`
    : connection === 'disconnected' ? '等待连接 rosbridge' : '正在连接 rosbridge'

  useEffect(() => {
    setStartedAt(null)
    if (!topic) return
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [topic, url])

  useEffect(() => {
    if (hasData) setStartedAt((current) => current ?? Date.now())
  }, [hasData, topic, url])

  function commitPointSize(value: number) {
    const clamped = Number.isFinite(value) ? Math.min(maxPointSize, Math.max(minPointSize, value)) : pointSize
    const rounded = Math.round(clamped * 10) / 10
    setPointSize(rounded)
    setSizeText(String(rounded))
  }

  function selectTopic(next: string) {
    if (next === manualOption) {
      setManualTopic('')
      topicDialog.current?.showModal()
    } else {
      onChangeTopic(next)
    }
  }

  function submitTopic(event: React.FormEvent) {
    event.preventDefault()
    const next = manualTopic.trim()
    if (!next) return
    onAddTopic(next)
    onChangeTopic(next)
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
  const topicOptions = topic && !topics.includes(topic) ? [...topics, topic] : topics

  return (
    <section ref={panel} className={size?.width === undefined ? 'panel map-card' : 'panel map-card resized'} style={style}
      aria-label={topic ? `地图 ${topic}` : '空白地图'}>
      <header className="panel-header">
        <label className="topic-field">
          <span>Topic</span>
          <select className="compact-control topic-select" value={topic}
            onChange={(event) => selectTopic(event.currentTarget.value)}>
            <option value="">选择点云或轨迹 topic</option>
            {topicOptions.map((name) => <option value={name} key={name}>{name}</option>)}
            <option value={manualOption}>手动输入 topic…</option>
          </select>
        </label>
        <div className="map-actions">
          <button type="button" className="button quiet" onClick={() => setFitRequest((value) => value + 1)} disabled={!topic}>适配视野</button>
          <button type="button" className="button quiet" aria-pressed={bev} title="切换俯视图"
            onClick={() => setBev((value) => !value)} disabled={!topic}>BEV</button>
          <button type="button" className="button quiet icon-button" aria-label="移除地图" title="移除地图" onClick={onRemove}>×</button>
        </div>
      </header>

      {source ? (
        <CloudViewport
          key={topic}
          cloud={cloud}
          trajectory={pathVisible && matchingFrame ? trajectory : null}
          trajectoryStyle={pathStyle}
          solidColor={color.mode === 'solid' ? color.solid : null}
          bev={bev}
          pointSize={pointSize}
          gridVisible={grid}
          fitRequest={fitRequest}
          waitingText={waitingText}
        />
      ) : (
        <div className="viewport empty-viewport">
          <div><span className="target" aria-hidden="true" />从上方下拉框选择点云或轨迹 topic</div>
        </div>
      )}

      {source && (
        <>
          <div className="viewer-footer">
            <span className="runtime">
              运行时长 <span className="runtime-value" role="timer">{formatDuration(elapsed)}</span>
            </span>
            {source.topic && (
              <>
                <label className="limit-control">
                  显示上限
                  <select className="compact-control" value={pointLimit}
                    onChange={(event) => setPointLimit(Number(event.currentTarget.value) as PointLimit)}>
                    {pointLimits.map((limit) => <option value={limit} key={limit}>{limit / 10_000} 万点</option>)}
                  </select>
                </label>
                <CloudColorPicker value={color} onChange={setColor} />
                <div className="point-size">
                  <label>
                    点大小
                    <input type="range" aria-label="调整点大小" min={minPointSize} max={maxPointSize} step="0.1"
                      value={pointSize} onChange={(event) => commitPointSize(event.currentTarget.valueAsNumber)} />
                    <input className="compact-control" type="number" aria-label="点大小数值" min={minPointSize} max={maxPointSize} step="0.1" value={sizeText}
                      onChange={(event) => {
                        const { value, valueAsNumber } = event.currentTarget
                        setSizeText(value)
                        if (valueAsNumber >= minPointSize && valueAsNumber <= maxPointSize) setPointSize(valueAsNumber)
                      }}
                      onBlur={(event) => commitPointSize(event.currentTarget.valueAsNumber)}
                      onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }} />
                  </label>
                </div>
              </>
            )}
            {source.pathTopic && (
              <>
                <TrajectoryStylePicker value={pathStyle} onChange={setPathStyle} />
                <label className="checkbox">
                  <input type="checkbox" checked={pathVisible} onChange={(event) => setPathVisible(event.currentTarget.checked)} />轨迹
                </label>
              </>
            )}
            <label className="checkbox">
              <input type="checkbox" checked={grid} onChange={(event) => setGrid(event.currentTarget.checked)} />网格
            </label>
          </div>

          <details className="map-details">
            <summary>
              <span className="stream-state">
                <span className={visiblePoints && !stale ? 'ready' : ''} aria-hidden="true" />
                {visiblePoints ? (stale ? '保留已接收点云' : `显示 ${number.format(visiblePoints)} 点`)
                  : source.topic && cloud ? '当前没有有效点' : '数据详情'}
              </span>
              {visiblePoints > 0 && stale && <span>{number.format(visiblePoints)} 点</span>}
            </summary>
            <dl className="metrics">
              {source.topic && (
                <>
                  <div><dt>收到点数</dt><dd>{cloud ? number.format(cloud.sourcePoints) : '—'}</dd></div>
                  <div><dt>原始点数</dt><dd>{cloud ? number.format(cloud.storedPoints) : '—'}</dd></div>
                  <div><dt>显示点数</dt><dd>{cloud ? number.format(visiblePoints) : '—'}</dd></div>
                  <div><dt>ROS 时间</dt><dd>{cloud?.stamp ?? '—'}</dd></div>
                </>
              )}
              <div><dt>坐标系</dt><dd>{cloud?.frame ?? trajectory?.frame ?? '—'}</dd></div>
              {source.pathTopic && <div><dt>轨迹</dt><dd title={source.pathTopic}>{trajectoryStatus}</dd></div>}
              {cloud?.voxelSize && <div><dt>体素边长</dt><dd>{cloud.voxelSize.toPrecision(3)} m</dd></div>}
            </dl>
            {source.topic && (
              <button className="button quiet" type="button" disabled={!cloud?.storedPoints} onClick={exportCloud}>
                保存原始点云（PCD）
              </button>
            )}
          </details>
        </>
      )}
      {source && error && <p className="error map-error" role="alert">{error}</p>}

      <footer className="resize-strip">
        <button className="resize-handle" type="button" aria-label="调整地图大小"
          title="拖动或按方向键调整地图大小，双击恢复自动布局"
          onPointerDown={(event) => {
            const bounds = panel.current?.getBoundingClientRect()
            if (event.button !== 0 || !bounds) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = {
              width: bounds.width, height: bounds.height, initialSize: size,
              x: event.clientX, y: event.clientY, pointer: event.pointerId,
            }
          }}
          onPointerMove={(event) => {
            const start = drag.current
            if (start?.pointer === event.pointerId) {
              resizeFrom(start, start.initialSize, event.clientX - start.x, event.clientY - start.y)
            }
          }}
          onLostPointerCapture={() => { drag.current = null }}
          onDoubleClick={() => onResize(undefined)}
          onKeyDown={(event) => {
            const dx = event.key === 'ArrowLeft' ? -32 : event.key === 'ArrowRight' ? 32 : 0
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
              placeholder="/aft_pgo_map_1" value={manualTopic} onChange={(event) => setManualTopic(event.currentTarget.value)}
              autoComplete="off" spellCheck={false} />
          </label>
          <footer className="dialog-actions">
            <button className="button quiet" type="button" onClick={() => topicDialog.current?.close()}>取消</button>
            <button className="button primary" type="submit">监听</button>
          </footer>
        </form>
      </dialog>
    </section>
  )
}
