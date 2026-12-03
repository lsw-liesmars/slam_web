import { CloudBuffer } from './cloudBuffer'
import { defaultHeightLimits, prepareCloud, type HeightLimits, type RenderCloud } from './cloudRenderData'
import { parseNpy, parseNpz } from './numpy'
import { parsePcd } from './pcd'
import { parsePly } from './ply'
import { defaultPointLimit } from './pointCloud'
import { decodeTrajectoryTxt, type Trajectory } from './trajectory'

export type FilePreviewResult =
  | { kind: 'cloud'; cloud: RenderCloud }
  | { kind: 'path'; trajectory: Trajectory }
  | { kind: 'error'; message: string }

export type FilePreviewRequest =
  | { type: 'append'; offset: number; files: File[] }
  | { type: 'heights'; indices: number[]; heights: HeightLimits }

export type FilePreviewUpdate = { index: number; result: FilePreviewResult }

type CachedCloud = { buffer: CloudBuffer; heights: HeightLimits }

const cloudParsers = new Map([
  ['pcd', parsePcd], ['ply', parsePly], ['npy', parseNpy], ['npz', parseNpz],
])
const clouds = new Map<number, CachedCloud>()
let pointLimit = defaultPointLimit

async function readPreview(file: File, index: number): Promise<FilePreviewResult | undefined> {
  try {
    const extension = /\.([^.]+)$/.exec(file.name)?.[1].toLowerCase() ?? ''
    const parseCloud = cloudParsers.get(extension)
    if (parseCloud) {
      const points = parseCloud(await file.arrayBuffer())
      const buffer = new CloudBuffer()
      buffer.add({ ...points, frame: '—', stamp: '—', receivedAt: Date.now() }, true)
      clouds.set(index, { buffer, heights: defaultHeightLimits })
      return
    }
    if (extension === 'txt') {
      return { kind: 'path', trajectory: decodeTrajectoryTxt(await file.text()) }
    }
    throw new Error('支持 .pcd、.ply、.npz、.npy 点云和 .txt 轨迹文件')
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : '读取文件失败' }
  }
}

function renderCloud(index: number, { buffer, heights }: CachedCloud): FilePreviewUpdate {
  try {
    return { index, result: { kind: 'cloud', cloud: prepareCloud(buffer.display(pointLimit)!, heights) } }
  } catch (error) {
    return { index, result: { kind: 'error', message: error instanceof Error ? error.message : '生成点云预览失败' } }
  }
}

async function updatePreview(request: FilePreviewRequest) {
  const updates: FilePreviewUpdate[] = []
  if (request.type === 'append') {
    const { offset, files } = request
    for (const [position, file] of files.entries()) {
      const index = offset + position
      const result = await readPreview(file, index)
      if (result) updates.push({ index, result })
    }
    const nextLimit = Math.max(1, Math.floor(defaultPointLimit / Math.max(1, clouds.size)))
    const limitChanged = nextLimit !== pointLimit
    pointLimit = nextLimit
    for (const [index, cloud] of clouds) {
      if (index >= offset || (limitChanged && cloud.buffer.storedPoints > pointLimit)) {
        updates.push(renderCloud(index, cloud))
      }
    }
  } else {
    const { indices, heights } = request
    for (const index of indices) {
      const cloud = clouds.get(index)
      if (!cloud || (cloud.heights[0] === heights[0] && cloud.heights[1] === heights[1])) continue
      cloud.heights = heights
      updates.push(renderCloud(index, cloud))
    }
  }

  if (!updates.length) return
  const transfers: ArrayBuffer[] = []
  for (const { result } of updates) {
    if (result.kind === 'cloud') transfers.push(result.cloud.positions.buffer, result.cloud.colors.buffer)
    if (result.kind === 'path') transfers.push(result.trajectory.positions.buffer)
  }
  self.postMessage(updates, { transfer: transfers })
}

// Drops can arrive while an earlier batch is still reading its files.
let pending = Promise.resolve()
self.onmessage = ({ data }: MessageEvent<FilePreviewRequest>) => {
  pending = pending.then(() => updatePreview(data)).catch((error) => self.reportError(error))
}
