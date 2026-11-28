import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { makeTopicRow, MapPanel, type MapSize, type TopicRow } from './MapPanel'
import { firstTopic, topicPattern, useRosTopics, type TopicKind } from './rosTopics'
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

type MapLayout = { id: number; rows: TopicRow[]; size?: MapSize }
type Rail = 'left' | 'right'
type WidthSnapshot = { width: number; cards: Map<number, { width: number; gap: number }> }

function App() {
  const [defaultDraft, setDefaultDraft] = useState(readDefaultTopic)
  const [defaultStatus, setDefaultStatus] = useState('')
  const [maps, setMaps] = useState<MapLayout[]>(() => [{ id: 0, rows: [makeTopicRow(0, defaultDraft)] }])
  const nextId = useRef(1)
  const workspace = useRef<HTMLElement>(null)
  const widthSnapshot = useRef<WidthSnapshot | null>(null)
  const [collapsed, setCollapsed] = useState({ left: false, right: false })
  const connectionDialog = useRef<HTMLDialogElement>(null)
  const [urlInput, setUrlInput] = useState(defaultUrl)
  const [url, setUrl] = useState(defaultUrl)
  const [enabled, setEnabled] = useState(true)
  const [manualTopics, setManualTopics] = useState<string[]>([])
  const [manualKinds, setManualKinds] = useState<Record<string, TopicKind>>({})
  const { topics, topicKinds, connection, discoveryError } = useRosTopics(url, enabled)
  const choices = useMemo(() => [...new Set([...topics, ...manualTopics])], [topics, manualTopics])
  const kinds = useMemo(() => ({ ...manualKinds, ...topicKinds }), [manualKinds, topicKinds])
  const [statusText, statusClass] = statuses[connection]

  function toggleRail(side: Rail) {
    const element = workspace.current
    if (element && maps.some((map) => map.size?.width !== undefined)) {
      const boxes = Array.from(element.children, (card) => card.getBoundingClientRect())
      const rowCounts = new Map<number, number>()
      for (const { top } of boxes) rowCounts.set(top, (rowCounts.get(top) ?? 0) + 1)
      const gap = Number.parseFloat(getComputedStyle(element).columnGap)
      const cards: WidthSnapshot['cards'] = new Map()
      maps.forEach((map, index) => {
        const box = boxes[index]
        if (!box || map.size?.width === undefined) return
        cards.set(map.id, { width: box.width, gap: ((rowCounts.get(box.top) ?? 1) - 1) * gap })
      })
      widthSnapshot.current = { width: element.getBoundingClientRect().width, cards }
    }
    setCollapsed((current) => ({ ...current, [side]: !current[side] }))
  }

  useLayoutEffect(() => {
    const previous = widthSnapshot.current
    widthSnapshot.current = null
    const width = workspace.current?.getBoundingClientRect().width
    if (!previous || !width || width === previous.width) return
    setMaps((current) => current.map((map) => {
      const card = previous.cards.get(map.id)
      if (!card || previous.width <= card.gap) return map
      const scaled = card.width * (width - card.gap) / (previous.width - card.gap)
      return { ...map, size: { ...map.size, width: scaled } }
    }))
  }, [collapsed])

  function addMap() {
    const id = nextId.current++
    setMaps((current) => [
      ...current.map((map) => map.size?.width === undefined ? map : { ...map, size: { height: map.size.height } }),
      { id, rows: [makeTopicRow(0)] },
    ])
  }

  function addTopic(topic: string, kind?: TopicKind) {
    setManualTopics((current) => current.includes(topic) ? current : [...current, topic])
    if (kind) setManualKinds((current) => ({ ...current, [topic]: kind }))
  }

  function setMapRows(id: number, update: (current: TopicRow[]) => TopicRow[]) {
    setMaps((current) => current.map((map) => map.id === id ? { ...map, rows: update(map.rows) } : map))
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
      setMapRows(maps[0].id, ([first, ...rest]) => [
        { ...first, topic }, ...rest.filter((row) => row.topic !== topic),
      ])
    } else {
      setMaps([{ id: nextId.current++, rows: [makeTopicRow(0, topic)] }])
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
      <div className="dashboard" data-left-collapsed={collapsed.left} data-right-collapsed={collapsed.right}>
        <aside className="page-rail left-rail" aria-label="默认地图">
          <button className="button quiet icon-button rail-toggle" type="button"
            aria-controls="left-rail-controls" aria-expanded={!collapsed.left}
            aria-label={collapsed.left ? '展开左侧栏' : '收起左侧栏'}
            title={collapsed.left ? '展开左侧栏' : '收起左侧栏'} onClick={() => toggleRail('left')}>
            <span aria-hidden="true">{collapsed.left ? '›' : '‹'}</span>
          </button>
          <form id="left-rail-controls" className="default-topic-form" hidden={collapsed.left} onSubmit={applyDefault}>
            <label htmlFor="default-topic">默认 topic</label>
            <input id="default-topic" className="compact-control" type="text" required pattern={topicPattern}
              value={defaultDraft} title={defaultDraft} autoComplete="off" spellCheck={false}
              onChange={(event) => { setDefaultDraft(event.currentTarget.value); setDefaultStatus('') }} />
            <button className="button quiet" type="submit">应用</button>
            {defaultStatus && <p className="default-status" role="status">{defaultStatus}</p>}
          </form>
        </aside>

        <main className="workspace" ref={workspace} aria-label="地图工作区">
          {maps.map(({ id, rows, size }) => (
            <MapPanel key={id} rows={rows} topics={choices} topicKinds={kinds}
              url={url} enabled={enabled} size={size} onResize={(next) => setMapSize(id, next)}
              onChangeRows={(update) => setMapRows(id, update)} onAddTopic={addTopic}
              onRemove={() => setMaps((current) => current.filter((map) => map.id !== id))} />
          ))}
        </main>

        <aside className="page-rail right-rail" aria-label="地图与连接操作">
          <button className="button quiet icon-button rail-toggle" type="button"
            aria-controls="right-rail-controls" aria-expanded={!collapsed.right}
            aria-label={collapsed.right ? '展开右侧栏' : '收起右侧栏'}
            title={collapsed.right ? '展开右侧栏' : '收起右侧栏'} onClick={() => toggleRail('right')}>
            <span aria-hidden="true">{collapsed.right ? '‹' : '›'}</span>
          </button>
          <div id="right-rail-controls" className="rail-actions" hidden={collapsed.right}>
            <button className="button add-map" type="button" onClick={addMap}>
              <span aria-hidden="true">+</span> 新增地图
            </button>
            <button className={`connection-badge ${statusClass}`} type="button" title="连接设置"
              onClick={() => connectionDialog.current?.showModal()}>
              <span aria-hidden="true" />{statusText}
            </button>
          </div>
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
