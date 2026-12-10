import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { RenderCloud } from './cloudRenderData'
import type { Trajectory, TrajectoryStyle } from './trajectory'

export type PointShape = 'square' | 'circle'

export type CloudLayer = {
  topic: string
  cloud: RenderCloud
  pointSize: number
  pointShape: PointShape
  solidColor: string | null
  visiblePoints: number
}

export type PathLayer = {
  topic: string
  trajectory: Trajectory
  style: TrajectoryStyle
}

export type CloudViewportHandle = { captureImage: () => Promise<Blob> }

type ViewportProps = {
  ref?: Ref<CloudViewportHandle>
  clouds: CloudLayer[]
  paths: PathLayer[]
  bev: boolean
  gridVisible: boolean
  floatingPosition?: { left: number; top: number } | null
  waitingText: string
  children?: React.ReactNode
}

type Points = THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>
type CloudObject = { points: Points; data: RenderCloud; pointShape: PointShape }
type PoseMarker = THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>
type PathObject = { line: Line2; endpoint: Points; marker: PoseMarker; data: Trajectory | null }

type Scene = CloudViewportHandle & {
  updateLayers: (clouds: CloudLayer[], paths: PathLayer[]) => void
  setBev: (enabled: boolean) => void
  showGrid: (visible: boolean) => void
  showControlsHint: () => void
}

type ViewState = {
  position: THREE.Vector3
  target: THREE.Vector3
  maxDistance: number
  moved: boolean
}

const vertical = new THREE.Vector3(0, 0, 1)
const viewDirection = new THREE.Vector3(1.05, -1.5, 0.95).normalize()
const controlsHintIdleMs = 700

