import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { heightPalette, type HeightLimits, type RenderCloud } from './cloudRenderData'
import { defaultTrajectoryStyle, type Trajectory, type TrajectoryStyle } from './trajectory'

type ViewportProps = {
  cloud: RenderCloud | null
  trajectory: Trajectory | null
  trajectoryStyle: TrajectoryStyle
  heightLimits: HeightLimits
  showHeightLegend: boolean
  solidColor: string | null
  bev: boolean
  pointSize: number
  gridVisible: boolean
  fitRequest: number
  waitingText: string
}

type Scene = {
  points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  path: Line2
  pathEnd: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
  grid: THREE.GridHelper
  fit: () => void
  setBev: (enabled: boolean) => void
  render: () => void
}

type ViewState = {
  position: THREE.Vector3
  target: THREE.Vector3
  maxDistance: number
  moved: boolean
}

const vertical = new THREE.Vector3(0, 0, 1)
const viewDirection = new THREE.Vector3(1.05, -1.5, 0.95).normalize()
const heightFormatter = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 8 })

export function CloudViewport({
  cloud, trajectory, trajectoryStyle, heightLimits, showHeightLegend, solidColor, bev,
  pointSize, gridVisible, fitRequest, waitingText,
}: ViewportProps) {
  const container = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene | null>(null)
  const hasFitted = useRef(false)
  const [error, setError] = useState('')
  const hasFittedPath = useRef(false)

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

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    const canvas = renderer.domElement
    canvas.setAttribute('aria-label', '可旋转、平移和缩放的三维点云与轨迹')
    element.appendChild(canvas)

    const world = new THREE.Scene()
    world.background = new THREE.Color('#090f19')
    const perspective = new THREE.PerspectiveCamera(48, 1, 0.1, 5000)
    perspective.up.set(0, 0, 1)
    perspective.position.copy(viewDirection).multiplyScalar(80)
    const overhead = new THREE.OrthographicCamera(-25, 25, 25, -25, 0.1, 5000)
    overhead.up.set(0, 1, 0)
    overhead.position.set(0, 0, 80)

    let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = perspective
    let controls = new OrbitControls(camera, canvas)
    let aspect = 1
    let moved = false
    const views = new Map<THREE.Camera, ViewState>()
    let rotationDrag: { pointerId: number; x: number } | null = null
    const markMoved = () => { moved = true }
    const points = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({ sizeAttenuation: false, vertexColors: true }),
    )
    const grid = new THREE.GridHelper(100, 20, '#354a64', '#202c41')
    grid.rotation.x = Math.PI / 2
    grid.position.z = -0.02
    const path = new Line2(
      new LineGeometry(),
      new LineMaterial({ color: defaultTrajectoryStyle.color, linewidth: defaultTrajectoryStyle.width, depthTest: false, depthWrite: false }),
    )
    const pathEnd = new THREE.Points(
      new THREE.BufferGeometry(),
      new THREE.PointsMaterial({
        color: defaultTrajectoryStyle.color, size: 6, sizeAttenuation: false, depthTest: false, depthWrite: false,
      }),
    )
    path.visible = false
    pathEnd.visible = false
    path.renderOrder = 1
    pathEnd.renderOrder = 2
    world.add(points, grid, path, pathEnd)

    let frame: number | null = null
    const render = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        renderer.render(world, camera)
      })
    }
    const stopRotation = () => {
      if (!rotationDrag) return
      const { pointerId } = rotationDrag
      rotationDrag = null
      if (canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId)
    }

    const startRotation = (event: PointerEvent) => {
      if (camera !== overhead || event.button !== 2 || event.buttons !== 2) return
      event.preventDefault()
      event.stopImmediatePropagation()
      rotationDrag = { pointerId: event.pointerId, x: event.clientX }
      canvas.setPointerCapture(event.pointerId)
    }

    const rotateOverhead = (event: PointerEvent) => {
      if (rotationDrag?.pointerId !== event.pointerId) return
      if (!(event.buttons & 2)) {
        stopRotation()
        return
      }

      const dx = event.clientX - rotationDrag.x
      rotationDrag.x = event.clientX
      if (!dx || !canvas.clientWidth) return
      const angle = dx * 2 * Math.PI / canvas.clientWidth
      // Roll around Z while keeping the camera directly above the target.
      overhead.up.applyAxisAngle(vertical, angle).normalize()
      overhead.lookAt(controls.target)
      markMoved()
      render()
    }

    const endRotation = (event: PointerEvent) => {
      if (event.pointerId === rotationDrag?.pointerId) stopRotation()
    }

    const setOverheadWidth = () => {
      overhead.left = -overhead.top * aspect
      overhead.right = overhead.top * aspect
    }

    const fit = () => {
      moved = false
      const pathGeometry = path.visible ? path.geometry : pathEnd.visible ? pathEnd.geometry : null
      if (camera === overhead) {
        const bounds = points.geometry.boundingBox?.clone() ?? new THREE.Box3()
        if (pathGeometry?.boundingBox) bounds.union(pathGeometry.boundingBox)
        if (bounds.isEmpty()) bounds.set(new THREE.Vector3(-25, -25, 0), new THREE.Vector3(25, 25, 0))
        const size = bounds.getSize(new THREE.Vector3())
        const x = Math.abs(overhead.up.x)
        const y = Math.abs(overhead.up.y)
        const screenWidth = y * size.x + x * size.y
        const screenHeight = x * size.x + y * size.y
        overhead.top = Math.max(screenHeight, screenWidth / aspect, 1) * 0.57
        overhead.bottom = -overhead.top
        setOverheadWidth()
        overhead.zoom = 1
        const altitude = Math.max(size.x, size.y, size.z, 1) * 1.5
        bounds.getCenter(controls.target)
        overhead.position.copy(controls.target)
        overhead.position.z += altitude
        overhead.near = Math.max(altitude / 10_000, 0.001)
        overhead.far = altitude * 3
      } else {
        let bounds = points.geometry.boundingSphere?.clone()
        if (pathGeometry?.boundingSphere) {
          bounds = bounds ? bounds.union(pathGeometry.boundingSphere) : pathGeometry.boundingSphere
        }
        const radius = Math.max(bounds?.radius ?? 25, 0.5)
        const verticalAngle = THREE.MathUtils.degToRad(perspective.fov * 0.5)
        const halfAngle = Math.min(verticalAngle, Math.atan(Math.tan(verticalAngle) * aspect))
        const distance = radius * 1.12 / Math.sin(halfAngle)
        controls.target.copy(bounds?.center ?? new THREE.Vector3())
        perspective.position.copy(controls.target).addScaledVector(viewDirection, distance)
        perspective.near = Math.max(distance / 10_000, 0.001)
        perspective.far = Math.max(distance * 50, 500)
        controls.maxDistance = perspective.far * 0.5
      }
      camera.updateProjectionMatrix()
      controls.update()
      render()
    }

    const setBev = (enabled: boolean) => {
      const next = enabled ? overhead : perspective
      if (camera === next) return
      stopRotation()
      views.set(camera, {
        position: camera.position.clone(),
        target: controls.target.clone(),
        maxDistance: controls.maxDistance,
        moved,
      })
      controls.dispose()
      camera = next
      controls = new OrbitControls(camera, canvas)
      controls.enableRotate = !enabled
      if (enabled) {
        controls.mouseButtons.LEFT = THREE.MOUSE.PAN
        controls.touches.ONE = THREE.TOUCH.PAN
        controls.minZoom = 0.02
        controls.maxZoom = 100
      }
      canvas.setAttribute('aria-label', enabled ? '可旋转、平移和缩放的 BEV 点云与轨迹' : '可旋转、平移和缩放的三维点云与轨迹')
      controls.addEventListener('change', render)
      controls.addEventListener('start', markMoved)
      const saved = views.get(camera)
      if (!saved) {
        fit()
        return
      }
      camera.position.copy(saved.position)
      controls.target.copy(saved.target)
      controls.maxDistance = saved.maxDistance
      moved = saved.moved
      controls.update()
      render()
    }

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = element
      if (!width || !height) return
      renderer.setSize(width, height)
      aspect = width / height
      perspective.aspect = aspect
      perspective.updateProjectionMatrix()
      setOverheadWidth()
      overhead.updateProjectionMatrix()
      if (!moved && (points.geometry.boundingSphere || pathEnd.visible)) fit()
      else render()
    }

    scene.current = { points, path, pathEnd, grid, fit, setBev, render }
    controls.addEventListener('change', render)
    controls.addEventListener('start', markMoved)
    controls.update()
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    canvas.addEventListener('pointerdown', startRotation, true)
    canvas.addEventListener('pointermove', rotateOverhead)
    canvas.addEventListener('lostpointercapture', endRotation)
    resize()

    return () => {
      scene.current = null
      observer.disconnect()
      if (frame !== null) cancelAnimationFrame(frame)
      stopRotation()
      canvas.removeEventListener('pointerdown', startRotation, true)
      canvas.removeEventListener('pointermove', rotateOverhead)
      canvas.removeEventListener('lostpointercapture', endRotation)
      controls.dispose()
      points.geometry.dispose()
      points.material.dispose()
      path.geometry.dispose()
      path.material.dispose()
      pathEnd.geometry.dispose()
      pathEnd.material.dispose()
      grid.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }, [])

  useEffect(() => {
    const viewport = scene.current
    if (!viewport) return
    const geometry = new THREE.BufferGeometry()
    if (cloud?.bounds) {
      geometry.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3))
      geometry.setAttribute('color', new THREE.BufferAttribute(cloud.colors, 3))
      const center = new THREE.Vector3(...cloud.bounds.center)
      const halfSize = new THREE.Vector3(...cloud.bounds.halfSize)
      geometry.boundingSphere = new THREE.Sphere(center, cloud.bounds.radius)
      geometry.boundingBox = new THREE.Box3(center.clone().sub(halfSize), center.clone().add(halfSize))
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
    } else if (!cloud) {
      hasFitted.current = false
    }
    viewport.render()
  }, [cloud])

  useEffect(() => {
    const viewport = scene.current
    if (!viewport) return
    const positions = trajectory?.positions
    const geometry = new LineGeometry()
    const endpoint = new THREE.BufferGeometry()
    if (positions?.length) {
      if (positions.length >= 6) geometry.setPositions(positions)
      endpoint.setAttribute('position', new THREE.BufferAttribute(positions.slice(-3), 3))
      endpoint.computeBoundingSphere()
      endpoint.computeBoundingBox()
    }
    viewport.path.geometry.dispose()
    viewport.path.geometry = geometry
    viewport.path.visible = !!positions && positions.length >= 6
    viewport.pathEnd.geometry.dispose()
    viewport.pathEnd.geometry = endpoint
    viewport.pathEnd.visible = !!positions?.length
    if (!positions?.length) hasFittedPath.current = false
    viewport.render()
  }, [trajectory])

  useEffect(() => {
    if (cloud?.bounds && !hasFitted.current) {
      scene.current?.fit()
      hasFitted.current = true
    } else if (!cloud?.bounds && trajectory?.positions.length && !hasFittedPath.current) {
      scene.current?.fit()
      hasFittedPath.current = true
    }
  }, [cloud, trajectory])

  useEffect(() => {
    const viewport = scene.current
    if (!viewport) return
    const material = viewport.points.material
    material.size = pointSize
    const vertexColors = solidColor === null
    if (material.vertexColors !== vertexColors) {
      material.vertexColors = vertexColors
      material.needsUpdate = true
    }
    material.color.set(solidColor ?? '#ffffff')
    viewport.grid.visible = gridVisible
    viewport.render()
  }, [pointSize, gridVisible, solidColor])

  useEffect(() => {
    const viewport = scene.current
    if (!viewport) return
    viewport.path.material.color.set(trajectoryStyle.color)
    viewport.path.material.linewidth = trajectoryStyle.width
    viewport.pathEnd.material.color.set(trajectoryStyle.color)
    viewport.pathEnd.material.size = Math.max(3, trajectoryStyle.width * 2.4)
    viewport.render()
  }, [trajectoryStyle])

  useEffect(() => {
    scene.current?.setBev(bev)
  }, [bev])

  useEffect(() => {
    if (fitRequest) scene.current?.fit()
  }, [fitRequest])

  const placeholder = error || (!cloud?.positions.length && !trajectory?.positions.length && waitingText)
  return (
    <div className="viewport">
      <div className="canvas-host" ref={container} />
      {placeholder && (
        <div className="viewport-message">
          <span className="target" aria-hidden="true" />
          {placeholder}
        </div>
      )}
      {!error && showHeightLegend && solidColor === null && (
        <aside className="height-legend" aria-label="Z 高度色带">
          <div className="height-legend-heading">Z 高度 <span>m</span></div>
          <div className="height-ramp" style={{ background: `linear-gradient(90deg, ${heightPalette.join(', ')})` }} />
          <div className="height-labels">
            <span>≤ {heightFormatter.format(heightLimits[0])}</span>
            <span>≥ {heightFormatter.format(heightLimits[1])}</span>
          </div>
        </aside>
      )}
      <div className="viewport-axes" aria-label="坐标轴标记">
        {bev ? <span>XY 俯视</span> : <><span>X</span><span>Y</span><span>Z ↑</span></>}
      </div>
      <p className="viewport-hint">{bev ? '左键平移 · 右键旋转 · 滚轮缩放' : '左键旋转 · 右键平移 · 滚轮缩放'}</p>
    </div>
  )
}
