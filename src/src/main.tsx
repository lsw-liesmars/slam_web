import { useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { MapPanel, type MapSize } from './MapPanel'
import { firstTopic, topicPattern, useRosTopics } from './rosTopics'
import './styles.css'

const defaultUrl = 'ws://127.0.0.1:9090'
const statuses = {
  connecting: ['正在连接', 'pending'],
  retrying: ['等待重连', 'pending'],
  disconnected: ['连接已断开', 'offline'],
  connected: ['ROS 已连接', 'online'],
}

const defaultTopicKey = 'mrdr-default-topic'

function readDefaultTopic() {
  try {
    const saved = localStorage.getItem(defaultTopicKey)
    if (saved && new RegExp(`^${topicPattern}$`).test(saved)) return saved
  } catch {
    // The first topic also works when browser storage is unavailable.
  }
  return firstTopic
}

type MapLayout = { id: number; topic: string; size?: MapSize }

function App() {
  const [defaultDraft, setDefaultDraft] = useState(readDefaultTopic)
  const [defaultStatus, setDefaultStatus] = useState('')
  const [maps, setMaps] = useState<MapLayout[]>(() => [{ id: 0, topic: defaultDraft }])
  const nextId = useRef(1)
  const connectionDialog = useRef<HTMLDialogElement>(null)
  const [urlInput, setUrlInput] = useState(defaultUrl)
  const [url, setUrl] = useState(defaultUrl)
  const [enabled, setEnabled] = useState(true)
  const [manualTopics, setManualTopics] = useState<string[]>([])
  const { topics, pathTopics, connection, discoveryError } = useRosTopics(url, enabled)
  const choices = useMemo(() => [...new Set([...topics, ...manualTopics])], [topics, manualTopics])
  const [statusText, statusClass] = statuses[connection]

  function addMap() {
    const id = nextId.current++
    setMaps((current) => [
      ...current.map((map) => map.size?.width === undefined ? map : { ...map, size: { height: map.size.height } }),
      { id, topic: '' },
    ])
  }

  function addTopic(topic: string) {
    setManualTopics((current) => current.includes(topic) ? current : [...current, topic])
  }

  function setMapTopic(id: number, topic: string) {
    setMaps((current) => current.map((map) => map.id === id ? { ...map, topic } : map))
  }

  function setMapSize(id: number, size: MapSize | undefined) {
    setMaps((current) => current.map((map) => map.id === id ? { ...map, size } : map))
  }

  function applyDefault(event: React.FormEvent) {
    event.preventDefault()
    const topic = defaultDraft.trim()
    if (!topic) return
    addTopic(topic)
    if (maps[0]) {
      setMapTopic(maps[0].id, topic)
    } else {
      setMaps([{ id: nextId.current++, topic }])
    }

    try {
      localStorage.setItem(defaultTopicKey, topic)
      setDefaultStatus('已保存')
    } catch {
      setDefaultStatus('已应用，浏览器存储不可用')
    }
  }

  function applyConnection(event: React.FormEvent) {
    event.preventDefault()
    setUrl(urlInput.trim())
    setEnabled(true)
    connectionDialog.current?.close()
  }

  return (
    <>
      <div className="dashboard">
        <aside className="page-rail left-rail" aria-label="默认地图">
          <form className="default-topic-form" onSubmit={applyDefault}>
            <label htmlFor="default-topic">默认 topic</label>
            <input id="default-topic" className="compact-control" type="text" required pattern={topicPattern}
              value={defaultDraft} title={defaultDraft} autoComplete="off" spellCheck={false}
              onChange={(event) => { setDefaultDraft(event.currentTarget.value); setDefaultStatus('') }} />
            <button className="button quiet" type="submit">应用</button>
            {defaultStatus && <p className="default-status" role="status">{defaultStatus}</p>}
          </form>
        </aside>

        <main className="workspace" aria-label="地图工作区">
          {maps.map(({ id, topic, size }) => (
            <MapPanel key={id} topic={topic} topics={choices} isPath={pathTopics.includes(topic)}
              url={url} enabled={enabled} size={size} onResize={(next) => setMapSize(id, next)}
              onChangeTopic={(next) => setMapTopic(id, next)} onAddTopic={addTopic}
              onRemove={() => setMaps((current) => current.filter((map) => map.id !== id))} />
          ))}
        </main>

        <aside className="page-rail right-rail" aria-label="地图与连接操作">
          <button className="button add-map" type="button" onClick={addMap}>
            <span aria-hidden="true">+</span> 新增地图
          </button>
          <button className={`connection-badge ${statusClass}`} type="button" title="连接设置"
            onClick={() => connectionDialog.current?.showModal()}>
            <span aria-hidden="true" />{statusText}
          </button>
        </aside>
      </div>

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
