import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import { createFacade } from '../dist/index.mjs'

const vec = (...xyz) => new T.Vector3(...xyz)
const pos = node => node.getWorldPosition(vec()).toArray()
const paint = () => new T.DataTexture(new Uint8Array([80, 124, 156, 255]), 1, 1)
function street(scale = 1, z = -.5) {
  const px = (...xy) => xy.map(v => v * scale)
  return {
    at: [5, 1, 8], canvas: px(64, 64), p: 16 * scale, anchor: px(32, 60),
    layers: [
      { id: 'wall', map: 'paint', z },
      { id: 'door', parent: 'wall', map: 'paint', rect: px(34, 36, 46, 60), closed: 'door', hit: 'panel' },
      { id: 'window', parent: 'wall', map: 'paint', rect: px(8, 16, 24, 32), closed: 'window' }
    ],
    sockets: [
      { id: 'panel', parent: 'wall', at: px(40, 60) },
      { id: 'entry', at: px(40, 60) }
    ],
    hits: [{ id: 'entry', rect: px(34, 36, 46, 60), z: -.8 }]
  }
}
function pick(h, origin, direction = vec(0, 0, -1)) {
  h.root.updateMatrixWorld()
  return new T.Raycaster(origin, direction).intersectObjects(h.hits, false).map(x => x.object.name)
}
test('street: change resolution or recess a wall without moving the threshold', () => {
  for (const [scale, z] of [[1, -.5], [2, -.5], [2, -.75]]) {
    const h = createFacade(T, street(scale, z), { paint: paint() })
    assert.deepEqual(pos(h.sockets.panel), [5.5, 1, 8 + z])
    assert.deepEqual(pos(h.sockets.entry), [5.5, 1, 8])
    const ray = vec(5.55, 1.4, 10)
    assert.deepEqual(pick(h, ray), ['panel', 'entry'])
    assert.deepEqual(pick(h, vec(6.1, 1.4, 10)), [])
    h.apply({ open: { door: true, window: true } })
    assert.deepEqual(pick(h, ray), ['entry'])
    assert.equal(h.root.getObjectByName('window').visible, false)
    h.apply({})
    assert.deepEqual(pick(h, ray), ['panel', 'entry'])
    assert.equal(h.root.getObjectByName('window').visible, true)
    h.dispose()
  }
})

test('counter: flat top, cut only the foreground, retain hysteresis while hidden', () => {
  const h = createFacade(T, {
    canvas: [32, 16], anchor: [16, 16], p: 16,
    layers: [
      { id: 'shelf', map: 'a', z: -1.5, hit: 'shelf' },
      { id: 'front', map: 'a', hit: 'front', cut: 'desk' },
      { id: 'top', map: 'a', slope: { front: 1, back: 1, depth: .8 }, hit: 'top', cut: 'desk' }
    ]
  }, { a: paint() })
  const above = vec(.1, 3, -.4), down = vec(0, -1, 0)
  assert.deepEqual(pick(h, above, down), ['top'])
  const [desk] = h.occluders
  const blocked = (x, wasCut) => desk.blocked(vec(x, .6, 4), vec(x, .2, -1), vec(x, 2, -1), wasCut, .05)
  assert.equal(blocked(.9, false), true)
  assert.equal(blocked(1.02, false), false)
  assert.equal(desk.blocked(vec(0, 2, 3), vec(0, 1.5, 1), vec(0, 2, 1)), false)
  assert.equal(desk.blocked(vec(0, .5, 2), vec(0, .1, 1), vec(0, .9, 1)), false)
  h.apply({ cut: { desk: true } })
  assert.equal(blocked(.9, true), true)
  assert.equal(blocked(1.02, true), true)
  assert.equal(blocked(1.06, true), false)
  assert.deepEqual(pick(h, above, down), [])
  assert.deepEqual(pick(h, vec(.1, .7, 2)), ['shelf'])
  const visible = []
  h.root.traverseVisible(o => { if (o.isMesh && o.material.visible) visible.push(o.name) })
  assert.deepEqual(visible, ['shelf'])
  h.apply({})
  assert.deepEqual(pick(h, above, down), ['top'])
  h.dispose()
})

