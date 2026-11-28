import type { RosHeader } from './pointCloud'

type PathMessage = {
  header?: RosHeader
  poses: { header?: RosHeader; pose?: { position?: { x: number; y: number; z: number } } }[]
}

export type Trajectory = {
  frame: string
  positions: Float32Array<ArrayBuffer>
}

export type TrajectoryStyle = { color: string; width: number }
export const defaultTrajectoryStyle: TrajectoryStyle = { color: '#fff0d5', width: 2.5 }

export function decodeTrajectory(message: PathMessage): Trajectory {
  if (!Array.isArray(message.poses)) throw new Error('nav_msgs/Path 缺少 poses')
  const frame = message.header?.frame_id || message.poses[0]?.header?.frame_id || '—'
  const positions = new Float32Array(message.poses.length * 3)
  let count = 0
  for (const entry of message.poses) {
    const position = entry.pose?.position
    if (!position || (entry.header?.frame_id && entry.header.frame_id !== frame)) continue
    const x = Math.fround(position.x)
    const y = Math.fround(position.y)
    const z = Math.fround(position.z)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
    positions[count++] = x
    positions[count++] = y
    positions[count++] = z
  }
  return { frame, positions: positions.subarray(0, count) }
}
