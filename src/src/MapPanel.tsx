import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { CloudColorPicker, initialCloudColor } from './CloudColorPicker'
import { CloudViewport } from './CloudViewport'
import { defaultPointLimit, pointLimits, type PointLimit } from './pointCloud'
import { cloudSource } from './rosTopics'
import { trajectoryColor } from './trajectory'
import { useCloudStream } from './useCloudStream'

type MapPanelProps = {
  initialTopic: string
  topics: string[]
  url: string
  enabled: boolean
  onAddTopic: (topic: string) => void
  onRemove: () => void
}

type Size = { width: number; height: number }
type Drag = Size & { x: number; y: number; pointer: number }

const number = new Intl.NumberFormat('zh-CN')
const minPointSize = 1
const maxPointSize = 5
const manualOption = '__manual__'

export function MapPanel({ initialTopic, topics, url, enabled, onAddTopic, onRemove }: MapPanelProps) {
  const [topic, setTopic] = useState(initialTopic)
  const [manualTopic, setManualTopic] = useState('')
  const [pointLimit, setPointLimit] = useState<PointLimit>(defaultPointLimit)
  const [pointSize, setPointSize] = useState(2)
  const [sizeText, setSizeText] = useState('2')
  const [color, setColor] = useState(initialCloudColor)
  const [grid, setGrid] = useState(true)
  const [pathVisible, setPathVisible] = useState(true)
  const [bev, setBev] = useState(false)
  const [fitRequest, setFitRequest] = useState(0)
  const [size, setSize] = useState<Size | null>(null)
  const [tick, setTick] = useState(0)
  const panel = useRef<HTMLElement>(null)
  const topicDialog = useRef<HTMLDialogElement>(null)
  const drag = useRef<Drag | null>(null)
  const source = useMemo(() => cloudSource(topic), [topic])
  const { connection, cloud, trajectory, error, exportCloud } = useCloudStream(url, source, enabled, pointLimit, color.heights)
  const matchingFrame = !cloud || !trajectory || cloud.frame === trajectory.frame
  const trajectoryStatus = !source?.pathTopic ? '—'
    : !trajectory ? '等待轨迹'
    : !matchingFrame ? '坐标系不一致'
    : `${number.format(trajectory.positions.length / 3)} 个位姿`
  const visiblePoints = cloud ? cloud.positions.length / 3 : 0
  const stale = cloud && (connection !== 'connected' || tick - cloud.receivedAt > 3500)
  const waitingText = connection === 'connected'
    ? cloud ? '当前消息没有可显示的点' : `等待 ${topic} 的点云`
    : connection === 'disconnected' ? '等待连接 rosbridge' : '正在连接 rosbridge'

  useEffect(() => {
    if (!topic) return
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [topic])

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
      setTopic(next)
    }
  }

  function submitTopic(event: React.FormEvent) {
    event.preventDefault()
    const next = manualTopic.trim()
    if (!next) return
    onAddTopic(next)
    setTopic(next)
    topicDialog.current?.close()
  }

  function measureSize(): Size {
    return {
      width: panel.current?.getBoundingClientRect().width ?? 410,
      height: panel.current?.querySelector('.viewport')?.getBoundingClientRect().height ?? 360,
    }
  }

  function resizeFrom(start: Size, dx: number, dy: number) {
    const maxWidth = panel.current?.parentElement?.clientWidth ?? window.innerWidth
    if (dx === 0 && dy === 0) return
    setSize({
      width: Math.min(maxWidth, Math.max(0, start.width + dx)),
      height: Math.max(220, start.height + dy),
    })
  }

  const style = size ? { '--map-width': `${size.width}px`, '--map-height': `${size.height}px` } as CSSProperties : undefined
  const topicOptions = topic && !topics.includes(topic) ? [...topics, topic] : topics

  return (
    <section ref={panel} className={size ? 'panel map-card resized' : 'panel map-card'} style={style}
      aria-label={topic ? `地图 ${topic}` : '空白地图'}>
      <header className="panel-header">
        <label className="topic-field">
          <span>Topic</span>
          <select className="compact-control topic-select" value={topic}
            onChange={(event) => selectTopic(event.currentTarget.value)}>
            <option value="">选择点云 topic</option>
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
          heightLimits={color.heights}
          solidColor={color.mode === 'solid' ? color.solid : null}
          bev={bev}
          pointSize={pointSize}
          gridVisible={grid}
          fitRequest={fitRequest}
          waitingText={waitingText}
        />
      ) : (
        <div className="viewport empty-viewport">
          <div><span className="target" aria-hidden="true" />从上方下拉框选择点云 topic</div>
        </div>
      )}

      {source && (
        <>
          <div className="viewer-footer">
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
            {source.pathTopic && (
              <label className="checkbox">
                <input type="checkbox" checked={pathVisible} onChange={(event) => setPathVisible(event.currentTarget.checked)} />
                <span className="path-swatch" style={{ backgroundColor: trajectoryColor }} aria-hidden="true" />轨迹
              </label>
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
                  : cloud ? '当前没有有效点' : '数据详情'}
              </span>
              {visiblePoints > 0 && stale && <span>{number.format(visiblePoints)} 点</span>}
            </summary>
            <dl className="metrics">
              <div><dt>收到点数</dt><dd>{cloud ? number.format(cloud.sourcePoints) : '—'}</dd></div>
              <div><dt>原始点数</dt><dd>{cloud ? number.format(cloud.storedPoints) : '—'}</dd></div>
              <div><dt>显示点数</dt><dd>{cloud ? number.format(visiblePoints) : '—'}</dd></div>
              <div><dt>坐标系</dt><dd title={cloud?.frame}>{cloud?.frame ?? '—'}</dd></div>
              <div><dt>ROS 时间</dt><dd>{cloud?.stamp ?? '—'}</dd></div>
              {source.pathTopic && <div><dt>轨迹</dt><dd title={source.pathTopic}>{trajectoryStatus}</dd></div>}
              {cloud?.voxelSize && <div><dt>体素边长</dt><dd>{cloud.voxelSize.toPrecision(3)} m</dd></div>}
            </dl>
            <button className="button quiet" type="button" disabled={!cloud?.storedPoints} onClick={exportCloud}>
              保存原始点云（PCD）
            </button>
          </details>
        </>
      )}
      {source && error && <p className="error map-error" role="alert">{error}</p>}

      <footer className="resize-strip">
        <button className="resize-handle" type="button" aria-label="调整地图大小"
          title="拖动或按方向键调整地图大小，双击恢复自动布局"
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            drag.current = { ...measureSize(), x: event.clientX, y: event.clientY, pointer: event.pointerId }
          }}
          onPointerMove={(event) => {
            const start = drag.current
            if (start?.pointer === event.pointerId) resizeFrom(start, event.clientX - start.x, event.clientY - start.y)
          }}
          onLostPointerCapture={() => { drag.current = null }}
          onDoubleClick={() => setSize(null)}
          onKeyDown={(event) => {
            const dx = event.key === 'ArrowLeft' ? -32 : event.key === 'ArrowRight' ? 32 : 0
            const dy = event.key === 'ArrowUp' ? -32 : event.key === 'ArrowDown' ? 32 : 0
            if (dx || dy) {
              event.preventDefault()
              resizeFrom(measureSize(), dx, dy)
            }
          }}
        />
      </footer>

      <dialog className="settings-dialog panel" ref={topicDialog} aria-label="手动输入点云 topic">
        <form onSubmit={submitTopic}>
          <header className="dialog-header"><h2>点云 topic</h2></header>
          <label className="topic-input">ROS 话题名称
            <input className="compact-control" type="text" required pattern="/[A-Za-z0-9_]+(/[A-Za-z0-9_]+)*"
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
