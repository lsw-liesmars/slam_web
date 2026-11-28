/// <reference lib="webworker" />

import { CloudBuffer } from './cloudBuffer'
import { prepareCloud, type HeightLimits, type RenderCloud } from './cloudRenderData'
import { decodePointCloud, defaultPointLimit, type PointLimit } from './pointCloud'
import { decodeTrajectory, exportTrajectoryTxt, type PathMessage, type Trajectory } from './trajectory'

export type Connection = 'connecting' | 'connected' | 'retrying' | 'disconnected'
export type MapSource = { topic: string; kind: 'cloud'; heights: HeightLimits } | { topic: string; kind: 'path' }
type Settings = { url: string; enabled: boolean; sources: MapSource[]; limit: PointLimit }
export type CloudWorkerRequest =
  | ({ type: 'configure' } & Settings)
  | { type: 'export-cloud'; topic?: string; url: string }
  | { type: 'export-trajectory'; topic: string; url: string }
type CloudUpdate = { topic: string; cloud: RenderCloud }
type Event =
  | { type: 'connection'; connection: Connection }
  | { type: 'clouds'; updates: CloudUpdate[] }
  | { type: 'trajectory'; topic: string; trajectory: Trajectory }
  | { type: 'export'; filename: string; blob: Blob }
  | { type: 'error'; topic: string | null; error: string }
export type CloudWorkerEvent = Event & { url: string }

type CloudDataset = { buffer: CloudBuffer; revision: number }
type PathDataset = { trajectory: Trajectory; message: PathMessage }
type Sample = { revision: number; budget: number; heights: HeightLimits }

const worker = self as unknown as DedicatedWorkerGlobalScope
const clouds = new Map<string, CloudDataset>()
const paths = new Map<string, PathDataset>()
const samples = new Map<string, Sample>()
const renderInterval = 150
let settings: Settings = { url: '', enabled: false, sources: [], limit: defaultPointLimit }
let active = new Map<string, MapSource>()
let socket: WebSocket | null = null
let openTimer: ReturnType<typeof setTimeout> | undefined
let retryTimer: ReturnType<typeof setTimeout> | undefined
let renderTimer: ReturnType<typeof setTimeout> | undefined
let lastRender = -Infinity

function key(topic: string, url = settings.url) {
  return JSON.stringify([url, topic])
}

function send(event: Event, transfer: Transferable[] = []) {
  worker.postMessage({ ...event, url: settings.url } satisfies CloudWorkerEvent, transfer)
}

function render() {
  clearTimeout(renderTimer)
  renderTimer = undefined
  lastRender = performance.now()
  const layers = settings.sources.flatMap((source) => {
    const data = source.kind === 'cloud' ? clouds.get(key(source.topic)) : undefined
    return source.kind === 'cloud' && data ? [{ source, data }] : []
  }).sort((a, b) => a.data.buffer.storedPoints - b.data.buffer.storedPoints)
  const updates: CloudUpdate[] = []
  const transfer: Transferable[] = []
  let remaining: number = settings.limit

  // Give smaller clouds their full share first, then split the remaining budget.
  layers.forEach(({ source, data }, i) => {
    const { topic, heights } = source
    const budget = Math.min(data.buffer.storedPoints, Math.floor(remaining / (layers.length - i)))
    remaining -= budget
    const sample = samples.get(topic)
    if (sample?.revision === data.revision && sample.budget === budget
      && sample.heights[0] === heights[0] && sample.heights[1] === heights[1]) return
    const cloud = data.buffer.display(budget)
    if (!cloud) return
    const prepared = prepareCloud(cloud, heights)
    samples.set(topic, { revision: data.revision, budget, heights })
    updates.push({ topic, cloud: prepared })
    transfer.push(prepared.positions.buffer, prepared.colors.buffer)
  })

  if (updates.length) send({ type: 'clouds', updates }, transfer)
}

function sendTrajectory(topic: string, trajectory: Trajectory) {
  const positions = trajectory.positions.slice()
  send({ type: 'trajectory', topic, trajectory: { ...trajectory, positions } }, [positions.buffer])
}

function subscribe(connection: WebSocket, source: MapSource) {
  connection.send(JSON.stringify({
    op: 'subscribe',
    id: 'mrdr:' + source.topic,
    topic: source.topic,
    type: source.kind === 'cloud' ? 'sensor_msgs/PointCloud2' : 'nav_msgs/Path',
    compression: 'none',
    throttle_rate: source.topic === '/cloud_registered' && source.kind === 'cloud' ? 0 : 150,
    queue_length: 1,
  }))
}

function stopConnection() {
  clearTimeout(openTimer)
  clearTimeout(retryTimer)
  retryTimer = undefined
  const connection = socket
  socket = null
  connection?.close()
}

