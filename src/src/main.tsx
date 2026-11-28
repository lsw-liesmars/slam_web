import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CloudViewport } from './CloudViewport'
import { useCloudStream } from './useCloudStream'
import './styles.css'

const subjects = [
  { title: '回放点云', topic: '/robot_0/full_cloud', description: 'data1.bag 直接发布的点云' },
  { title: 'PGO 地图', topic: '/aft_pgo_map_0', description: 'multirobotPGO 发布的地图快照' },
]
const defaultUrl = 'ws://127.0.0.1:9090'
const number = new Intl.NumberFormat('zh-CN')

function App() {
  const [selected, setSelected] = useState(0)
  const [urlInput, setUrlInput] = useState(defaultUrl)
  const [url, setUrl] = useState(defaultUrl)
  const [enabled, setEnabled] = useState(true)
  const [tick, setTick] = useState(0)
  const [size, setSize] = useState(2)
  const [grid, setGrid] = useState(true)
  const [fitRequest, setFitRequest] = useState(0)
  const source = subjects[selected]
  const { connection, cloud, error } = useCloudStream(url, source.topic, enabled)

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
    ? cloud ? '当前消息没有可显示的点' : '等待 ROS 点云消息'
    : '等待 rosbridge 连接'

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
          <p>查看 S3E Playground 2 的实时 ROS 点云。</p>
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
            <CloudViewport cloud={cloud} pointSize={size} gridVisible={grid} fitRequest={fitRequest} waitingText={waitingText} />
            <footer className="viewer-footer">
              <span className="stream-state" role="status">
                <span className={visiblePoints && !stale ? 'ready' : ''} aria-hidden="true" />
                {stale ? '点云未更新 · 显示最后一帧' : cloud ? (visiblePoints ? '正在接收点云' : '收到空点云') : '暂无点云'}
              </span>
              <div className="display-controls">
                <label className="point-size">
                  <span>点大小</span>
                  <input type="range" min="1" max="5" step="0.5" value={size} onChange={(event) => setSize(Number(event.target.value))} />
                  <output>{size}</output>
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
                <div><dt>收到点数</dt><dd>{cloud ? number.format(cloud.sourcePoints) : '—'}</dd></div>
                <div><dt>显示点数</dt><dd>{cloud ? number.format(visiblePoints) : '—'}</dd></div>
                <div><dt>坐标系</dt><dd title={cloud?.frame}>{cloud?.frame ?? '—'}</dd></div>
                <div><dt>ROS 时间</dt><dd title={cloud?.stamp}>{cloud?.stamp ?? '—'}</dd></div>
              </dl>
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
