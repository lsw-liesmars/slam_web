export type PointCloud = {
  positions: Float32Array
  sourcePoints: number
  frame: string
  stamp: string
  receivedAt: number
}

type PointField = { name: string; offset: number; datatype: number; count: number }
type PointCloud2 = {
  header?: { frame_id?: string; stamp?: { secs: number; nsecs: number } }
  width: number
  height: number
  fields: PointField[]
  is_bigendian: boolean
  point_step: number
  row_step: number
  data: string | number[]
}

const MAX_RENDERED_POINTS = 200_000

export function decodePointCloud(message: PointCloud2): PointCloud {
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
    receivedAt: Date.now(),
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
  if (typeof message.data === 'string') {
    const binary = atob(message.data)
    bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  } else if (Array.isArray(message.data)) {
    bytes = Uint8Array.from(message.data)
  } else {
    throw new Error('无法读取 PointCloud2 的 data 字段')
  }
  if (bytes.byteLength < row_step * height) throw new Error('PointCloud2 点数据不完整')

  const view = new DataView(bytes.buffer)
  const littleEndian = !message.is_bigendian
  const read = ({ offset, bytes }: (typeof coordinates)[number], start: number) => bytes === 4
    ? view.getFloat32(start + offset, littleEndian)
    : view.getFloat64(start + offset, littleEndian)
  const [xField, yField, zField] = coordinates
  const sampleCount = Math.min(sourcePoints, MAX_RENDERED_POINTS)
  const positions = new Float32Array(sampleCount * 3)
  let count = 0

  for (let sample = 0; sample < sampleCount; sample++) {
    const index = Math.floor(sample * (sourcePoints / sampleCount))
    const offset = Math.floor(index / width) * row_step + (index % width) * point_step
    const x = Math.fround(read(xField, offset))
    const y = Math.fround(read(yField, offset))
    const z = Math.fround(read(zField, offset))
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    positions[count++] = x
    positions[count++] = y
    positions[count++] = z
  }

  return { ...cloud, positions: positions.subarray(0, count) }
}
