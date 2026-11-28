export type PointPositions = Float32Array<ArrayBuffer> | Float64Array<ArrayBuffer>

export type PointCloud = {
  positions: PointPositions
  sourcePoints: number
  frame: string
  stamp: string
  receivedAt: number
}

export type RosHeader = { frame_id?: string; stamp?: { secs: number; nsecs: number } }

type PointField = { name: string; offset: number; datatype: number; count: number }
export type PointCloud2 = {
  header?: RosHeader
  width: number
  height: number
  fields: PointField[]
  is_bigendian: boolean
  point_step: number
  row_step: number
  data: string | number[]
}

const byteArray = Uint8Array as typeof Uint8Array & {
  fromBase64?: (data: string) => Uint8Array<ArrayBuffer>
}

export const pointLimits = [
  100_000, 200_000, 300_000, 400_000, 500_000,
  600_000, 700_000, 800_000, 900_000, 1_000_000,
] as const
export type PointLimit = (typeof pointLimits)[number]
export const defaultPointLimit: PointLimit = 100_000

export function decodePointCloud(message: PointCloud2, receivedAt = Date.now()): PointCloud {
  const { width, height, point_step, row_step } = message
  const sourcePoints = width * height
  if (![width, height, point_step, row_step, sourcePoints, row_step * height]
    .every((value) => Number.isSafeInteger(value) && value >= 0) || row_step < width * point_step) {
    throw new Error('PointCloud2 的尺寸或步长无效')
  }

  const stamp = message.header?.stamp
  const cloud = {
    positions: new Float32Array(0),
    sourcePoints,
    frame: message.header?.frame_id || '—',
    stamp: stamp && (stamp.secs || stamp.nsecs)
      ? `${stamp.secs}.${String(stamp.nsecs).padStart(9, '0')}`
      : '—',
    receivedAt,
  }
  if (sourcePoints === 0) return cloud

  const coordinates = ['x', 'y', 'z'].map((name) => {
    const field = message.fields?.find((item) => item.name === name)
    const bytes = field?.datatype === 7 ? 4 : field?.datatype === 8 ? 8 : 0
    if (!field || !bytes || !Number.isInteger(field.offset) || field.offset < 0
      || field.count < 1 || field.offset + bytes > point_step) {
      throw new Error(`PointCloud2 缺少有效的 ${name} 坐标字段`)
    }
    return { offset: field.offset, bytes }
  })

  let bytes: Uint8Array<ArrayBuffer>
  if (typeof message.data === 'string' && byteArray.fromBase64) {
    bytes = byteArray.fromBase64(message.data)
  } else if (typeof message.data === 'string') {
    const binary = atob(message.data)
    bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  } else if (Array.isArray(message.data)) {
    bytes = Uint8Array.from(message.data)
  } else {
    throw new Error('无法读取 PointCloud2 的 data 字段')
  }
  if (bytes.byteLength < row_step * height) throw new Error('PointCloud2 点数据不完整')

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const littleEndian = !message.is_bigendian
  const read = ({ offset, bytes }: (typeof coordinates)[number], start: number) => bytes === 4
    ? view.getFloat32(start + offset, littleEndian)
    : view.getFloat64(start + offset, littleEndian)
  const [xField, yField, zField] = coordinates
  const positions = coordinates.some((field) => field.bytes === 8)
    ? new Float64Array(sourcePoints * 3)
    : new Float32Array(sourcePoints * 3)
  let count = 0

  for (let row = 0; row < height; row++) {
    const rowStart = row * row_step
    for (let column = 0; column < width; column++) {
      const offset = rowStart + column * point_step
      const x = read(xField, offset)
      const y = read(yField, offset)
      const z = read(zField, offset)
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
      positions[count++] = x
      positions[count++] = y
      positions[count++] = z
    }
  }

  return { ...cloud, positions: positions.subarray(0, count) }
}
