import { useEffect, useState } from 'react'
import type { CloudSource, Connection } from './cloudWorker'

export const firstTopic = '/aft_pgo_path_0'
export const topicPattern = '/[A-Za-z0-9_]+(/[A-Za-z0-9_]+)*'
const fastLioTopic = '/cloud_registered'
const knownTopics = ['/aft_pgo_map_0', firstTopic, fastLioTopic, '/path']

export function cloudSource(topic: string, isPath: boolean): CloudSource | null {
  if (!topic) return null
  if (topic === fastLioTopic || topic === '/path') {
    return { topic: fastLioTopic, pathTopic: '/path', mode: 'scans' }
  }
  const pgo = topic.match(/^(.*\/aft_pgo)_(?:map|path)(_\d+)?$/)
  if (pgo) {
    const suffix = pgo[2] ?? ''
    return { topic: pgo[1] + '_map' + suffix, pathTopic: pgo[1] + '_path' + suffix, mode: 'snapshot' }
  }
  return { ...(isPath ? { pathTopic: topic } : { topic }), mode: 'snapshot' }
}

export function useRosTopics(url: string, enabled: boolean) {
  const [discovered, setDiscovered] = useState({ url, names: knownTopics, paths: [] as string[] })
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
    setDiscovered((current) => current.url === url ? current : { url, names: knownTopics, paths: [] })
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
          const pointTopics = names.filter((name, index): name is string =>
            typeof name === 'string' && types[index] === 'sensor_msgs/PointCloud2')
          const paths = names.filter((name, index): name is string =>
            typeof name === 'string' && types[index] === 'nav_msgs/Path').sort()
          const topics = [...new Set([...knownTopics, ...[...pointTopics, ...paths].sort()])]
          setDiscovered((current) => {
            const knownPaths = [...new Set([...current.paths, ...paths])]
            if (current.paths.length === knownPaths.length && current.names.length === topics.length
              && current.names.every((name, i) => name === topics[i])) return current
            return { url, names: topics, paths: knownPaths }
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

  return { topics: discovered.names, pathTopics: discovered.paths, connection, discoveryError }
}
