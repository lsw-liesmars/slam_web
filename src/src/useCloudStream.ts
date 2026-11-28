import { useEffect, useRef, useState } from 'react'
import type { RenderCloud } from './cloudRenderData'
import type { CloudWorkerEvent, CloudWorkerRequest, Connection, MapSource } from './cloudWorker'
import type { PointLimit } from './pointCloud'
import type { Trajectory } from './trajectory'

type Stream = {
  url: string
  connection: Connection
  clouds: Record<string, { cloud: RenderCloud; startedAt: number }>
  paths: Record<string, { trajectory: Trajectory; startedAt: number }>
  errors: Record<string, string>
}

function initialStream(url = ''): Stream {
  return { url, connection: 'connecting', clouds: {}, paths: {}, errors: {} }
}

function savePcd(blob: Blob, topic: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = topic.replace(/^\/+/, '').replaceAll('/', '_') + '.pcd'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function useCloudStream(url: string, sources: MapSource[], enabled: boolean, limit: PointLimit) {
  const [stream, setStream] = useState(initialStream)
  const currentWorker = useRef<Worker | null>(null)
  const currentUrl = useRef(url)

  useEffect(() => {
    const worker = new Worker(new URL('./cloudWorker.ts', import.meta.url), { type: 'module' })
    currentWorker.current = worker
    worker.onmessage = ({ data }: MessageEvent<CloudWorkerEvent>) => {
      if (data.url !== currentUrl.current) return
      if (data.type === 'export') {
        savePcd(data.blob, data.topic)
        return
      }
      setStream((previous) => {
        const current = previous.url === data.url ? previous : initialStream(data.url)
        switch (data.type) {
          case 'connection':
            return { ...current, connection: data.connection, errors: {} }
          case 'clouds': {
            const clouds = { ...current.clouds }
            const errors = { ...current.errors }
            for (const update of data.updates) {
              clouds[update.topic] = update
              delete errors[update.topic]
            }
            return { ...current, clouds, errors }
          }
          case 'trajectory': {
            const errors = { ...current.errors }
            delete errors[data.topic]
            return { ...current, paths: { ...current.paths, [data.topic]: data }, errors }
          }
          case 'error':
            return { ...current, errors: { ...current.errors, [data.topic]: data.error } }
        }
      })
    }
    worker.onerror = () => {
      setStream((current) => ({ ...current, connection: 'disconnected', errors: { '': '地图后台线程运行失败' } }))
    }
    return () => {
      worker.terminate()
      currentWorker.current = null
    }
  }, [])

  useEffect(() => {
    currentUrl.current = url
    currentWorker.current?.postMessage({
      type: 'configure', url, sources, enabled, limit,
    } satisfies CloudWorkerRequest)
  }, [url, sources, enabled, limit])

  function exportCloud(topic: string) {
    currentWorker.current?.postMessage({ type: 'export', topic, url } satisfies CloudWorkerRequest)
  }

  const selected = stream.url === url ? stream : initialStream(url)
  return { ...selected, connection: enabled ? selected.connection : 'disconnected', exportCloud }
}