function connect() {
  send({ type: 'connection', connection: 'connecting' })
  try {
    const connection = new WebSocket(settings.url)
    socket = connection
    openTimer = setTimeout(() => connection.close(), 5000)
    connection.onopen = () => {
      if (socket !== connection) return
      clearTimeout(openTimer)
      send({ type: 'connection', connection: 'connected' })
      active.forEach((source) => subscribe(connection, source))
    }

    connection.onmessage = ({ data: payload }) => {
      if (socket !== connection || typeof payload !== 'string') return
      let topic = ''
      try {
        const envelope = JSON.parse(payload)
        if (envelope.op === 'status' && envelope.level === 'error') {
          const name = typeof envelope.id === 'string' ? envelope.id.replace(/^mrdr:/, '') : ''
          send({ type: 'error', topic: active.has(name) ? name : '', error: String(envelope.msg) })
          return
        }
        if (envelope.op !== 'publish') return
        topic = envelope.topic
        const source = active.get(topic)
        if (!source) return

        if (source.kind === 'cloud') {
          const cloud = decodePointCloud(envelope.msg)
          const id = key(topic)
          const data = clouds.get(id) ?? { buffer: new CloudBuffer(), revision: 0 }
          data.buffer.add(cloud, topic !== '/cloud_registered')
          data.revision++
          clouds.set(id, data)
          const delay = renderInterval - (performance.now() - lastRender)
          if (delay <= 0) render()
          else if (renderTimer === undefined) renderTimer = setTimeout(render, delay)
        } else {
          const id = key(topic)
          const trajectory = decodeTrajectory(envelope.msg)
          paths.set(id, { trajectory, message: envelope.msg })
          sendTrajectory(topic, trajectory)
        }
      } catch (error) {
        send({ type: 'error', topic, error: error instanceof Error ? error.message : '收到无法解析的消息' })
      }
    }

    connection.onclose = () => {
      if (socket !== connection) return
      socket = null
      clearTimeout(openTimer)
      send({ type: 'connection', connection: 'retrying' })
      retryTimer = setTimeout(() => {
        retryTimer = undefined
        connect()
      }, 2000)
    }
  } catch {
    send({ type: 'connection', connection: 'disconnected' })
    send({ type: 'error', topic: '', error: 'WebSocket 地址无效' })
  }
}

function configure(next: Settings) {
  if (settings.url === next.url && settings.enabled === next.enabled && settings.limit === next.limit
    && settings.sources.length === next.sources.length && settings.sources.every((source, i) => {
      const other = next.sources[i]
      return source.topic === other.topic && (source.kind === 'path' ? other.kind === 'path'
        : other.kind === 'cloud' && source.heights[0] === other.heights[0] && source.heights[1] === other.heights[1])
    })) return

  const urlChanged = settings.url !== next.url
  const previous = active
  if (urlChanged || !next.enabled || !next.sources.length) stopConnection()
  if (urlChanged) samples.clear()
  settings = next
  active = new Map(next.sources.map((source) => [source.topic, source]))

  previous.forEach((source, topic) => {
    if (active.get(topic)?.kind === source.kind) return
    samples.delete(topic)
    if (socket?.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ op: 'unsubscribe', id: 'mrdr:' + topic, topic }))
    }
  })
  active.forEach((source, topic) => {
    if (!urlChanged && previous.get(topic)?.kind === source.kind) return
    if (socket?.readyState === WebSocket.OPEN) subscribe(socket, source)
    const data = source.kind === 'path' ? paths.get(key(topic)) : undefined
    if (data) sendTrajectory(topic, data.trajectory)
  })
  render()

  if (!next.enabled || !active.size) send({ type: 'connection', connection: 'disconnected' })
  else if (!socket && retryTimer === undefined) connect()
}

function topicFilename(topic: string) {
  return topic.replace(/^\/+/, '').replaceAll('/', '_')
}

worker.onmessage = ({ data }: MessageEvent<CloudWorkerRequest>) => {
  if (data.type === 'configure') {
    configure(data)
    return
  }
  if (data.url !== settings.url) return

  const { topic } = data
  try {
    if (data.type === 'export-trajectory') {
      if (active.get(data.topic)?.kind !== 'path') return
      const path = paths.get(key(data.topic))
      if (!path?.trajectory.poseCount) return
      const blob = exportTrajectoryTxt(path.message, path.trajectory.frame)
      send({ type: 'export', filename: `${topicFilename(data.topic)}.txt`, blob })
      return
    }

    const buffers: CloudBuffer[] = []
    for (const source of active.values()) {
      if (source.kind !== 'cloud' || (topic !== undefined && source.topic !== topic)) continue
      const buffer = clouds.get(key(source.topic))?.buffer
      if (buffer) buffers.push(buffer)
    }
    const blob = CloudBuffer.exportPcd(buffers)
    if (blob) send({ type: 'export', filename: topic ? `${topicFilename(topic)}.pcd` : 'all_clouds.pcd', blob })
  } catch (error) {
    const label = data.type === 'export-cloud' ? '保存点云失败' : '保存轨迹失败'
    send({ type: 'error', topic: topic ?? null, error: error instanceof Error ? `${label}：${error.message}` : label })
  }
}
