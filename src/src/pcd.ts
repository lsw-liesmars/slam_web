type Field = { column: number; offset: number; size: number; count: number; type: string }

function readCoordinate(view: DataView, offset: number, { size, type }: Field) {
  if (type === 'F') return size === 4 ? view.getFloat32(offset, true) : view.getFloat64(offset, true)
  if (type === 'I') {
    if (size === 1) return view.getInt8(offset)
    return size === 2 ? view.getInt16(offset, true) : view.getInt32(offset, true)
  }
  if (size === 1) return view.getUint8(offset)
  return size === 2 ? view.getUint16(offset, true) : view.getUint32(offset, true)
}

function decompressPcd(input: Uint8Array, size: number) {
  const output = new Uint8Array(size)
  let source = 0
  let target = 0
  const invalid = () => new Error('PCD 压缩数据损坏')
  while (source < input.length) {
    const control = input[source++]
    if (control < 32) {
      const length = control + 1
      if (source + length > input.length || target + length > size) throw invalid()
      output.set(input.subarray(source, source + length), target)
      source += length
      target += length
    } else {
      let length = control >> 5
      if (length === 7) {
        if (source >= input.length) throw invalid()
        length += input[source++]
      }
      if (source >= input.length) throw invalid()
      let reference = target - ((control & 31) << 8) - input[source++] - 1
      length += 2
      if (reference < 0 || target + length > size) throw invalid()
      // LZF back references can overlap the bytes currently being written.
      for (let i = 0; i < length; i++) output[target++] = output[reference++]
    }
  }
  if (target !== size) throw invalid()
  return output
}

export function parsePcd(data: ArrayBuffer) {
  const bytes = new Uint8Array(data)
  const decoder = new TextDecoder()
  const header = new Map<string, string[]>()
  let start = 0
  while (start < bytes.length) {
    const newline = bytes.indexOf(10, start)
    if (newline < 0) break
    const [key, ...values] = decoder.decode(bytes.subarray(start, newline)).split('#', 1)[0].trim().split(/\s+/)
    start = newline + 1
    if (key) header.set(key.toUpperCase(), values)
    if (header.has('DATA')) break
  }

  const format = header.get('DATA')?.[0]?.toLowerCase()
  if (format !== 'ascii' && format !== 'binary' && format !== 'binary_compressed') {
    throw new Error('PCD 缺少有效的 DATA 声明')
  }
  const names = header.get('FIELDS') ?? []
  const sizes = header.get('SIZE')?.map(Number) ?? []
  const types = header.get('TYPE') ?? []
  const counts = header.get('COUNT')?.map(Number) ?? names.map(() => 1)
  if (!names.length || ![sizes, types, counts].every((values) => values.length === names.length)) {
    throw new Error('PCD 字段声明不完整')
  }

  let stride = 0
  let columns = 0
  const fields = names.map((name, index) => {
    const size = sizes[index]
    const type = types[index].toUpperCase()
    const count = counts[index]
    if (![1, 2, 4, 8].includes(size) || !Number.isSafeInteger(count) || count < 1) {
      throw new Error('PCD 字段尺寸无效')
    }
    const field = { name: name.toLowerCase(), column: columns, offset: stride, size, count, type }
    stride += size * count
    columns += count
    return field
  })
  const coordinates = ['x', 'y', 'z'].map((name) => {
    const field = fields.find((entry) => entry.name === name)
    if (!field || field.count !== 1 || !(field.type === 'F' ? [4, 8].includes(field.size)
      : ['I', 'U'].includes(field.type) && field.size <= 4)) {
      throw new Error('PCD 缺少有效的 XYZ 字段')
    }
    return field
  })
  const [xField, yField, zField] = coordinates
  const count = Number(header.get('POINTS')?.[0] ?? (Number(header.get('WIDTH')?.[0]) * Number(header.get('HEIGHT')?.[0])))
  const size = count * stride
  if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(size)) {
    throw new Error('PCD 点数或步长无效')
  }

  const payload = bytes.subarray(start)
  if (format === 'ascii' ? count > (payload.length + 1) / 6 : format === 'binary' && payload.length < size) {
    throw new Error('PCD 数据长度与头部声明不匹配')
  }
  let binary = payload
  if (format === 'binary_compressed') {
    if (payload.length < 8) throw new Error('PCD 缺少压缩数据头')
    const view = new DataView(data, start, 8)
    const compressedSize = view.getUint32(0, true)
    const decompressedSize = view.getUint32(4, true)
    if (compressedSize !== payload.length - 8 || decompressedSize !== size || size > compressedSize * 88) {
      throw new Error('PCD 压缩数据长度与头部声明不匹配')
    }
    binary = decompressPcd(payload.subarray(8), size)
  }

  const positions = new Float32Array(count * 3)
  let offset = 0
  function append(x: number, y: number, z: number) {
    x = Math.fround(x)
    y = Math.fround(y)
    z = Math.fround(z)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return
    positions[offset++] = x
    positions[offset++] = y
    positions[offset++] = z
  }

  if (format === 'ascii') {
    let rows = 0
    for (const [line] of decoder.decode(payload).matchAll(/[^\r\n]+/g)) {
      const row = line.split('#', 1)[0].trim()
      if (!row) continue
      const values = row.split(/\s+/)
      if (++rows > count || values.length !== columns) throw new Error('PCD 文本数据与头部声明不匹配')
      append(Number(values[xField.column]), Number(values[yField.column]), Number(values[zField.column]))
    }
    if (rows !== count) throw new Error('PCD 文本点数与头部声明不匹配')
  } else {
    const view = new DataView(binary.buffer, binary.byteOffset, binary.byteLength)
    // Compressed PCD stores contiguous blocks per field. Binary PCD stores complete points.
    const read = format === 'binary'
      ? (index: number, field: Field) => readCoordinate(view, index * stride + field.offset, field)
      : (index: number, field: Field) => readCoordinate(view, field.offset * count + index * field.size, field)
    for (let index = 0; index < count; index++) append(read(index, xField), read(index, yField), read(index, zField))
  }
  if (!offset) throw new Error('PCD 中没有有效的 XYZ 点')
  return { positions: positions.subarray(0, offset), sourcePoints: count }
}