function lodge() {
  return {
    canvas: [24, 16], anchor: [12, 16], p: [12, 8],
    body: { size: [1.9, 2, 1], center: [0, 1, -.6], color: 0x684f45 },
    layers: [
      { id: 'wall', map: 'a', light: { id: 'lamp', mask: 'b', intensity: 1.6 } },
      { id: 'snow', map: 'a', hit: 'roof', cut: 'roof', z: .2,
        slope: { depth: 1, rows: [[0, 1.2, 2], [.5, 1, 2.25], [1, .8, 3]] } }
    ]
  }
}
test('snow lodge: a tapering ridge and the air underneath have different hits', () => {
  const h = createFacade(T, lodge(), { a: paint(), b: paint() })
  assert.deepEqual(pick(h, vec(0, 2.6, 2)), ['roof'])
  assert.deepEqual(pick(h, vec(1.1, 2.6, 2)), [])
  assert.deepEqual(pick(h, vec(0, 1.95, 2)), [])
  assert.equal(h.root.children.some(o => o.geometry?.type === 'BoxGeometry'), true)
  assert.equal(h.occluders[0].blocked(vec(0, 2.6, 2), vec(0, 1.95, -1), vec(0, 2.6, -1)), true)
  h.dispose()
})

test('window: preserve prior shader hooks and replay the same absolute intensity', () => {
  const spec = lodge()
  spec.layers[0].configure = m => {
    m.customProgramCacheKey = () => 'weather'
    m.onBeforeCompile = function (shader) { shader.uniforms.weather = { value: this } }
  }
  const h = createFacade(T, spec, { a: paint(), b: paint() })
  const mat = h.root.getObjectByName('wall').material
  const shader = { uniforms: {}, fragmentShader: T.ShaderLib.lambert.fragmentShader }
  mat.onBeforeCompile(shader)
  assert.equal(shader.uniforms.weather.value, mat)
  assert.match(mat.customProgramCacheKey(), /weather.*facade/)
  assert.equal(mat.alphaTest, .5)
  assert.equal(mat.depthWrite, true)
  assert.equal(mat.map.colorSpace, T.SRGBColorSpace)
  assert.equal(mat.map.magFilter, T.NearestFilter)
  assert.equal(shader.uniforms.facadeMask.value.colorSpace, T.NoColorSpace)
  for (const level of [1, .5, .5, 0, 1, undefined]) {
    h.apply(level == null ? {} : { lights: { lamp: level } })
    assert.equal(shader.uniforms.facadePower.value, (level ?? 0) * 1.6)
  }
  h.dispose()
})

test('swap one layer atomically and release only owned resources exactly once', () => {
  const a = paint(), b = paint(), parent = new T.Group()
  const h = createFacade(T, lodge(), { a, b })
  parent.add(h.root)
  const roof = h.root.getObjectByName('snow'), wall = h.root.getObjectByName('wall')
  const prior = roof.material.map, kept = wall.material.map
  const disposed = []
  const watch = resource => resource.addEventListener('dispose', () => disposed.push(resource))
  for (const x of [a, b, prior, kept, roof.geometry, wall.material]) watch(x)
  assert.throws(() => h.replaceLayer('snow', null))
  assert.equal(roof.material.map, prior)
  h.replaceLayer('snow', b)
  assert.equal(wall.material.map, kept)
  assert.notEqual(roof.material.map, b)
  assert.deepEqual(disposed, [prior])
  watch(roof.material.map)
  h.dispose()
  h.dispose()
  assert.equal(parent.children.length, 0)
  assert.equal(disposed.length, 5)
  assert.equal(new Set(disposed).size, 5)
  assert.ok(!disposed.includes(a) && !disposed.includes(b))
  assert.throws(() => h.replaceLayer('snow', a))
})

