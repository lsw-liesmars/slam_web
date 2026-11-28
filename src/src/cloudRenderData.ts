import { Color } from 'three'
import type { DisplayCloud } from './cloudBuffer'

export type RenderCloud = DisplayCloud & {
  colors: Float32Array<ArrayBuffer>
  bounds: {
    center: [number, number, number]
    halfSize: [number, number, number]
    radius: number
  } | null
}

export const heightPalette = ['#564ff0', '#278fe8', '#28d1af', '#efe15e', '#f48546', '#f04c58']

export type HeightLimits = readonly [number, number]
export const defaultHeightLimits: HeightLimits = [-1, 8]
const heightColors = heightPalette.map((color) => new Color(color))

export function prepareCloud(cloud: DisplayCloud, heightLimits: HeightLimits): RenderCloud {
  const { positions } = cloud
  const colors = new Float32Array(positions.length)
  if (!positions.length) return { ...cloud, colors, bounds: null }

  const [low, high] = heightLimits
  const heightSpan = high - low
  const last = heightColors.length - 1
  const color = new Color()
  let minX = Infinity, minY = Infinity, minZ = Infinity
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity

  for (let offset = 0; offset < positions.length; offset += 3) {
    const x = positions[offset]
    const y = positions[offset + 1]
    const z = positions[offset + 2]
    minX = Math.min(minX, x)
    minY = Math.min(minY, y)
    minZ = Math.min(minZ, z)
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y)
    maxZ = Math.max(maxZ, z)

    const height = heightSpan > 0 ? (z - low) / heightSpan : 0.5
    const index = Math.min(1, Math.max(0, height)) * last
    const first = Math.min(Math.floor(index), last - 1)
    color.copy(heightColors[first]).lerp(heightColors[first + 1], index - first).toArray(colors, offset)
  }

  const center: [number, number, number] = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2]
  const [cx, cy, cz] = center
  let maxDistanceSquared = 0
  for (let offset = 0; offset < positions.length; offset += 3) {
    const x = positions[offset] - cx
    const y = positions[offset + 1] - cy
    const z = positions[offset + 2] - cz
    maxDistanceSquared = Math.max(maxDistanceSquared, x * x + y * y + z * z)
  }
  const halfSize: [number, number, number] = [(maxX - minX) / 2, (maxY - minY) / 2, (maxZ - minZ) / 2]
  return { ...cloud, colors, bounds: { center, halfSize, radius: Math.sqrt(maxDistanceSquared) } }
}