function clipPointCorners(shader: THREE.WebGLProgramParametersWithUniforms) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
    #include <clipping_planes_fragment>
    vec2 pointOffset = gl_PointCoord - vec2(0.5);
    if (dot(pointOffset, pointOffset) > 0.25) discard;
  `)
}

export function CloudViewport({
  ref, clouds, paths, bev, gridVisible, floatingPosition, waitingText, children,
}: ViewportProps) {
  const container = useRef<HTMLDivElement>(null)
  const scene = useRef<Scene | null>(null)
  const [error, setError] = useState('')
  const [controlsHintVisible, setControlsHintVisible] = useState(false)
  const left = floatingPosition?.left
  const top = floatingPosition?.top
  const previousPosition = useRef({ left, top })

  useImperativeHandle(ref, () => ({
    async captureImage() {
      if (!scene.current) throw new Error('地图画面尚不可用。')
      return scene.current.captureImage()
    },
  }), [])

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
    const arrowLight = new THREE.DirectionalLight('#fff6eb', 2.2)
    arrowLight.position.set(1, -2, 3)
    world.add(new THREE.AmbientLight('#e2ebff', 1.4), arrowLight)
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
    let orbitActive = false
    let viewportWidth = 0
    let viewportHeight = 0
    const views = new Map<THREE.Camera, ViewState>()
    let rotationDrag: { pointerId: number; x: number } | null = null
    const cloudObjects = new Map<string, CloudObject>()
    const pathObjects = new Map<string, PathObject>()
    const bounds = new THREE.Box3()
    const grid = new THREE.GridHelper(100, 20, '#354a64', '#202c41')
    grid.rotation.x = Math.PI / 2
    grid.position.z = -0.02
    world.add(grid)

    const endpointGeometry = new THREE.BufferGeometry()
    endpointGeometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3))
    // Rotate the primitives from +Y so the tip follows the pose's local +X axis.
    const shaft = new THREE.CylinderGeometry(0.13, 0.13, 0.95, 12).rotateZ(-Math.PI / 2).translate(-0.26, 0, 0)
    const head = new THREE.ConeGeometry(0.39, 0.92, 16).rotateZ(-Math.PI / 2).translate(0.54, 0, 0)
    const markerGeometry = mergeGeometries([shaft, head])
    shaft.dispose()
    head.dispose()
    const projectedPose = new THREE.Vector3()

    const drawFrame = () => {
      camera.updateMatrixWorld()
      const height = Math.max(1, element.clientHeight)
      for (const { marker } of pathObjects.values()) {
        if (!marker.visible) continue
        const worldHeight = camera === overhead ? (overhead.top - overhead.bottom) / overhead.zoom
          : 2 * Math.max(perspective.near, -projectedPose.copy(marker.position).applyMatrix4(perspective.matrixWorldInverse).z)
            * Math.tan(THREE.MathUtils.degToRad(perspective.fov / 2)) / perspective.zoom
        marker.scale.setScalar(16 * worldHeight / height)
      }
      renderer.render(world, camera)
    }

    let frame: number | null = null
    const render = () => {
      if (frame !== null) return
      frame = requestAnimationFrame(() => {
        frame = null
        drawFrame()
      })
    }

    let hintTimeout: number | undefined
    const showControlsHint = () => {
      if (hintTimeout === undefined) setControlsHintVisible(true)
      window.clearTimeout(hintTimeout)
      hintTimeout = window.setTimeout(() => {
        hintTimeout = undefined
        setControlsHintVisible(false)
      }, controlsHintIdleMs)
    }

    const listenToControls = () => {
      controls.addEventListener('start', () => {
        orbitActive = true
        moved = true
      })
      controls.addEventListener('end', () => { orbitActive = false })
      controls.addEventListener('change', () => {
        if (orbitActive) showControlsHint()
        render()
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
      moved = true
      showControlsHint()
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
      if (camera === overhead) {
        const area = bounds.isEmpty()
          ? new THREE.Box3(new THREE.Vector3(-25, -25, 0), new THREE.Vector3(25, 25, 0))
          : bounds
        const size = area.getSize(new THREE.Vector3())
        const x = Math.abs(overhead.up.x)
        const y = Math.abs(overhead.up.y)
        const screenWidth = y * size.x + x * size.y
        const screenHeight = x * size.x + y * size.y
        overhead.top = Math.max(screenHeight, screenWidth / aspect, 1) * 0.57
        overhead.bottom = -overhead.top
        setOverheadWidth()
        overhead.zoom = 1
        const altitude = Math.max(size.x, size.y, size.z, 1) * 1.5
        area.getCenter(controls.target)
        overhead.position.copy(controls.target)
        overhead.position.z += altitude
        overhead.near = Math.max(altitude / 10_000, 0.001)
        overhead.far = altitude * 3
      } else {
        const sphere = bounds.isEmpty() ? null : bounds.getBoundingSphere(new THREE.Sphere())
        const radius = Math.max(sphere?.radius ?? 25, 0.5)
        const verticalAngle = THREE.MathUtils.degToRad(perspective.fov * 0.5)
        const halfAngle = Math.min(verticalAngle, Math.atan(Math.tan(verticalAngle) * aspect))
        const distance = radius * 1.12 / Math.sin(halfAngle)
        controls.target.copy(sphere?.center ?? new THREE.Vector3())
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
      orbitActive = false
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
      listenToControls()
      showControlsHint()
      const saved = views.get(camera)
      if (!saved?.moved) {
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
      if (!width || !height || (width === viewportWidth && height === viewportHeight)) return
      if (viewportWidth && viewportHeight) showControlsHint()
      viewportWidth = width
      viewportHeight = height
      renderer.setSize(width, height)
      aspect = width / height
      perspective.aspect = aspect
      perspective.updateProjectionMatrix()
      setOverheadWidth()
      overhead.updateProjectionMatrix()
      if (!moved && !bounds.isEmpty()) fit()
      else render()
    }

    const removeCloud = ({ points }: CloudObject) => {
      world.remove(points)
      points.geometry.dispose()
      points.material.dispose()
    }

    const removePath = ({ line, endpoint, marker }: PathObject) => {
      world.remove(line, endpoint, marker)
      line.geometry.dispose()
      line.material.dispose()
      endpoint.material.dispose()
      marker.material.dispose()
    }

    const updateLayers = (cloudLayers: CloudLayer[], pathLayers: PathLayer[]) => {
      const nextClouds = new Set(cloudLayers.map(({ topic }) => topic))
      const nextPaths = new Set(pathLayers.map(({ topic }) => topic))
      let topicsChanged = false
      for (const [topic, object] of cloudObjects) {
        if (nextClouds.has(topic)) continue
        removeCloud(object)
        cloudObjects.delete(topic)
        topicsChanged = true
      }
      for (const [topic, object] of pathObjects) {
        if (nextPaths.has(topic)) continue
        removePath(object)
        pathObjects.delete(topic)
        topicsChanged = true
      }

      bounds.makeEmpty()
      for (const { topic, cloud, pointSize, pointShape, solidColor, visiblePoints } of cloudLayers) {
        let object = cloudObjects.get(topic)
        if (!object) {
          const points = new THREE.Points(new THREE.BufferGeometry(),
            new THREE.PointsMaterial({ sizeAttenuation: false, vertexColors: true }))
          object = { points, data: cloud, pointShape: 'square' }
          cloudObjects.set(topic, object)
          world.add(points)
          topicsChanged = true
        }

        const { points } = object
        if (object.data !== cloud || !points.geometry.getAttribute('position')) {
          const geometry = new THREE.BufferGeometry()
          geometry.setAttribute('position', new THREE.BufferAttribute(cloud.positions, 3))
          geometry.setAttribute('color', new THREE.BufferAttribute(cloud.colors, 3))
          if (cloud.bounds) {
            const center = new THREE.Vector3(...cloud.bounds.center)
            const halfSize = new THREE.Vector3(...cloud.bounds.halfSize)
            geometry.boundingSphere = new THREE.Sphere(center, cloud.bounds.radius)
            geometry.boundingBox = new THREE.Box3(center.clone().sub(halfSize), center.clone().add(halfSize))
          }
          points.geometry.dispose()
          points.geometry = geometry
          object.data = cloud
        }
        points.geometry.setDrawRange(0, visiblePoints)
        points.visible = visiblePoints > 0
        const material = points.material
        material.size = pointSize
        if (object.pointShape !== pointShape) {
          material.onBeforeCompile = pointShape === 'circle' ? clipPointCorners : THREE.Material.prototype.onBeforeCompile
          material.needsUpdate = true
          object.pointShape = pointShape
        }
        if (material.vertexColors !== (solidColor === null)) {
          material.vertexColors = solidColor === null
          material.needsUpdate = true
        }
        material.color.set(solidColor ?? '#ffffff')
        if (points.visible && points.geometry.boundingBox) bounds.union(points.geometry.boundingBox)
      }

      for (const { topic, trajectory, style } of pathLayers) {
        let object = pathObjects.get(topic)
        if (!object) {
          const line = new Line2(new LineGeometry(), new LineMaterial({ depthTest: false, depthWrite: false }))
          const endpoint = new THREE.Points(endpointGeometry,
            new THREE.PointsMaterial({ sizeAttenuation: false, depthTest: false, depthWrite: false }))
          const marker = new THREE.Mesh(markerGeometry, new THREE.MeshLambertMaterial({ depthTest: false, depthWrite: false }))
          line.renderOrder = 1
          endpoint.renderOrder = 2
          marker.renderOrder = 2
          object = { line, endpoint, marker, data: null }
          pathObjects.set(topic, object)
          world.add(line, endpoint, marker)
          topicsChanged = true
        }

        const { line, endpoint, marker } = object
        if (object.data !== trajectory) {
          const { positions, latestOrientation } = trajectory
          const geometry = new LineGeometry()
          if (positions.length >= 6) geometry.setPositions(positions)
          line.geometry.dispose()
          line.geometry = geometry
          line.visible = positions.length >= 6
          endpoint.position.fromArray(positions, positions.length - 3)
          endpoint.visible = !latestOrientation
          marker.position.copy(endpoint.position)
          marker.visible = latestOrientation !== null
          if (latestOrientation) marker.quaternion.set(...latestOrientation)
          object.data = trajectory
        }
        line.material.color.set(style.color)
        line.material.linewidth = style.width
        endpoint.material.color.set(style.color)
        endpoint.material.size = Math.max(3, style.width * 2.4)
        marker.material.color.set(style.color)
        if (line.visible && line.geometry.boundingBox) bounds.union(line.geometry.boundingBox)
        else bounds.expandByPoint(endpoint.position)
      }

      if (!bounds.isEmpty()) {
        const { center, radius } = bounds.getBoundingSphere(new THREE.Sphere())
        const scale = Math.max(1, Math.ceil(radius / 50))
        const spacing = 5 * scale
        grid.scale.setScalar(scale)
        grid.position.x = Math.round(center.x / spacing) * spacing
        grid.position.y = Math.round(center.y / spacing) * spacing
      } else {
        moved = false
      }
      if (!moved && !bounds.isEmpty()) {
        camera.updateMatrixWorld()
        const poseOutsideView = Array.from(pathObjects.values()).some(({ endpoint }) => {
          const { x, y, z } = projectedPose.copy(endpoint.position).project(camera)
          return Math.abs(x) > 0.94 || Math.abs(y) > 0.94 || Math.abs(z) > 1
        })
        if (topicsChanged || poseOutsideView) fit()
        else render()
      } else render()
    }

    scene.current = {
      updateLayers,
      setBev,
      showControlsHint,
      showGrid: (visible) => { grid.visible = visible; render() },
      captureImage: () => new Promise<Blob>((resolve, reject) => {
        if (renderer.getContext().isContextLost() || !canvas.width || !canvas.height) {
          reject(new Error('地图画面尚不可用。'))
          return
        }
        // Snapshot in the same task as rendering, before WebGL clears its drawing buffer.
        drawFrame()
        canvas.toBlob((blob) => {
          if (blob) resolve(blob)
          else reject(new Error('无法生成地图图片。'))
        }, 'image/png')
      }),
    }
    listenToControls()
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
      window.clearTimeout(hintTimeout)
      if (frame !== null) cancelAnimationFrame(frame)
      stopRotation()
      canvas.removeEventListener('pointerdown', startRotation, true)
      canvas.removeEventListener('pointermove', rotateOverhead)
      canvas.removeEventListener('lostpointercapture', endRotation)
      controls.dispose()
      cloudObjects.forEach(removeCloud)
      pathObjects.forEach(removePath)
      endpointGeometry.dispose()
      markerGeometry.dispose()
      grid.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }, [])

  useEffect(() => {
    scene.current?.updateLayers(clouds, paths)
  }, [clouds, paths])

  useEffect(() => {
    scene.current?.showGrid(gridVisible)
  }, [gridVisible])

  useEffect(() => {
    scene.current?.setBev(bev)
  }, [bev])

  useEffect(() => {
    const previous = previousPosition.current
    if (previous.left === left && previous.top === top) return
    previousPosition.current = { left, top }
    scene.current?.showControlsHint()
  }, [left, top])

  const placeholder = error || (!clouds.some(({ visiblePoints }) => visiblePoints > 0) && !paths.length && waitingText)
  return (
    <div className="viewport">
      <div className="canvas-host" ref={container} />
      {children}
      {placeholder && (
        <div className="viewport-message">
          <span className="target" aria-hidden="true" />
          {placeholder}
        </div>
      )}
      {controlsHintVisible && (
        <p className="viewport-hint">{bev ? '左键平移 · 右键旋转 · 滚轮缩放' : '左键旋转 · 右键平移 · 滚轮缩放'}</p>
      )}
    </div>
  )
}