test('roof hits follow a moved parent; a hidden parent cannot leave a phantom occluder', () => {
  const spec = lodge()
  spec.layers[0].closed = 'shutter'
  spec.layers[1].parent = 'wall'
  const h = createFacade(T, spec, { a: paint(), b: paint() })
  const world = new T.Group()
  world.position.set(9, 2, -4)
  world.add(h.root)
  h.apply()
  assert.deepEqual(pick(h, vec(9, 4.6, -2)), ['roof'])
  const blocked = () => h.occluders[0].blocked(vec(9, 4.6, -2), vec(9, 3, -5), vec(9, 4.6, -5))
  assert.equal(blocked(), true)
  h.apply({ open: { shutter: true } })
  assert.equal(h.hits.length, 0)
  assert.equal(blocked(), false)
  h.dispose()
})

test('socket follows the rotated wall; a bad replacement keeps the original attached', () => {
  const world = new T.Group(), spec = street(), a = paint()
  const h = createFacade(T, spec, { paint: a })
  world.add(h.root)
  h.root.rotation.y = Math.PI / 2
  const sign = new T.Group()
  h.sockets.panel.add(sign)
  h.apply()
  assert.ok(sign.getWorldPosition(vec()).distanceTo(vec(4.5, 1, 7.5)) < 1e-6)
  assert.ok(h.sockets.panel.getWorldDirection(vec()).distanceTo(vec(1, 0, 0)) < 1e-6)
  const bad = street()
  bad.layers[2].parent = 'missing'
  assert.throws(() => createFacade(T, bad, { paint: a }), /parent/)
  assert.equal(world.children[0], h.root)
  assert.throws(() => createFacade(T, { ...street(), p: 0 }, { paint: a }), /dimensions/)
  h.dispose()
})

test('a shared light or door name is scoped to its instance, even for inherited keys', () => {
  const spec = lodge()
  spec.layers[0].light.id = 'constructor'
  const h = createFacade(T, spec, { a: paint(), b: paint() })
  const g = createFacade(T, spec, { a: paint(), b: paint() })
  const shader = { uniforms: {}, fragmentShader: T.ShaderLib.lambert.fragmentShader }
  g.root.getObjectByName('wall').material.onBeforeCompile(shader)
  h.apply({ lights: { constructor: 1 } })
  assert.equal(shader.uniforms.facadePower.value, 0)
  h.dispose()
  g.dispose()
})

test('engine-three scene.pick: recursive rays skip art, empty pixels and cut subtrees', () => {
  const scene = new T.Scene(), spec = street()
  spec.body = { size: [4, 3, 1], center: [0, 1.5, -1.5], color: 0x445566 }
  spec.layers.push({ id: 'eave', map: 'paint', z: .2, cut: 'front', hit: 'awning' })
  const h = createFacade(T, spec, { paint: paint() })
  scene.add(h.root)
  const ray = new T.Raycaster(vec(5.55, 1.4, 10), vec(0, 0, -1))
  function tap() {
    scene.updateMatrixWorld()
    return ray.intersectObjects(scene.children, true).map(i => i.object.name)
  }
  assert.deepEqual(tap(), ['awning', 'panel', 'entry'])
  const cached = h.hits.slice()
  h.apply({ cut: { front: true }, open: { door: true } })
  assert.deepEqual(tap(), ['entry'])
  assert.deepEqual(ray.intersectObjects(cached, false).map(i => i.object.name), ['entry'])
  ray.ray.origin.x = 6.3
  assert.deepEqual(tap(), [])
  ray.ray.origin.x = 5.55
  h.apply({})
  assert.deepEqual(tap(), ['awning', 'panel', 'entry'])
  h.dispose()
  assert.deepEqual(ray.intersectObjects(cached, false), [])
})
