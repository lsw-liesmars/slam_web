import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CloudViewport } from './CloudViewport'
import { defaultHeightLimits, type HeightLimits } from './cloudRenderData'
import type { CloudSource } from './cloudWorker'
import { defaultPointLimit, pointLimits, type PointLimit } from './pointCloud'
import { useCloudStream } from './useCloudStream'
import { trajectoryColor } from './trajectory'
import './styles.css'

const subjects: (CloudSource & { title: string; description: string })[] = [
  {
    title: 'FAST-LIO2 世界点云',
    topic: '/cloud_registered',
    pathTopic: '/path',
    mode: 'scans',
    description: 'FAST-LIO2 输出的世界坐标扫描',
  },
  {
    title: 'PGO 地图',
    topic: '/aft_pgo_map_0',
    pathTopic: '/aft_pgo_path_0',
    mode: 'snapshot',
    description: 'multirobotPGO 发布的地图快照',
  },
]
const defaultUrl = 'ws://127.0.0.1:9090'
const number = new Intl.NumberFormat('zh-CN')
const minPointSize = 1
const maxPointSize = 5
const heightStorageKey = 'mrdr-z-height'

function storedHeightLimits(): HeightLimits {
  try {
    const value = JSON.parse(localStorage.getItem(heightStorageKey) ?? 'null')
    if (Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)
      && value[0] < value[1] && Number.isFinite(value[1] - value[0])) {
      return [value[0], value[1]]
    }
  } catch {
    return defaultHeightLimits
  }
  return defaultHeightLimits
}

