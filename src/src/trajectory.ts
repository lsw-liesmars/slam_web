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
  let latestOrientation: Trajectory['latestOrientation'] = null
  if (orientation) {
    const { x, y, z, w } = orientation
    const components = [x, y, z, w]
    const length = Math.hypot(...components)
    if (length > 0 && Number.isFinite(length) && components.every(Number.isFinite)) {
      latestOrientation = [x / length, y / length, z / length, w / length]
    }
  }
  return { frame, poseCount: message.poses.length, positions: positions.subarray(0, count), latestOrientation }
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
