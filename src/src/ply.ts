const scalarTypes = {
  char: { size: 1, read: 'getInt8' },
  uchar: { size: 1, read: 'getUint8' },
  short: { size: 2, read: 'getInt16' },
  ushort: { size: 2, read: 'getUint16' },
  int: { size: 4, read: 'getInt32' },
  uint: { size: 4, read: 'getUint32' },
  float: { size: 4, read: 'getFloat32' },
  double: { size: 8, read: 'getFloat64' },
} as const

type Scalar = typeof scalarTypes[keyof typeof scalarTypes]
const { char, uchar, short, ushort, int, uint, float, double } = scalarTypes
const types = new Map<string, Scalar>([
  ...Object.entries(scalarTypes),
  ['int8', char], ['uint8', uchar], ['int16', short], ['uint16', ushort],
  ['int32', int], ['uint32', uint], ['float32', float], ['float64', double],
])

type Property = { name: string; type: Scalar; countType?: Scalar }
type Element = { name: string; count: number; properties: Property[] }

function readHeader(bytes: Uint8Array, decoder: TextDecoder) {
  const elements: Element[] = []
  let element: Element | undefined
  let format = ''
  let offset = 0
  while (offset < bytes.length) {
    const newline = bytes.indexOf(10, offset)
    if (newline < 0) break
    const line = decoder.decode(bytes.subarray(offset, newline)).trim()
    const firstLine = offset === 0
    offset = newline + 1
    if (firstLine) {
      if (line !== 'ply') throw new Error('文件缺少 PLY 标识')
      continue
    }
    if (!line) continue
    if (line === 'end_header') return { elements, format, offset }

    const [keyword, ...args] = line.split(/\s+/)
    if (keyword === 'format') {
      const [encoding, version] = args
      if (format || version !== '1.0' || !['ascii', 'binary_little_endian', 'binary_big_endian'].includes(encoding)) {
        throw new Error('PLY 格式声明无效，支持 ASCII 和二进制 PLY 1.0')
      }
      format = encoding
    } else if (keyword === 'element') {
      const [name, size] = args
      const count = Number(size)
      if (!name || !/^\d+$/.test(size) || !Number.isSafeInteger(count)) throw new Error('PLY 元素声明无效')
      element = { name, count, properties: [] }
      elements.push(element)
    } else if (keyword === 'property') {
      const list = args[0] === 'list'
      const name = args[list ? 3 : 1]
      const type = types.get(args[list ? 2 : 0])
      const countType = list ? types.get(args[1]) : undefined
      if (!element || !name || !type || (list && (!countType || countType === float || countType === double))) {
        throw new Error('PLY 属性声明无效')
      }
      element.properties.push({ name, type, countType })
    } else if (keyword !== 'comment' && keyword !== 'obj_info') {
      throw new Error('PLY 头部包含未知声明')
    }
  }
  throw new Error('PLY 缺少 end_header 声明')
}

function createReader(data: ArrayBuffer, offset: number, format: string, decoder: TextDecoder) {
  const truncated = () => new Error('PLY 数据长度与头部声明不匹配')
  if (format === 'ascii') {
    const payload = decoder.decode(new Uint8Array(data, offset))
    const tokens = /\S+/g
    function next() {
      const token = tokens.exec(payload)?.[0]
      if (token === undefined) throw truncated()
      return token
    }
    return {
      read() {
        const token = next()
        const value = Number(token)
        if (Number.isNaN(value) && !/^[+-]?(?:nan|inf(?:inity)?)$/i.test(token)) {
          throw new Error('PLY 包含无效的数值')
        }
        return value
      },
      skip(_type: Scalar, count: number) {
        for (let index = 0; index < count; index++) next()
      },
    }
  }

  const view = new DataView(data)
  const littleEndian = format === 'binary_little_endian'
  function skip(type: Scalar, count: number) {
    offset += type.size * count
    if (offset > data.byteLength) throw truncated()
  }
  return {
    read(type: Scalar) {
      const start = offset
      skip(type, 1)
      return view[type.read](start, littleEndian)
    },
    skip,
  }
}

export function parsePly(data: ArrayBuffer) {
  const decoder = new TextDecoder()
  const { elements, format, offset } = readHeader(new Uint8Array(data), decoder)
  if (!format) throw new Error('PLY 缺少 format 声明')
  const vertices = elements.filter(({ name }) => name === 'vertex')
  const vertex = vertices[0]
  if (vertices.length !== 1) throw new Error('PLY 必须声明一组 vertex 顶点')
  const coordinates = ['x', 'y', 'z'].map((axis) => {
    const property = vertex.properties.find(({ name, countType }) => name === axis && !countType)
    if (!property) throw new Error('PLY 缺少有效的 XYZ 顶点属性')
    return property
  })

  const ascii = format === 'ascii'
  let minimumSize = 0
  for (const { count, properties } of elements) {
    if (count && !properties.length) throw new Error('PLY 元素缺少属性声明')
    minimumSize += count * properties.reduce((size, { type, countType }) =>
      size + (ascii ? 1 : (countType ?? type).size), 0)
  }
  const available = data.byteLength - offset
  // ASCII tokens need at least one byte each and whitespace between them.
  if (minimumSize > (ascii ? (available + 1) / 2 : available)) {
    throw new Error('PLY 数据长度与头部声明不匹配')
  }

  const reader = createReader(data, offset, format, decoder)
  const positions = new Float32Array(vertex.count * 3)
  let written = 0
  for (const element of elements) {
    const fields = element.properties.map((property) => ({ ...property, axis: coordinates.indexOf(property) }))
    const point = new Float32Array(3)
    for (let row = 0; row < element.count; row++) {
      for (const { axis, type, countType } of fields) {
        if (axis >= 0) {
          point[axis] = reader.read(type)
        } else if (countType) {
          const length = reader.read(countType)
          if (!Number.isSafeInteger(length) || length < 0) throw new Error('PLY 列表长度无效')
          reader.skip(type, length)
        } else {
          reader.skip(type, 1)
        }
      }
      if (element === vertex && Number.isFinite(point[0]) && Number.isFinite(point[1]) && Number.isFinite(point[2])) {
        positions.set(point, written)
        written += 3
      }
    }
  }
  if (!written) throw new Error('PLY 中没有有效的 XYZ 点')
  return { positions: positions.subarray(0, written), sourcePoints: vertex.count }
}
