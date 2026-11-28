import { useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MapPanel } from './MapPanel'
import { defaultTopic, useRosTopics } from './rosTopics'
import './styles.css'

const defaultUrl = 'ws://127.0.0.1:9090'
const statuses = {
  connecting: ['正在连接', 'pending'],
  retrying: ['等待重连', 'pending'],
  disconnected: ['连接已断开', 'offline'],
  connected: ['ROS 已连接', 'online'],
}

function App() {
  const [maps, setMaps] = useState([{ id: 0, initialTopic: defaultTopic }])
  const nextId = useRef(1)
  const connectionDialog = useRef<HTMLDialogElement>(null)
  const [urlInput, setUrlInput] = useState(defaultUrl)
  const [url, setUrl] = useState(defaultUrl)
  const [enabled, setEnabled] = useState(true)
  const [manualTopics, setManualTopics] = useState<string[]>([])
  const { topics, connection, discoveryError } = useRosTopics(url, enabled)
  const choices = useMemo(() => [...new Set([...topics, ...manualTopics])], [topics, manualTopics])
  const [statusText, statusClass] = statuses[connection]

  function addMap() {
    const id = nextId.current++
    setMaps((current) => [...current, { id, initialTopic: '' }])
  }

  function addTopic(topic: string) {
    setManualTopics((current) => current.includes(topic) ? current : [...current, topic])
  }

  function applyConnection(event: React.FormEvent) {
    event.preventDefault()
    setUrl(urlInput.trim())
    setEnabled(true)
    connectionDialog.current?.close()
  }

  return (
    <>
      <header className="site-header">
        <div className="shell header-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true"><i /><i /><i /></span>
            MRDR-SLAM
          </div>
          <div className="header-actions">
            <button className="button add-map" type="button" onClick={addMap}>
              <span aria-hidden="true">+</span> 新增地图
            </button>
            <button className={`connection-badge ${statusClass}`} type="button" title="连接设置"
              onClick={() => connectionDialog.current?.showModal()}>
              <span aria-hidden="true" />{statusText}
            </button>
          </div>
        </div>
      </header>

      <main className="shell workspace" aria-label="地图工作区">
        {maps.map(({ id, initialTopic }) => (
          <MapPanel key={id} initialTopic={initialTopic} topics={choices} url={url} enabled={enabled}
            onAddTopic={addTopic} onRemove={() => setMaps((current) => current.filter((map) => map.id !== id))} />
        ))}
      </main>

      <dialog className="settings-dialog panel" aria-label="ROS 连接设置" ref={connectionDialog}>
        <header className="dialog-header">
          <h2>ROS 连接</h2>
          <button className="button quiet icon-button" type="button" aria-label="关闭连接设置"
            onClick={() => connectionDialog.current?.close()}>×</button>
        </header>
        <form className="connection-form" onSubmit={applyConnection}>
          <label htmlFor="rosbridge">rosbridge 地址</label>
          <input id="rosbridge" className="compact-control" type="url" pattern="wss?://.+" required spellCheck={false}
            autoComplete="off" value={urlInput} onChange={(event) => setUrlInput(event.currentTarget.value)} />
          <div className="dialog-actions">
            {enabled && <button className="button quiet" type="button" onClick={() => {
              setEnabled(false)
              connectionDialog.current?.close()
            }}>断开</button>}
            <button className="button primary" type="submit">连接</button>
          </div>
        </form>
        {discoveryError && <p className="inline-help" role="status">{discoveryError}</p>}
      </dialog>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
