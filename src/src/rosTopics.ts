import { useEffect, useState } from 'react'
import type { CloudSource, Connection } from './cloudWorker'

export const defaultTopic = '/aft_pgo_map_0'
const fastLioTopic = '/cloud_registered'
const knownTopics = [defaultTopic, fastLioTopic]

export function cloudSource(topic: string): CloudSource | null {
  if (!topic) return null
  if (topic === fastLioTopic) return { topic, pathTopic: '/path', mode: 'scans' }
  const pgo = topic.match(/^(.*\/aft_pgo)_map(_\d+)?$/)
  const pathTopic = pgo ? pgo[1] + '_path' + (pgo[2] ?? '') : undefined
  return { topic, pathTopic, mode: 'snapshot' }
}

export function useRosTopics(url: string, enabled: boolean) {
  const [topics, setTopics] = useState(knownTopics)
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
    setTopics(knownTopics)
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
          setTopics((previous) => {
            const next = [...new Set([...knownTopics, ...pointTopics.sort()])]
            return previous.length === next.length && previous.every((name, i) => name === next[i]) ? previous : next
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

  return { topics, connection, discoveryError }
}
