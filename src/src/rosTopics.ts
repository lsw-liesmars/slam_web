import { useEffect, useState } from 'react'
import type { Connection } from './cloudWorker'

export const firstTopic = '/cloud_registered'
export const topicPattern = '/[A-Za-z0-9_]+(/[A-Za-z0-9_]+)*'
export type TopicKind = 'cloud' | 'path'
const knownTopics = ['/cloud_registered', '/path', ...[0, 1, 2].flatMap((id) => [
  `/aft_pgo_map_${id}`, `/aft_pgo_path_${id}`,
])]

export function guessTopicKind(topic: string): TopicKind {
  return /(?:^|\/)(?:aft_pgo_path|odom_path|path)(?:_.*)?$/.test(topic) ? 'path' : 'cloud'
}

export function useRosTopics(url: string, enabled: boolean) {
  const [discovered, setDiscovered] = useState({ url, names: knownTopics, kinds: {} as Record<string, TopicKind> })
  const [connection, setConnection] = useState<Connection>(enabled ? 'connecting' : 'disconnected')
  const [discoveryError, setDiscoveryError] = useState('')

  useEffect(() => {
    setDiscoveryError('')
    if (!enabled) {
      setConnection('disconnected')
      return
    }

    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let poll: ReturnType<typeof setInterval> | undefined
    let openTimer: ReturnType<typeof setTimeout> | undefined
    let replyTimer: ReturnType<typeof setTimeout> | undefined
    const service = '/rosapi/topics'
    const failure = '无法读取 ROS topic 列表。可以选择已知话题或手动输入。'
    setDiscovered((current) => current.url === url ? current : { url, names: knownTopics, kinds: {} })
    setConnection('connecting')

    function connect() {
      let active: WebSocket
      try {
        active = new WebSocket(url)
      } catch {
        setConnection('disconnected')
        setDiscoveryError('WebSocket 地址无效。')
        return
      }
      socket = active
      openTimer = setTimeout(() => active.close(), 5000)
      let requestNumber = 0
      let requestId = ''
      const request = () => {
        if (active.readyState !== WebSocket.OPEN) return
        requestId = 'mrdr-topics-' + ++requestNumber
        active.send(JSON.stringify({ op: 'call_service', service, id: requestId }))
        clearTimeout(replyTimer)
        replyTimer = setTimeout(() => setDiscoveryError(failure), 3000)
      }

      active.onopen = () => {
        if (socket !== active) return
        clearTimeout(openTimer)
        setConnection('connected')
        request()
        poll = setInterval(request, 5000)
      }
      active.onmessage = ({ data }) => {
        if (socket !== active || typeof data !== 'string') return
        try {
          const response = JSON.parse(data)
          if (response.id !== requestId) return
          if (response.op === 'status' && response.level === 'error') {
            clearTimeout(replyTimer)
            setDiscoveryError(failure)
          }
          if (response.op !== 'service_response' || response.service !== service) return
          clearTimeout(replyTimer)
          const { topics: names, types } = response.values ?? {}
          if (response.result === false || !Array.isArray(names) || !Array.isArray(types)) {
            setDiscoveryError(failure)
            return
          }
          const kinds: Record<string, TopicKind> = {}
          names.forEach((name, index) => {
            if (typeof name !== 'string') return
            if (types[index] === 'sensor_msgs/PointCloud2') kinds[name] = 'cloud'
            if (types[index] === 'nav_msgs/Path') kinds[name] = 'path'
          })
          const topics = [...new Set([...knownTopics, ...Object.keys(kinds).sort()])]
          setDiscovered((current) => {
            const knownKinds = { ...(current.url === url ? current.kinds : {}), ...kinds }
            if (current.url === url && current.names.length === topics.length && current.names.every((name, i) => name === topics[i])
              && Object.entries(kinds).every(([name, kind]) => current.kinds[name] === kind)) return current
            return { url, names: topics, kinds: knownKinds }
          })
          setDiscoveryError('')
        } catch {
          setDiscoveryError(failure)
        }
      }
      active.onclose = () => {
        if (socket !== active) return
        clearTimeout(openTimer)
        clearTimeout(replyTimer)
        clearInterval(poll)
        setConnection('retrying')
        retry = setTimeout(connect, 2000)
      }
    }

    connect()
    return () => {
      clearTimeout(retry)
      clearTimeout(openTimer)
      clearTimeout(replyTimer)
      clearInterval(poll)
      const active = socket
      socket = null
      active?.close()
    }
  }, [url, enabled])

  return { topics: discovered.names, topicKinds: discovered.kinds, connection, discoveryError }
}
