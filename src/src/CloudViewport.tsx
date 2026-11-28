import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { PointCloud } from './pointCloud'

type ViewportProps = {
  cloud: PointCloud | null
  pointSize: number
  gridVisible: boolean
  fitRequest: number
  waitingText: string
}

type Scene = {
  points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  grid: THREE.GridHelper
  fit: () => void
  render: () => void
}

const viewDirection = new THREE.Vector3(1.05, -1.5, 0.95).normalize()
const lowColor = new THREE.Color('#3b86e9')
const highColor = new THREE.Color('#8bf1cb')

export function CloudViewport({ cloud, pointSize, gridVisible, fitRequest, waitingText }: ViewportProps) {
  const container = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene | null>(null)
  const hasFitted = useRef(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = container.current
    if (!element) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true })
    } catch {
      setError('无法启动 WebGL 2，请检查浏览器的硬件加速设置。')
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.domElement.setAttribute('aria-label', '可旋转、平移和缩放的三维点云')
    element.appendChild(renderer.domElement)

    const world = new THREE.Scene()
    world.background = new THREE.Color('#090f19')
    const camera = new THREE.PerspectiveCamera(48, 1, 0.1, 5000)
    camera.up.set(0, 0, 1)
    camera.position.copy(viewDirection).multiplyScalar(80)

    const controls = new OrbitControls(camera, renderer.domElement)
    const points = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true }),
    )
    const grid = new THREE.GridHelper(100, 20, '#354a64', '#202c41')
    grid.rotation.x = Math.PI / 2
    grid.position.z = -0.02
    world.add(points, grid)

    const render = () => renderer.render(world, camera)
    const fit = () => {
      const bounds = points.geometry.boundingSphere
      const radius = Math.max(bounds?.radius ?? 25, 0.5)
      const verticalAngle = THREE.MathUtils.degToRad(camera.fov * 0.5)
      const halfAngle = Math.min(verticalAngle, Math.atan(Math.tan(verticalAngle) * camera.aspect))
      const distance = radius * 1.12 / Math.sin(halfAngle)
      controls.target.copy(bounds?.center ?? new THREE.Vector3())
      camera.position.copy(controls.target).addScaledVector(viewDirection, distance)
      camera.near = Math.max(distance / 10_000, 0.001)
      camera.far = Math.max(distance * 50, 500)
      controls.maxDistance = camera.far * 0.5
      camera.updateProjectionMatrix()
      controls.update()
      render()
    }

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = element
      if (!width || !height) return
      renderer.setSize(width, height)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      render()
    }

    scene.current = { points, grid, fit, render }
    controls.addEventListener('change', render)
    controls.update()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    resize()

    return () => {
      scene.current = null
      observer.disconnect()
      controls.dispose()
      points.geometry.dispose()
      points.material.dispose()
      grid.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  useEffect(() => {
    const viewport = scene.current
    if (!viewport) return
    const geometry = new THREE.BufferGeometry()
    const positions = cloud?.positions
    if (positions?.length) {
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      const colors = new Float32Array(positions.length)
      const color = new THREE.Color()
      const box = geometry.boundingBox!
      const heightRange = Math.max(box.max.z - box.min.z, 0.01)
      for (let offset = 0; offset < positions.length; offset += 3) {
        const height = (positions[offset + 2] - box.min.z) / heightRange
        color.copy(lowColor).lerp(highColor, Math.sqrt(height)).toArray(colors, offset)
      }
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    }
    viewport.points.geometry.dispose()
    viewport.points.geometry = geometry

    const bounds = geometry.boundingSphere
    if (bounds) {
      const scale = Math.max(1, Math.ceil(bounds.radius / 50))
      const spacing = 5 * scale
      viewport.grid.scale.setScalar(scale)
      viewport.grid.position.x = Math.round(bounds.center.x / spacing) * spacing
      viewport.grid.position.y = Math.round(bounds.center.y / spacing) * spacing
      if (!hasFitted.current) {
        viewport.fit()
        hasFitted.current = true
      }
    } else if (!cloud) {
      hasFitted.current = false
    }
    viewport.render()
  }, [cloud])

  useEffect(() => {
    const viewport = scene.current
    if (!viewport) return
    viewport.points.material.size = pointSize
    viewport.grid.visible = gridVisible
    viewport.render()
  }, [pointSize, gridVisible])

  useEffect(() => {
    if (fitRequest) scene.current?.fit()
  }, [fitRequest])

  const placeholder = error || (!cloud?.positions.length && waitingText)
  return (
    <div className="viewport">
      <div className="canvas-host" ref={container} />
      {placeholder && (
        <div className="viewport-message">
          <span className="target" aria-hidden="true" />
          {placeholder}
        </div>
      )}
      <div className="viewport-axes" aria-label="坐标轴标记">
        <span>X</span><span>Y</span><span>Z ↑</span>
      </div>
      <p className="viewport-hint">左键旋转 · 右键平移 · 滚轮缩放</p>
    </div>
  )
}
