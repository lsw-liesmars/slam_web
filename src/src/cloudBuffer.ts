import type { PointCloud, PointPositions } from './pointCloud'

type VoxelKey = number | string
const keyOffset = 131_072
const keyBase = keyOffset * 2

class VoxelSample {
  readonly positions: Float32Array<ArrayBuffer>
  private keys = new Set<VoxelKey>()

  constructor(readonly size: number, private limit: number) {
    this.positions = new Float32Array(limit * 3)
  }

  add(points: PointPositions) {
    for (let offset = 0; offset < points.length; offset += 3) {
      const x = Math.floor(points[offset] / this.size)
      const y = Math.floor(points[offset + 1] / this.size)
      const z = Math.floor(points[offset + 2] / this.size)
      const key = x >= -keyOffset && x < keyOffset && y >= -keyOffset && y < keyOffset && z >= -keyOffset && z < keyOffset
        ? ((x + keyOffset) * keyBase + y + keyOffset) * keyBase + z + keyOffset
        : `${x},${y},${z}`
      if (this.keys.has(key)) continue
      if (this.keys.size === this.limit) return false
      const target = this.keys.size * 3
      this.positions[target] = points[offset]
      this.positions[target + 1] = points[offset + 1]
      this.positions[target + 2] = points[offset + 2]
      this.keys.add(key)
    }
    return true
  }

  copyPositions() {
    return this.positions.slice(0, this.keys.size * 3)
  }
}

export class CloudBuffer {
  private chunks: PointPositions[] = []
  private pointCount = 0
  private latest: PointCloud | null = null
  private sample: VoxelSample | null = null
  private sampleLimit = 0
  private sampledChunks = 0

  get storedPoints() {
    return this.pointCount
  }

  add(cloud: PointCloud, replace: boolean) {
    if (replace || (this.latest && this.latest.frame !== cloud.frame)) {
      this.chunks = []
      this.pointCount = 0
      this.sample = null
      this.sampledChunks = 0
    }
    this.latest = cloud
    if (cloud.positions.length) {
      this.chunks.push(cloud.positions)
      this.pointCount += cloud.positions.length / 3
    }
  }

  display(limit: number) {
    if (!this.latest) return null

    let positions: Float32Array<ArrayBuffer>
    let voxelSize: number | null = null
    if (limit < 8 && this.pointCount > limit) {
      // A voxel grid centered at the origin can keep points in eight octants at any scale.
      positions = new Float32Array(limit * 3)
      let cursor = 0
      for (const chunk of this.chunks) {
        const count = Math.min(positions.length - cursor, chunk.length)
        positions.set(chunk.subarray(0, count), cursor)
        cursor += count
        if (cursor === positions.length) break
      }
    } else if (this.pointCount <= limit) {
      positions = new Float32Array(this.pointCount * 3)
      let cursor = 0
      for (const chunk of this.chunks) {
        positions.set(chunk, cursor)
        cursor += chunk.length
      }
    } else {
      const sample = this.voxelSample(limit)
      positions = sample.copyPositions()
      voxelSize = sample.size
    }

    // GPU attributes use float32, while the original coordinates keep their source precision.
    const maxFloat = 3.4028234663852886e38
    for (let i = 0; i < positions.length; i++) {
      if (!Number.isFinite(positions[i])) positions[i] = Math.sign(positions[i]) * maxFloat
    }
    const { frame, stamp, receivedAt } = this.latest
    return { positions, frame, stamp, receivedAt, storedPoints: this.pointCount, voxelSize }
  }

  static exportPcd(buffers: CloudBuffer[]) {
    const pointCount = buffers.reduce((count, buffer) => count + buffer.storedPoints, 0)
    if (!pointCount) return null
    const chunks = buffers.flatMap((buffer) => buffer.chunks)
    const bytes = chunks.some((chunk) => chunk instanceof Float64Array) ? 8 : 4
    const header = [
      'VERSION .7', 'FIELDS x y z', `SIZE ${bytes} ${bytes} ${bytes}`, 'TYPE F F F',
      'COUNT 1 1 1', `WIDTH ${pointCount}`, 'HEIGHT 1', 'VIEWPOINT 0 0 0 1 0 0 0',
      `POINTS ${pointCount}`, 'DATA binary', '',
    ].join('\n')
    const binary = chunks.map((chunk) =>
      bytes === 8 && chunk instanceof Float32Array ? Float64Array.from(chunk) : chunk)
    return new Blob([header, ...binary], { type: 'application/octet-stream' })
  }

  private voxelSample(limit: number) {
    let size = 0.05
    const current = this.sample
    if (current && this.sampleLimit === limit) {
      if (this.chunks.slice(this.sampledChunks).every((chunk) => current.add(chunk))) {
        this.sampledChunks = this.chunks.length
        return current
      }
      size = current.size * 2
    }

    while (true) {
      const sample = new VoxelSample(size, limit)
      if (this.chunks.every((chunk) => sample.add(chunk))) {
        this.sample = sample
        this.sampleLimit = limit
        this.sampledChunks = this.chunks.length
        return sample
      }
      size *= 2
    }
  }
}

export type DisplayCloud = NonNullable<ReturnType<CloudBuffer['display']>>
