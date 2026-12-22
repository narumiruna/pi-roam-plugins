import {
  Box3,
  Line,
  LoadingManager,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Points,
  SkinnedMesh,
  Sphere,
  Texture,
  TextureLoader,
} from "three"
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js"
import { OBJLoader } from "three/addons/loaders/OBJLoader.js"
import { STLLoader } from "three/addons/loaders/STLLoader.js"

export class ExternalResource extends Error {}

async function gltf(bytes: ArrayBuffer) {
  const manager = new LoadingManager()
  manager.setURLModifier((url) => {
    if (url.startsWith("blob:") || url.startsWith("data:image/")) return url
    throw new ExternalResource()
  })
  const loader = new GLTFLoader(manager)
  loader.register((parser) => {
    const { buffers = [], images = [] } = parser.json
    for (const { uri } of [...buffers, ...images]) {
      if (uri !== undefined && !uri.startsWith("data:")) throw new ExternalResource()
    }
    // Pi permits data/blob images but not fetch(data:…) or fetch(blob:…).
    parser.textureLoader = new TextureLoader(manager)
    const binary = parser.loadBuffer.bind(parser)
    parser.loadBuffer = async (index) => {
      const uri: string | undefined = buffers[index].uri
      if (uri === undefined) return binary(index)
      const comma = uri.indexOf(",")
      if (!uri.slice(0, comma).endsWith(";base64")) throw new Error("Expected a base64 buffer")
      const decoded = atob(uri.slice(comma + 1))
      const data = new Uint8Array(decoded.length)
      for (let i = 0; i < decoded.length; i++) data[i] = decoded.charCodeAt(i)
      return data.buffer
    }
    return { name: "embedded-resources" }
  })
  return (await loader.parseAsync(bytes, "")).scene
}

function stl(bytes: ArrayBuffer) {
  // STLLoader allocates arrays from the binary header before reading any faces.
  const faces = new DataView(bytes).getUint32(80, true)
  if (84 + faces * 50 !== bytes.byteLength) {
    const prefix = new TextDecoder().decode(bytes.slice(0, 9))
    if (!prefix.trimStart().startsWith("solid")) throw new Error("Invalid STL length")
  }
  const geometry = new STLLoader().parse(bytes)
  return new Mesh(
    geometry,
    new MeshStandardMaterial({ vertexColors: geometry.hasAttribute("color") }),
  )
}

async function parse(name: string, bytes: ArrayBuffer) {
  switch (name.split(".").at(-1)?.toLowerCase()) {
    case "obj":
      return new OBJLoader().parse(new TextDecoder().decode(bytes))
    case "stl":
      return stl(bytes)
    case "gltf":
    case "glb":
      return gltf(bytes)
    default:
      throw new Error("Unknown model format")
  }
}

export type Model = { root: Object3D; bounds: Sphere }

export async function readModel(name: string, bytes: ArrayBuffer): Promise<Model> {
  const root = await parse(name, bytes)
  const bounds = new Box3().setFromObject(root, true).getBoundingSphere(new Sphere())
  if (bounds.radius <= 0 || !Number.isFinite(bounds.radius)) throw new Error("Empty model")
  return { root, bounds }
}

export function disposeModel(root: Object3D) {
  const resources = new Set<{ dispose(): void }>()
  root.traverse((node) => {
    if (!(node instanceof Mesh || node instanceof Line || node instanceof Points)) return
    resources.add(node.geometry)
    if (node instanceof SkinnedMesh) resources.add(node.skeleton)
    for (const material of [node.material].flat()) {
      resources.add(material)
      for (const value of Object.values(material)) {
        if (value instanceof Texture) resources.add(value)
      }
    }
  })
  for (const resource of resources) resource.dispose()
}
