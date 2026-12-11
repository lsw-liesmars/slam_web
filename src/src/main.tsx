/// <reference types="vite/client" />

import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { LocalFilePreviews } from './LocalFilePreviews'
import { makeTopicRow, MapPanel, topicFields, type MapSize, type TopicRow } from './MapPanel'
import { firstTopic, guessTopicKind, topicPattern, useRosTopics, type TopicKind } from './rosTopics'
import './styles.css'

const defaultUrl = 'ws://127.0.0.1:9090'
const statuses = {
  connecting: ['正在连接', 'pending'],
  retrying: ['等待重连', 'pending'],
  disconnected: ['连接已断开', 'offline'],
  connected: ['ROS 已连接', 'online'],
}

const defaultTopicKey = 'mrdr-default-topic'
const defaultFrameKey = 'mrdr-default-frame'
const defaultFrameOptions = ['camera_init', 'world']

function readDefaultTopic() {
  try {
    const saved = localStorage.getItem(defaultTopicKey)
    if (saved && new RegExp(`^${topicPattern}$`).test(saved)) return saved
  } catch {
    // The first topic also works when browser storage is unavailable.
  }
  return firstTopic
}

function readDefaultFrame() {
  try {
    const saved = localStorage.getItem(defaultFrameKey)?.trim().replace(/^\/+/, '')
    if (saved) return saved
  } catch {
    // The default frame also works when browser storage is unavailable.
  }
  return defaultFrameOptions[0]
}

function placeDefaultTopic(rows: TopicRow[], topic: string, kind: TopicKind) {
  return rows.map((row, index) => {
    const cloudTopic = row.cloudTopic === topic ? '' : row.cloudTopic
    const pathTopic = row.pathTopic === topic ? '' : row.pathTopic
    return index === 0 ? { ...row, cloudTopic, pathTopic, [topicFields[kind]]: topic }
      : { ...row, cloudTopic, pathTopic }
  })
}

type MapLayout = { id: number; rows: TopicRow[]; size?: MapSize }
type WidthSnapshot = { width: number; cards: Map<number, { width: number; gap: number }> }
type RosDashboardHandle = { resetMapWidths: () => void }

function resetMapWidth(map: MapLayout): MapLayout {
  return map.size?.width === undefined ? map : { ...map, size: { height: map.size.height } }
}

