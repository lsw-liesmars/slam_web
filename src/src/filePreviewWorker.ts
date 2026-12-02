import { CloudBuffer } from './cloudBuffer'
import { defaultHeightLimits, prepareCloud, type RenderCloud } from './cloudRenderData'
import { parsePcd } from './pcd'
import { parsePly } from './ply'
import { defaultPointLimit } from './pointCloud'
import { decodeTrajectoryTxt, type Trajectory } from './trajectory'

export type FilePreviewResult =
  | { kind: 'cloud'; name: string; cloud: RenderCloud }
  | { kind: 'path'; name: string; trajectory: Trajectory }
  | { kind: 'error'; name: string; message: string }

const cloudExtension = /\.(pcd|ply)$/i

async function readPreview(file: File, pointLimit: number): Promise<FilePreviewResult> {
  try {
    const extension = cloudExtension.exec(file.name)?.[1]?.toLowerCase()
    if (extension) {
      const data = await file.arrayBuffer()
      const points = extension === 'ply' ? parsePly(data) : parsePcd(data)
      const buffer = new CloudBuffer()
      buffer.add({ ...points, frame: '—', stamp: '—', receivedAt: Date.now() }, true)
      const cloud = prepareCloud(buffer.display(pointLimit)!, defaultHeightLimits)
      return { kind: 'cloud', name: file.name, cloud }
    }
    if (/\.txt$/i.test(file.name)) {
      return { kind: 'path', name: file.name, trajectory: decodeTrajectoryTxt(await file.text()) }
    }
    throw new Error('支持 .pcd、.ply 点云和 .txt 轨迹文件')
  } catch (error) {
    return { kind: 'error', name: file.name, message: error instanceof Error ? error.message : '读取文件失败' }
  }
}

self.onmessage = async ({ data: files }: MessageEvent<File[]>) => {
  const cloudCount = files.filter((file) => cloudExtension.test(file.name)).length
  const pointLimit = Math.max(1, Math.floor(defaultPointLimit / Math.max(1, cloudCount)))
  const results: FilePreviewResult[] = []
  const transfers: ArrayBuffer[] = []
  for (const file of files) {
    const result = await readPreview(file, pointLimit)
    results.push(result)
    if (result.kind === 'cloud') transfers.push(result.cloud.positions.buffer, result.cloud.colors.buffer)
    if (result.kind === 'path') transfers.push(result.trajectory.positions.buffer)
  }
  self.postMessage(results, { transfer: transfers })
}