function App() {
  const [selected, setSelected] = useState(0)
  const [urlInput, setUrlInput] = useState(defaultUrl)
  const [url, setUrl] = useState(defaultUrl)
  const [enabled, setEnabled] = useState(true)
  const [tick, setTick] = useState(0)
  const [size, setSize] = useState(2)
  const [sizeText, setSizeText] = useState('2')
  const [pointLimit, setPointLimit] = useState<PointLimit>(defaultPointLimit)
  const [heightLimits, setHeightLimits] = useState(storedHeightLimits)
  const [heightDraft, setHeightDraft] = useState(() => heightLimits.map(String))
  const [heightError, setHeightError] = useState('')
  const [grid, setGrid] = useState(true)
  const [pathVisible, setPathVisible] = useState(true)
  const [fitRequest, setFitRequest] = useState(0)
  const source = subjects[selected]
  const { connection, cloud, trajectory, error, exportCloud } = useCloudStream(
    url, source, enabled, pointLimit, heightLimits,
  )
  const matchingFrame = !cloud || !trajectory || cloud.frame === trajectory.frame
  const trajectoryStatus = !trajectory ? '等待轨迹' : !matchingFrame ? '坐标系不一致'
    : `${number.format(trajectory.positions.length / 3)} 个位姿`

  useEffect(() => {
    const timer = setInterval(() => setTick(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const visiblePoints = cloud ? cloud.positions.length / 3 : 0
  const stale = cloud && (connection !== 'connected' || tick - cloud.receivedAt > 3500)
  const status = {
    connecting: ['正在连接', 'pending'],
    retrying: ['等待重连', 'pending'],
    disconnected: ['连接已断开', 'offline'],
    connected: ['ROS 已连接', 'online'],
  }[connection]
  const waitingText = connection === 'connected'
    ? cloud ? '当前消息没有可显示的点' : `等待 ${source.topic} 的点云`
    : '等待 rosbridge 连接'

  function commitPointSize(value: number) {
    const clamped = Number.isFinite(value) ? Math.min(maxPointSize, Math.max(minPointSize, value)) : size
    const rounded = Math.round(clamped * 10) / 10
    setSize(rounded)
    setSizeText(String(rounded))
  }

  function applyHeight(event: React.FormEvent) {
    event.preventDefault()
    const [low, high] = heightDraft.map((value) => value.trim() ? Number(value) : NaN)
    if (!Number.isFinite(low) || !Number.isFinite(high) || !Number.isFinite(high - low) || low >= high) {
      setHeightError('请输入有效的 Z 高度范围，最小值要小于最大值。')
      return
    }
    const next: HeightLimits = [low, high]
    setHeightLimits(next)
    setHeightError('')
    try {
      localStorage.setItem(heightStorageKey, JSON.stringify(next))
    } catch {
      // Keep the range in memory if browser storage is unavailable.
    }
  }

  function applyConnection(event: React.FormEvent) {
    event.preventDefault()
    setUrl(urlInput.trim())
    setEnabled(true)
  }

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            MRDR-SLAM
          </div>
          <span className={`connection-badge ${status[1]}`} role="status">
            <span aria-hidden="true" />{status[0]}
          </span>
        </div>
      </header>

      <main className="shell">
        <div className="page-heading">
          <h1>3D 点云</h1>
          <p>查看 FAST-LIO2 世界点云、PGO 地图及对应轨迹。</p>
        </div>
        <div className="workspace">
          <section className="panel viewer" aria-label="点云视图">
            <header className="panel-header">
              <div className="viewer-heading">
                <h2>{source.title}</h2>
                <code>{source.topic}</code>
              </div>
              <button type="button" className="button quiet" onClick={() => setFitRequest((value) => value + 1)}>
                适配视野
              </button>
            </header>
            <CloudViewport
              cloud={cloud}
              trajectory={pathVisible && matchingFrame ? trajectory : null}
              heightLimits={heightLimits}
              pointSize={size}
              gridVisible={grid}
              fitRequest={fitRequest}
              waitingText={waitingText}
            />
            <footer className="viewer-footer">
              <span className="stream-state" role="status">
                <span className={visiblePoints && !stale ? 'ready' : ''} aria-hidden="true" />
                {stale ? '点云未更新 · 保留已接收数据' : cloud ? (visiblePoints ? '正在接收点云' : '收到空点云') : '暂无点云'}
              </span>
              <div className="display-controls">
                <div className="point-size">
                  <label htmlFor="point-size-value">点大小</label>
                  <input
                    type="range"
                    aria-label="调整点大小"
                    min={minPointSize}
                    max={maxPointSize}
                    step="0.1"
                    value={size}
                    onChange={(event) => commitPointSize(event.currentTarget.valueAsNumber)}
                  />
                  <input
                    id="point-size-value"
                    className="compact-control"
                    type="number"
                    min={minPointSize}
                    max={maxPointSize}
                    step="0.1"
                    value={sizeText}
                    onChange={(event) => {
                      const { value, valueAsNumber } = event.currentTarget
                      setSizeText(value)
                      if (valueAsNumber >= minPointSize && valueAsNumber <= maxPointSize) setSize(valueAsNumber)
                    }}
                    onBlur={(event) => commitPointSize(event.currentTarget.valueAsNumber)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur()
                    }}
                  />
                </div>
                <label className="checkbox">
                  <input type="checkbox" checked={pathVisible} onChange={(event) => setPathVisible(event.target.checked)} />
                  <span className="path-swatch" style={{ backgroundColor: trajectoryColor }} aria-hidden="true" />轨迹
                </label>
                <label className="checkbox">
                  <input type="checkbox" checked={grid} onChange={(event) => setGrid(event.target.checked)} />网格
                </label>
              </div>
            </footer>
          </section>

          <aside className="inspector" aria-label="数据和连接">
            <section className="panel settings">
              <h2>数据源</h2>
              <div className="source-list" role="group" aria-label="点云话题">
                {subjects.map((option, index) => (
                  <button
                    className="source-button"
                    key={option.topic}
                    type="button"
                    aria-pressed={index === selected}
                    onClick={() => setSelected(index)}
                  >
                    <span className="source-indicator" aria-hidden="true" />
                    <span><strong>{option.title}</strong><small>{option.description}</small></span>
                  </button>
                ))}
              </div>
              <dl className="metrics">
                <div><dt title="最近一条 ROS 点云消息的总点数">收到点数</dt><dd>{cloud ? number.format(cloud.sourcePoints) : '—'}</dd></div>
                <div><dt title="当前数据源保留的全部有效 XYZ 点">原始点数</dt><dd>{cloud ? number.format(cloud.storedPoints) : '—'}</dd></div>
                <div>
                  <dt title={cloud?.voxelSize ? `体素边长 ${cloud.voxelSize.toPrecision(3)} m` : '原样显示全部有效点'}>
                    显示点数
                  </dt>
                  <dd>{cloud ? number.format(visiblePoints) : '—'}</dd>
                </div>
                <div className="metrics-limit">
                  <dt><label htmlFor="point-limit">显示上限</label></dt>
                  <dd>
                    <select
                      id="point-limit"
                      className="compact-control"
                      value={pointLimit}
                      onChange={(event) => setPointLimit(Number(event.currentTarget.value) as PointLimit)}
                    >
                      {pointLimits.map((limit) => <option value={limit} key={limit}>{limit / 10_000} 万点</option>)}
                    </select>
                  </dd>
                </div>
                <div><dt>坐标系</dt><dd title={cloud?.frame}>{cloud?.frame ?? '—'}</dd></div>
                <div><dt>ROS 时间</dt><dd title={cloud?.stamp}>{cloud?.stamp ?? '—'}</dd></div>
                <div><dt>轨迹</dt><dd title={source.pathTopic}>{trajectoryStatus}</dd></div>
              </dl>
              <button
                className="button quiet save-cloud"
                type="button"
                disabled={!cloud?.storedPoints}
                title="导出当前数据源全部有效 XYZ 点"
                onClick={exportCloud}
              >
                保存原始点云（PCD）
              </button>
            </section>

            <section className="panel settings">
              <h2>Z 高度配色</h2>
              <form className="height-form" onSubmit={applyHeight}>
                {['最小值（m）', '最大值（m）'].map((label, index) => (
                  <label key={label}>
                    {label}
                    <input
                      className="compact-control"
                      type="number"
                      step="any"
                      required
                      value={heightDraft[index]}
                      onChange={(event) => {
                        const { value } = event.currentTarget
                        setHeightDraft((current) => current.map((old, i) => i === index ? value : old))
                      }}
                    />
                  </label>
                ))}
                <button className="button quiet" type="submit">应用</button>
              </form>
              {heightError && <p className="error" role="alert">{heightError}</p>}
            </section>

            <section className="panel settings">
              <h2>连接</h2>
              <form className="connection-form" onSubmit={applyConnection}>
                <label htmlFor="rosbridge">rosbridge 地址</label>
                <input
                  id="rosbridge"
                  type="url"
                  pattern="wss?://.+"
                  required
                  spellCheck={false}
                  autoComplete="off"
                  value={urlInput}
                  onChange={(event) => setUrlInput(event.target.value)}
                />
                <div className="connection-actions">
                  <button className="button primary" type="submit">连接</button>
                  {enabled && <button className="button quiet" type="button" onClick={() => setEnabled(false)}>断开</button>}
                </div>
              </form>
              {error && <p className="error" role="alert">{error}</p>}
              {connection === 'retrying' && <p className="inline-help">确认 rosbridge 已启动，页面会自动重连。</p>}
            </section>
          </aside>
        </div>
      </main>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
