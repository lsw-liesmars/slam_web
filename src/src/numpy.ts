import { unzipSync } from 'fflate'

const magic = [0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59]
const scalarReaders = {
  f2: 'getUint16', f4: 'getFloat32', f8: 'getFloat64',
  i1: 'getInt8', i2: 'getInt16', i4: 'getInt32', i8: 'getBigInt64',
  u1: 'getUint8', u2: 'getUint16', u4: 'getUint32', u8: 'getBigUint64',
} as const

// Float16 decoding also supports browsers without DataView.getFloat16.
function decodeFloat16(bits: number) {
  const sign = bits & 0x8000 ? -1 : 1
  const exponent = (bits >> 10) & 0x1f
  const fraction = bits & 0x3ff
  if (exponent === 0x1f) return fraction ? NaN : sign * Infinity
  return exponent === 0 ? sign * fraction * 2 ** -24 : sign * (fraction + 1024) * 2 ** (exponent - 25)
}

function readArray(bytes: Uint8Array, name: string) {
  if (bytes.length < 10 || !magic.every((value, index) => bytes[index] === value)) {
    throw new Error(`${name} 缺少有效的 NPY 文件头`)
  }
  const version = bytes[6]
  if (![1, 2, 3].includes(version) || bytes[7] !== 0) throw new Error(`${name} 的 NPY 版本不受支持`)

  const headerStart = version === 1 ? 10 : 12
  if (bytes.length < headerStart) throw new Error(`${name} 的 NPY 文件头不完整`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const headerLength = version === 1 ? view.getUint16(8, true) : view.getUint32(8, true)
  const dataStart = headerStart + headerLength
  if (dataStart > bytes.length) throw new Error(`${name} 的 NPY 文件头不完整`)
  const header = new TextDecoder(version === 3 ? 'utf-8' : 'latin1').decode(bytes.subarray(headerStart, dataStart))
  const descriptor = /[,{]\s*['"]descr['"]\s*:\s*(['"])([^'"]+)\1/.exec(header)?.[2]
  const order = /[,{]\s*['"]fortran_order['"]\s*:\s*(True|False)\s*[,}]/.exec(header)?.[1]
  const dimensions = /[,{]\s*['"]shape['"]\s*:\s*\(\s*((?:\d+\s*,\s*)*\d*)\s*\)\s*[,}]/.exec(header)?.[1]
  if (!order || dimensions === undefined) throw new Error(`${name} 的 NPY 数组形状或存储顺序无效`)

  const shape = (dimensions.match(/\d+/g) ?? []).map(Number)
  if (shape.some((size) => !Number.isSafeInteger(size))) throw new Error(`${name} 的 NPY 数组形状无效`)
  const dtype = /^([<>|])(f[248]|[iu][1248])$/.exec(descriptor ?? '')
  if (!dtype || (dtype[1] === '|' && !dtype[2].endsWith('1'))) {
    throw new Error(`${name} 需要使用实数浮点或整数数组`)
  }
  const type = dtype[2] as keyof typeof scalarReaders
  const size = Number(type[1])
  if (shape.reduce((count, dimension) => count * dimension, 1) * size !== bytes.length - dataStart) {
    throw new Error(`${name} 的 NPY 数据长度与头部声明不匹配`)
  }

  const method = scalarReaders[type]
  const littleEndian = dtype[1] === '<'
  return {
    shape, type, fortranOrder: order === 'True',
    read(index: number) {
      const value = Number(view[method](dataStart + index * size, littleEndian))
      return type === 'f2' ? decodeFloat16(value) : value
    },
  }
}

function readPositions({ shape, type, fortranOrder, read }: ReturnType<typeof readArray>, name: string) {
  const [rows, columns] = shape
  if (shape.length !== 2 || columns !== 4) {
    throw new Error(`${name} 需要形状为 (N, 4) 的数组，四列依次为 x、y、z、RCS`)
  }
  const positions = type === 'f8' || type === 'i8' || type === 'u8'
    ? new Float64Array(rows * 3)
    : new Float32Array(rows * 3)
  const rowStride = fortranOrder ? 1 : columns
  const axisStride = fortranOrder ? rows : 1
  let written = 0
  for (let row = 0; row < rows; row++) {
    const start = row * rowStride
    const x = read(start)
    const y = read(start + axisStride)
    const z = read(start + 2 * axisStride)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    positions[written++] = x
    positions[written++] = y
    positions[written++] = z
  }
  if (!written) throw new Error(`${name} 中没有有效的 XYZ 点`)
  return { positions: positions.subarray(0, written), sourcePoints: rows }
}

export function parseNpy(data: ArrayBuffer) {
  return readPositions(readArray(new Uint8Array(data), 'NPY'), 'NPY')
}

export function parseNpz(data: ArrayBuffer) {
  let entries
  try {
    entries = unzipSync(new Uint8Array(data), {
      filter: ({ name }) => name === 'xyz_rcs.npy' || name === 'source_frame.npy',
    })
  } catch {
    throw new Error('无法解压 NPZ 文件')
  }
  const positions = entries['xyz_rcs.npy']
  const sourceFrames = entries['source_frame.npy']
  if (!positions || !sourceFrames) throw new Error('NPZ 需要包含 xyz_rcs 和 source_frame 数组')

  const points = readArray(positions, 'xyz_rcs')
  const { shape } = readArray(sourceFrames, 'source_frame')
  if (shape.length !== 1 || shape[0] !== points.shape[0]) {
    throw new Error('source_frame 需要是一维数组，每个点对应一个来源帧')
  }
  return readPositions(points, 'xyz_rcs')
}
