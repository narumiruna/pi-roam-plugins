import assert from "node:assert/strict"
import { test } from "node:test"
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from "three"
import { disposeModel, ExternalResource, readModel } from "../src/model.ts"

const positions = new Float32Array([0, 0, 0, 4, 0, 0, 0, 3, 0])
const triangle = {
  asset: { version: "2.0" },
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, translation: [10, 5, -20] }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  accessors: [
    { bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [0, 0, 0], max: [4, 3, 0] },
  ],
  bufferViews: [{ buffer: 0, byteLength: positions.byteLength }],
}

function json(data: object) {
  return new TextEncoder().encode(JSON.stringify(data)).buffer
}

function glb() {
  const scene = json({ ...triangle, buffers: [{ byteLength: positions.byteLength }] })
  const length = Math.ceil(scene.byteLength / 4) * 4
  const bytes = new ArrayBuffer(28 + length + positions.byteLength)
  new Uint32Array(bytes, 0, 5).set([0x46546c67, 2, bytes.byteLength, length, 0x4e4f534a])
  new Uint8Array(bytes, 20, length).fill(32).set(new Uint8Array(scene))
  new Uint32Array(bytes, 20 + length, 2).set([positions.byteLength, 0x004e4942])
  new Float32Array(bytes, 28 + length).set(positions)
  return bytes
}

test("GLB and embedded glTF frame the translated geometry without a network request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"))
  const uri = `data:application/octet-stream;base64,${Buffer.from(positions.buffer).toString("base64")}`
  const gltf = json({ ...triangle, buffers: [{ byteLength: positions.byteLength, uri }] })
  for (const model of [await readModel("tank.GLB", glb()), await readModel("tank.gltf", gltf)]) {
    assert.deepEqual(model.bounds.center.toArray(), [12, 6.5, -20])
    assert.equal(model.bounds.radius, 2.5)
    disposeModel(model.root)
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test("external buffers and images are rejected before any request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected request"))
  for (const resource of [
    { buffers: [{ uri: "tank.bin" }] },
    { images: [{ uri: "https://example.org/tank.png" }] },
    { images: [{ uri: "/private" }] },
  ]) {
    await assert.rejects(
      readModel("tank.gltf", json({ ...triangle, ...resource })),
      ExternalResource,
    )
  }
  assert.equal(fetch.mock.callCount(), 0)
})

test("OBJ, ASCII STL and binary STL load the same triangle", async () => {
  const encoder = new TextEncoder()
  const obj = encoder.encode("mtllib hull.mtl\nv 0 0 0\nv 4 0 0\nv 0 3 0\nf 1 2 3\n")
  const stl = encoder.encode(`solid hull
facet normal 0 0 1
outer loop
vertex 0 0 0
vertex 4 0 0
vertex 0 3 0
endloop
endfacet
endsolid hull`)
  const binary = new ArrayBuffer(134)
  new DataView(binary).setUint32(80, 1, true)
  new Float32Array(binary, 96, positions.length).set(positions)
  for (const model of [
    await readModel("hull.obj", obj.buffer),
    await readModel("hull.stl", stl.buffer),
    await readModel("hull.stl", binary),
  ]) {
    assert.equal(model.bounds.radius, 2.5)
    disposeModel(model.root)
  }
})

test("rejects empty geometry, invalid GLB and truncated STL", async () => {
  await assert.rejects(readModel("empty.obj", new ArrayBuffer(0)), /Empty model/)
  await assert.rejects(readModel("bad.glb", new ArrayBuffer(12)))
  const truncated = new ArrayBuffer(84)
  new DataView(truncated).setUint32(80, 2, true)
  await assert.rejects(readModel("bad.stl", truncated), /Invalid STL length/)
})

test("shared geometry, materials and textures are released once on close", (t) => {
  const texture = new Texture()
  const material = new MeshStandardMaterial({ map: texture })
  const mesh = new Mesh(new BoxGeometry(), material)
  const calls = [mesh.geometry, material, texture].map((item) => t.mock.method(item, "dispose"))
  disposeModel(new Group().add(mesh, mesh.clone()))
  for (const call of calls) assert.equal(call.mock.callCount(), 1)
})
