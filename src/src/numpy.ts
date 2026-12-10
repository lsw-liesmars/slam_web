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

function hasPointShape(shape: number[]) {
  return shape.length === 2 && (shape[1] === 3 || shape[1] === 4)
}

function packPositions(rows: number, useFloat64: boolean, read: (row: number, axis: number) => number, name: string) {
  const positions = useFloat64 ? new Float64Array(rows * 3) : new Float32Array(rows * 3)
  let written = 0
  for (let row = 0; row < rows; row++) {
    const x = read(row, 0)
    const y = read(row, 1)
    const z = read(row, 2)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    positions[written++] = x
    positions[written++] = y
    positions[written++] = z
  }
  if (!written) throw new Error(`${name} 中没有有效的 XYZ 点`)
  return { positions: positions.subarray(0, written), sourcePoints: rows }
}

function readPositions({ shape, type, fortranOrder, read }: ReturnType<typeof readArray>, name: string) {
  if (!hasPointShape(shape)) {
    throw new Error(`${name} 需要形状为 (N, 3) 或 (N, 4) 的数组，前三列依次为 x、y、z`)
  }
  const [rows, columns] = shape
  const rowStride = fortranOrder ? 1 : columns
  const axisStride = fortranOrder ? rows : 1
  return packPositions(rows, type.endsWith('8'), (row, axis) => read(row * rowStride + axis * axisStride), name)
}

export function parseNpy(data: ArrayBuffer) {
  return readPositions(readArray(new Uint8Array(data), 'NPY'), 'NPY')
}

function unzipNpz(archive: Uint8Array, include: (name: string) => boolean) {
  try {
    return unzipSync(archive, { filter: ({ name }) => include(name) })
  } catch {
    throw new Error('无法解压 NPZ 文件')
  }
}

export function parseNpz(data: ArrayBuffer) {
  const archive = new Uint8Array(data)
  const arrayNames = new Set<string>()
  unzipNpz(archive, (name) => {
    if (name.endsWith('.npy') && name !== 'source_frame.npy') arrayNames.add(name)
    return false
  })
  const preferred = ['xyz_rcs.npy', 'xyz.npy', 'points.npy', 'arr_0.npy'].find((name) => arrayNames.has(name))
  const selected = preferred ?? (arrayNames.size === 1 ? arrayNames.values().next().value : undefined)
  if (selected) {
    const label = selected.slice(0, -4)
    const bytes = unzipNpz(archive, (name) => name === selected)[selected]
    return readPositions(readArray(bytes, label), label)
  }

  const axisNames = ['x.npy', 'y.npy', 'z.npy']
  if (axisNames.every((name) => arrayNames.has(name))) {
    const entries = unzipNpz(archive, (name) => axisNames.includes(name))
    const axes = axisNames.map((name) => readArray(entries[name], name.slice(0, -4)))
    const [rows] = axes[0].shape
    if (axes.some(({ shape }) => shape.length !== 1 || shape[0] !== rows)) {
      throw new Error('NPZ 的 x、y、z 需要是一维数组，且长度相同')
    }
    const useFloat64 = axes.some(({ type }) => type.endsWith('8'))
    return packPositions(rows, useFloat64, (row, axis) => axes[axis].read(row), 'NPZ 的 x、y、z')
  }

  let candidate: { label: string; array: ReturnType<typeof readArray> } | undefined
  const matches: string[] = []
  // Inspect one member at a time to avoid holding all decompressed arrays in memory.
  for (const name of arrayNames) {
    const label = name.slice(0, -4)
    const bytes = unzipNpz(archive, (entry) => entry === name)[name]
    let array
    try {
      array = readArray(bytes, label)
    } catch {
      continue
    }
    if (!hasPointShape(array.shape)) continue
    matches.push(label)
    candidate ??= { label, array }
  }
  if (matches.length > 1) {
    throw new Error(`NPZ 中有多个数组符合点云格式（${matches.join('、')}）。请将要预览的数组命名为 xyz`)
  }
  if (!candidate) {
    throw new Error('NPZ 需要 (N, 3) 或 (N, 4) 的实数点云数组，或同长度的一维 x、y、z 数组')
  }
  return readPositions(candidate.array, candidate.label)
}
