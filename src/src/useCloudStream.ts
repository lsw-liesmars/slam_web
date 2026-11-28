import { useEffect, useRef, useState } from 'react'
import type { HeightLimits, RenderCloud } from './cloudRenderData'
import type { CloudSource, CloudWorkerEvent, CloudWorkerRequest, Connection } from './cloudWorker'
import type { PointLimit } from './pointCloud'
import type { Trajectory } from './trajectory'

type Stream = {
  connection: Connection
  cloud: RenderCloud | null
  trajectory: Trajectory | null
  error: string
}

const initialStream: Stream = { connection: 'connecting', cloud: null, trajectory: null, error: '' }

function savePcd(blob: Blob, topic: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = topic.replace(/^\/+/, '').replaceAll('/', '_') + '.pcd'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function useCloudStream(
  url: string, source: CloudSource | null, enabled: boolean, limit: PointLimit, heights: HeightLimits,
) {
  const selectionKey = JSON.stringify([url, source?.topic, source?.pathTopic, enabled])
  const startingConnection = source && enabled ? 'connecting' : 'disconnected'
  const [stream, setStream] = useState<Stream & { selectionKey?: string }>(initialStream)
  const currentWorker = useRef<Worker | null>(null)
  const active = useRef({ id: 0, topic: '' })
  const settings = useRef({ limit, heights })

  useEffect(() => {
    const worker = new Worker(new URL('./cloudWorker.ts', import.meta.url), { type: 'module' })
    currentWorker.current = worker
    worker.onmessage = ({ data }: MessageEvent<CloudWorkerEvent>) => {
      if (data.id !== active.current.id) return
      switch (data.type) {
        case 'connection':
          setStream((current) => ({ ...current, connection: data.connection, error: '' }))
          break
        case 'cloud':
          setStream((current) => ({ ...current, cloud: data.cloud, error: '' }))
          break
        case 'trajectory':
          setStream((current) => ({ ...current, trajectory: data.trajectory }))
          break
        case 'export':
          savePcd(data.blob, active.current.topic)
          break
        case 'error':
          setStream((current) => ({ ...current, error: data.error }))
          break
      }
    }
    worker.onerror = () => {
      setStream((current) => ({ ...current, connection: 'disconnected', error: '点云后台线程运行失败' }))
    }
    return () => {
      worker.terminate()
      currentWorker.current = null
    }
  }, [])

  useEffect(() => {
    settings.current = { limit, heights }
    currentWorker.current?.postMessage({
      type: 'settings', id: active.current.id, settings: settings.current,
    } satisfies CloudWorkerRequest)
  }, [limit, heights])

  useEffect(() => {
    active.current = { id: active.current.id + 1, topic: source?.topic ?? '' }
    setStream({ ...initialStream, connection: startingConnection, selectionKey })
    currentWorker.current?.postMessage(source ? {
      type: 'select', id: active.current.id, url, source, enabled, settings: settings.current,
    } satisfies CloudWorkerRequest : { type: 'clear' } satisfies CloudWorkerRequest)
  }, [url, source, enabled, selectionKey, startingConnection])

  function exportCloud() {
    currentWorker.current?.postMessage({ type: 'export', id: active.current.id } satisfies CloudWorkerRequest)
  }

  const selectedStream = stream.selectionKey === selectionKey ? stream : { ...initialStream, connection: startingConnection }
  return { ...selectedStream, exportCloud }
}
