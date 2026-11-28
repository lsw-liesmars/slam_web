/// <reference lib="webworker" />

import { CloudBuffer } from './cloudBuffer'
import { prepareCloud, type HeightLimits, type RenderCloud } from './cloudRenderData'
import { decodePointCloud, type PointLimit } from './pointCloud'
import { decodeTrajectory, type Trajectory } from './trajectory'

export type Connection = 'connecting' | 'connected' | 'retrying' | 'disconnected'
export type CloudSource = { topic?: string; pathTopic?: string; mode: 'scans' | 'snapshot' }
type ViewSettings = { limit: PointLimit; heights: HeightLimits }
type Selection = { id: number; url: string; source: CloudSource; enabled: boolean }
export type CloudWorkerRequest =
  | ({ type: 'select'; settings: ViewSettings } & Selection)
  | { type: 'clear' }
  | { type: 'settings'; id: number; settings: ViewSettings }
  | { type: 'export'; id: number }
type Event =
  | { type: 'connection'; connection: Connection }
  | { type: 'cloud'; cloud: RenderCloud }
  | { type: 'trajectory'; trajectory: Trajectory }
  | { type: 'export'; blob: Blob }
  | { type: 'error'; error: string }
export type CloudWorkerEvent = Event & { id: number }

const worker = self as unknown as DedicatedWorkerGlobalScope
type Dataset = { cloud: CloudBuffer; trajectory: Trajectory | null }
const datasets = new Map<string, Dataset>()
const renderInterval = 150
let stop = () => {}
let update = (_settings: ViewSettings) => {}
let exportPcd = () => {}
let activeId = 0

function select(selection: Selection, settings: ViewSettings) {
  stop()
  const { id, url, source, enabled } = selection
  activeId = id
  const key = JSON.stringify([url, source.topic, source.pathTopic])
  let dataset = datasets.get(key)
  if (!dataset) {
    dataset = { cloud: new CloudBuffer(), trajectory: null }
    datasets.set(key, dataset)
  }
  const data = dataset

  let socket: WebSocket | null = null
  let openTimer: ReturnType<typeof setTimeout> | undefined
  let retryTimer: ReturnType<typeof setTimeout> | undefined
  let renderTimer: ReturnType<typeof setTimeout> | undefined
  let lastRender = -Infinity

  function send(event: Event, transfer: Transferable[] = []) {
    worker.postMessage({ ...event, id } satisfies CloudWorkerEvent, transfer)
  }

  function render() {
    clearTimeout(renderTimer)
    renderTimer = undefined
    lastRender = performance.now()
    const cloud = data.cloud.display(settings.limit)
    if (!cloud) return
    const prepared = prepareCloud(cloud, settings.heights)
    send({ type: 'cloud', cloud: prepared }, [prepared.positions.buffer, prepared.colors.buffer])
  }

  function sendTrajectory(trajectory: Trajectory) {
    const positions = trajectory.positions.slice()
    send({ type: 'trajectory', trajectory: { ...trajectory, positions } }, [positions.buffer])
  }

  function connect() {
    try {
      const connection = new WebSocket(url)
      socket = connection
      openTimer = setTimeout(() => connection.close(), 5000)

      connection.onopen = () => {
        if (socket !== connection) return
        clearTimeout(openTimer)
        send({ type: 'connection', connection: 'connected' })
        for (const [topic, type, throttle] of [
          [source.topic, 'sensor_msgs/PointCloud2', source.mode === 'scans' ? 0 : 150],
          [source.pathTopic, 'nav_msgs/Path', 150],
        ] as const) {
          if (!topic) continue
          connection.send(JSON.stringify({
            op: 'subscribe',
            id: 'mrdr:' + topic,
            topic,
            type,
            compression: 'none',
            throttle_rate: throttle,
            queue_length: 1,
          }))
        }
      }

      connection.onmessage = ({ data: payload }) => {
        if (socket !== connection || typeof payload !== 'string') return
        try {
          const envelope = JSON.parse(payload)
          if (envelope.op === 'status' && envelope.level === 'error') {
            send({ type: 'error', error: String(envelope.msg) })
          }
          if (envelope.op !== 'publish') return

          if (envelope.topic === source.topic) {
            data.cloud.add(decodePointCloud(envelope.msg), source.mode === 'snapshot')
            const delay = renderInterval - (performance.now() - lastRender)
            if (delay <= 0) render()
            else if (renderTimer === undefined) renderTimer = setTimeout(render, delay)
          } else if (envelope.topic === source.pathTopic) {
            data.trajectory = decodeTrajectory(envelope.msg)
            sendTrajectory(data.trajectory)
          }
        } catch (error) {
          send({ type: 'error', error: error instanceof Error ? error.message : '收到无法解析的消息' })
        }
      }

      connection.onclose = () => {
        if (socket !== connection) return
        socket = null
        clearTimeout(openTimer)
        send({ type: 'connection', connection: 'retrying' })
        retryTimer = setTimeout(connect, 2000)
      }
    } catch {
      send({ type: 'connection', connection: 'disconnected' })
      send({ type: 'error', error: 'WebSocket 地址无效' })
    }
  }

  stop = () => {
    clearTimeout(openTimer)
    clearTimeout(retryTimer)
    clearTimeout(renderTimer)
    const connection = socket
    socket = null
    connection?.close()
  }
  update = (next) => {
    if (settings.limit === next.limit && settings.heights[0] === next.heights[0]
      && settings.heights[1] === next.heights[1]) return
    settings = next
    render()
  }
  exportPcd = () => {
    try {
      const blob = data.cloud.exportPcd()
      if (blob) send({ type: 'export', blob })
    } catch (error) {
      send({ type: 'error', error: error instanceof Error ? error.message : '保存点云失败' })
    }
  }

  send({ type: 'connection', connection: enabled ? 'connecting' : 'disconnected' })
  render()
  if (data.trajectory) sendTrajectory(data.trajectory)
  if (enabled) connect()
}

worker.onmessage = ({ data }: MessageEvent<CloudWorkerRequest>) => {
  if (data.type === 'select') select(data, data.settings)
  else if (data.type === 'clear') {
    stop()
    activeId = 0
  } else if (data.id === activeId) {
    if (data.type === 'settings') update(data.settings)
    else exportPcd()
  }
}
