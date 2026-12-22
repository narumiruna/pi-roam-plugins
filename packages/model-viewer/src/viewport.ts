import {
  ACESFilmicToneMapping,
  DirectionalLight,
  HemisphereLight,
  MathUtils,
  Mesh,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  WebGLRenderer,
} from "three"
import { OrbitControls } from "three/addons/controls/OrbitControls.js"
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js"
import type { Model } from "./model.ts"

export function createViewport(canvas: HTMLCanvasElement, { root, bounds }: Model) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = ACESFilmicToneMapping
  const scene = new Scene()
  const light = new DirectionalLight(0xfff4e6, 2.3)
  light.position.set(-4, 7, 3)
  scene.add(root, light, new HemisphereLight(0xffffff, 0xabb6cc, 0.65))

  // Metal surfaces need something to reflect, even with direct lighting.
  const room = new RoomEnvironment()
  const generator = new PMREMGenerator(renderer)
  const environment = generator.fromScene(room, 0.04)
  scene.environment = environment.texture
  scene.environmentIntensity = 0.55
  room.dispose()
  generator.dispose()

  const { radius, center } = bounds
  const camera = new PerspectiveCamera(36, 1, radius / 1000, radius * 200)
  const distance = (1.08 * radius) / Math.sin(MathUtils.degToRad(camera.fov / 2))
  camera.position.set(1.2, 0.8, 1.8).setLength(distance).add(center)
  const controls = new OrbitControls(camera, canvas)
  controls.target.copy(center)
  controls.minDistance = radius * 0.05
  controls.maxDistance = radius * 100
  controls.update()
  controls.saveState()

  const draw = () => renderer.render(scene, camera)
  controls.addEventListener("change", draw)
  // The file pane keeps the viewer hidden (zero size) until it reports 'shown'.
  const resize = new ResizeObserver(() => {
    const { clientWidth: width, clientHeight: height } = canvas
    if (!width || !height) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.zoom = Math.min(1, camera.aspect)
    controls.zoom0 = camera.zoom
    camera.updateProjectionMatrix()
    draw()
  })
  resize.observe(canvas)

  return {
    reset: () => controls.reset(),
    wireframe(enabled: boolean) {
      root.traverse((node) => {
        if (!(node instanceof Mesh)) return
        for (const material of [node.material].flat()) material.wireframe = enabled
      })
      draw()
    },
    dispose() {
      resize.disconnect()
      controls.removeEventListener("change", draw)
      controls.dispose()
      environment.dispose()
      renderer.dispose()
    },
  }
}
