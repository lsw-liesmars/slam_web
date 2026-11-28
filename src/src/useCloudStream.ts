import { useEffect, useState } from 'react'
import { decodePointCloud, type PointCloud } from './pointCloud'

type Connection = 'connecting' | 'connected' | 'retrying' | 'disconnected'
type Stream = { connection: Connection; cloud: PointCloud | null; error: string }

const initialStream: Stream = { connection: 'connecting', cloud: null, error: '' }

export function useCloudStream(url: string, topic: string, enabled: boolean) {
  const [stream, setStream] = useState<Stream>(initialStream)

  useEffect(() => {
    if (!enabled) {
      setStream((current) => ({ ...current, connection: 'disconnected', error: '' }))
      return
    }

    let socket: WebSocket | undefined
    let reconnect: ReturnType<typeof setTimeout> | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    const subscriptionId = 'mrdr-point-cloud'

    setStream(initialStream)

    function connect() {
      try {
        const connection = new WebSocket(url)
        socket = connection
        timeout = setTimeout(() => connection.close(), 5000)

        connection.onopen = () => {
          if (disposed) return
          clearTimeout(timeout)
          setStream((current) => ({ ...current, connection: 'connected', error: '' }))
          connection.send(JSON.stringify({
            op: 'subscribe',
            id: subscriptionId,
            topic,
            type: 'sensor_msgs/PointCloud2',
            compression: 'none',
            throttle_rate: 150,
            queue_length: 1,
          }))
        }

        connection.onmessage = ({ data }) => {
          if (disposed || typeof data !== 'string') return
          try {
            const envelope = JSON.parse(data)
            if (envelope.op === 'status' && envelope.level === 'error') {
              setStream((current) => ({ ...current, error: String(envelope.msg) }))
            }
            if (envelope.op !== 'publish' || envelope.topic !== topic) return
            const cloud = decodePointCloud(envelope.msg)
            setStream({ connection: 'connected', cloud, error: '' })
          } catch (error) {
            setStream((current) => ({
              ...current,
              error: error instanceof Error ? error.message : '收到无法解析的消息',
            }))
          }
        }

        connection.onclose = () => {
          if (disposed) return
          clearTimeout(timeout)
          setStream((current) => ({ ...current, connection: 'retrying' }))
          reconnect = setTimeout(connect, 2000)
        }
      } catch {
        setStream({ connection: 'disconnected', cloud: null, error: 'WebSocket 地址无效' })
      }
    }

    connect()

    return () => {
      disposed = true
      clearTimeout(timeout)
      clearTimeout(reconnect)
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ op: 'unsubscribe', id: subscriptionId, topic }))
      }
      socket?.close()
    }
  }, [url, topic, enabled])

  return stream
}
