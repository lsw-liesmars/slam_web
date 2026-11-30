import type { RosHeader } from './pointCloud'

type Orientation = { x: number; y: number; z: number; w: number }

export type PathMessage = {
  header?: RosHeader
  poses: {
    header?: RosHeader
    pose?: {
      position?: { x: number; y: number; z: number }
      orientation?: Orientation
    }
  }[]
}

export type Trajectory = {
  frame: string
  poseCount: number
  positions: Float32Array<ArrayBuffer>
  latestOrientation: [number, number, number, number] | null
}

export type TrajectoryStyle = { color: string; width: number }
export const defaultTrajectoryStyle: TrajectoryStyle = { color: '#fff0d5', width: 2.5 }

function normalizeOrientation(x: number, y: number, z: number, w: number): Trajectory['latestOrientation'] {
  const length = Math.hypot(x, y, z, w)
  return length > 0 && Number.isFinite(length) ? [x / length, y / length, z / length, w / length] : null
}

export function decodeTrajectory(message: PathMessage): Trajectory {
  if (!Array.isArray(message.poses)) throw new Error('nav_msgs/Path 缺少 poses')
  const frame = message.header?.frame_id || message.poses[0]?.header?.frame_id || '—'
  const positions = new Float32Array(message.poses.length * 3)
  let count = 0
  let orientation: Orientation | undefined
  for (const entry of message.poses) {
    const pose = entry.pose
    const position = pose?.position
    if (!position || (entry.header?.frame_id && entry.header.frame_id !== frame)) continue
    const x = Math.fround(position.x)
    const y = Math.fround(position.y)
    const z = Math.fround(position.z)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    positions[count++] = x
    positions[count++] = y
    positions[count++] = z
    orientation = pose.orientation
  }
  const latestOrientation = orientation ? normalizeOrientation(orientation.x, orientation.y, orientation.z, orientation.w) : null
  return { frame, poseCount: message.poses.length, positions: positions.subarray(0, count), latestOrientation }
}

export function decodeTrajectoryTxt(text: string): Trajectory {
  let frame = '—'
  let poseCount = 0
  let latestOrientation: Trajectory['latestOrientation'] = null
  const positions: number[] = []
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    const frameComment = /^\s*#\s*frame_id\s+(.+?)\s*$/.exec(line)
    if (frameComment) frame = frameComment[1]
    const row = line.split('#', 1)[0].trim()
    if (!row) continue
    const values = row.includes(',') ? row.split(',').map((value) => value.trim()) : row.split(/\s+/)
    if ((values.length !== 3 && values.length !== 8) || values.some((value) => !value)) continue
    poseCount++
    const start = values.length === 8 ? 1 : 0
    const [x, y, z] = values.slice(start, start + 3).map((value) => Math.fround(Number(value)))
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    positions.push(x, y, z)
    latestOrientation = start ? normalizeOrientation(Number(values[4]), Number(values[5]), Number(values[6]), Number(values[7])) : null
  }
  if (!positions.length) throw new Error('TXT 中没有有效轨迹，请使用 XYZ 或时间戳、XYZ、XYZW 格式')
  return { frame, poseCount, positions: Float32Array.from(positions), latestOrientation }
}

export function exportTrajectoryTxt(message: PathMessage, frame: string) {
  const rows = [`# frame_id ${frame}`, '# timestamp x y z qx qy qz qw']
  for (const { header, pose } of message.poses) {
    const stamp = header?.stamp
    const timestamp = stamp ? `${stamp.secs}.${String(stamp.nsecs).padStart(9, '0')}` : 'nan'
    const { position, orientation } = pose ?? {}
    const values = [position?.x, position?.y, position?.z, orientation?.x, orientation?.y, orientation?.z, orientation?.w]
    rows.push([timestamp, ...values.map((value) => Number.isFinite(value) ? value : 'nan')].join(' '))
  }
  return new Blob([rows.join('\n'), '\n'], { type: 'text/plain;charset=utf-8' })
}