function RosDashboard({ rail, workspace, ref }: {
  rail: HTMLElement
  workspace: RefObject<HTMLElement | null>
  ref: Ref<RosDashboardHandle>
}) {
  const [defaultTopic, setDefaultTopic] = useState(readDefaultTopic)
  const [defaultDraft, setDefaultDraft] = useState(defaultTopic)
  const [defaultFrame, setDefaultFrame] = useState(readDefaultFrame)
  const [frameChoice, setFrameChoice] = useState(() => defaultFrameOptions.includes(defaultFrame) ? defaultFrame : '')
  const [frameDraft, setFrameDraft] = useState(frameChoice ? '' : defaultFrame)
  const [defaultStatus, setDefaultStatus] = useState('')
  const [maps, setMaps] = useState<MapLayout[]>(() => [
    { id: 0, rows: placeDefaultTopic([makeTopicRow(0)], defaultTopic, guessTopicKind(defaultTopic)) },
  ])
  const nextId = useRef(1)
  const widthSnapshot = useRef<WidthSnapshot | null>(null)
  const [leftCollapsed, setLeftCollapsed] = useState(false)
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

  useImperativeHandle(ref, () => ({
    resetMapWidths: () => setMaps((current) => current.map(resetMapWidth)),
  }), [])

  function toggleRail() {
    const element = workspace.current
    if (element && maps.some((map) => map.size?.width !== undefined)) {
      const boxes = new Map<number, DOMRect>()
      const rowCounts = new Map<number, number>()
      for (const card of element.querySelectorAll<HTMLElement>('.map-card[data-docked="true"]')) {
        const box = card.getBoundingClientRect()
        rowCounts.set(box.top, (rowCounts.get(box.top) ?? 0) + 1)
        if (card.dataset.mapId !== undefined) boxes.set(Number(card.dataset.mapId), box)
      }
      const gap = Number.parseFloat(getComputedStyle(element).columnGap)
      const cards: WidthSnapshot['cards'] = new Map()
      maps.forEach((map) => {
        const box = boxes.get(map.id)
        if (!box || map.size?.width === undefined) return
        cards.set(map.id, { width: box.width, gap: ((rowCounts.get(box.top) ?? 1) - 1) * gap })
      })
      widthSnapshot.current = { width: element.getBoundingClientRect().width, cards }
    }
    setLeftCollapsed((current) => !current)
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
  }, [leftCollapsed])

  function addMap() {
    const id = nextId.current++
    setMaps((current) => [
      ...current.map(resetMapWidth),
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
    const frame = (frameChoice || frameDraft).trim().replace(/^\/+/, '')
    if (!frame) {
      setDefaultStatus('请输入默认坐标系')
      return
    }
    if (!topic) return
    setDefaultTopic(topic)
    setDefaultFrame(frame)
    if (!frameChoice) setFrameDraft(frame)
    addTopic(topic)
    const kind = kinds[topic] ?? guessTopicKind(topic)
    if (!maps.length) {
      setMaps([{ id: nextId.current++, rows: placeDefaultTopic([makeTopicRow(0)], topic, kind) }])
    } else if (topic !== defaultTopic || frame === defaultFrame) {
      setMapRows(maps[0].id, (rows) => placeDefaultTopic(rows, topic, kind))
    }

    try {
      localStorage.setItem(defaultTopicKey, topic)
      localStorage.setItem(defaultFrameKey, frame)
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
      {createPortal(
        <>
          <div className="rail-heading">
            <button id="left-rail-connection" className={`connection-badge ${statusClass}`} type="button" title="连接设置"
              hidden={leftCollapsed} onClick={() => connectionDialog.current?.showModal()}>
              <span aria-hidden="true" />{statusText}
            </button>
            <button className="button quiet icon-button rail-toggle" type="button"
              aria-controls="left-rail-connection left-rail-controls" aria-expanded={!leftCollapsed}
              aria-label={leftCollapsed ? '展开左侧栏' : '收起左侧栏'}
              title={leftCollapsed ? '展开左侧栏' : '收起左侧栏'} onClick={toggleRail}>
              <span aria-hidden="true">{leftCollapsed ? '›' : '‹'}</span>
            </button>
          </div>
          <div id="left-rail-controls" className="rail-actions" hidden={leftCollapsed}>
            <button className="button add-map" type="button" onClick={addMap}>
              <span aria-hidden="true">+</span> 新增地图
            </button>
            <form className="default-topic-form" onSubmit={applyDefault}>
              <label htmlFor="default-topic">默认 topic</label>
              <input id="default-topic" className="compact-control" type="text" required pattern={topicPattern}
                value={defaultDraft} title={defaultDraft} autoComplete="off" spellCheck={false}
                onChange={(event) => { setDefaultDraft(event.currentTarget.value); setDefaultStatus('') }} />
              <label htmlFor="default-frame">默认坐标系</label>
              <select id="default-frame" className="compact-control" value={frameChoice}
                onChange={(event) => { setFrameChoice(event.currentTarget.value); setDefaultStatus('') }}>
                {defaultFrameOptions.map((frame) => <option key={frame} value={frame}>{frame}</option>)}
                <option value="">手动输入…</option>
              </select>
              {!frameChoice && (
                <input className="compact-control" type="text" required aria-label="自定义默认坐标系"
                  placeholder="输入坐标系名称" value={frameDraft} title={frameDraft} autoComplete="off" spellCheck={false}
                  onChange={(event) => { setFrameDraft(event.currentTarget.value); setDefaultStatus('') }} />
              )}
              <button className="button quiet" type="submit">应用</button>
              {defaultStatus && <p className="default-status" role="status">{defaultStatus}</p>}
            </form>
          </div>
        </>, rail,
      )}

      {maps.map(({ id, rows, size }) => (
        <MapPanel key={id} id={id} rows={rows} topics={choices} topicKinds={kinds} defaultFrame={defaultFrame}
          url={url} enabled={enabled} size={size} onResize={(next) => setMapSize(id, next)}
          onChangeRows={(update) => setMapRows(id, update)} onAddTopic={addTopic}
          onRemove={() => setMaps((current) => current.filter((map) => map.id !== id))} />
      ))}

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

function App() {
  const [rosEnabled, setRosEnabled] = useState(false)
  const [rail, setRail] = useState<HTMLElement | null>(null)
  const workspace = useRef<HTMLElement>(null)
  const rosDashboard = useRef<RosDashboardHandle>(null)

  useEffect(() => {
    if (!import.meta.env.DEV) return
    const mode = new EventSource('/__ros_mode')
    mode.onmessage = ({ data }) => setRosEnabled(data === 'true')
    mode.onerror = () => setRosEnabled(false)
    return () => mode.close()
  }, [])

  return (
    <div className="app">
      <div className={rosEnabled ? 'dashboard' : undefined}>
        {rosEnabled && <aside className="left-rail" aria-label="地图与 ROS 设置" ref={setRail} />}
        <main className="workspace" ref={workspace} aria-label="地图工作区">
          {rosEnabled && rail && <RosDashboard rail={rail} workspace={workspace} ref={rosDashboard} />}
          {!rosEnabled && (
            <p className="file-preview-home">拖入 PCD、PLY、NPZ、NPY 点云或 TXT 轨迹文件以预览</p>
          )}
          <LocalFilePreviews onDock={() => rosDashboard.current?.resetMapWidths()} />
        </main>
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
