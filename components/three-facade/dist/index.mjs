// Drawing coordinates are shared by all layers. Only depth accumulates.
function check(ok, field) {
  if (!ok) throw new RangeError('Invalid facade ' + field)
}
function tuple(a, n, field) {
  check(Array.isArray(a) && a.length === n && a.every(Number.isFinite), field)
  return a
}
function key(id) {
  check(typeof id === 'string' && id.trim(), 'id')
  return id
}
function bounds(rect, w, h) {
  const [l, t, r, b] = tuple(rect, 4, 'rectangle')
  check(l >= 0 && l < r && r <= w && t >= 0 && t < b && b <= h, 'rectangle')
  return rect
}

function drawing(T, { canvas, anchor, p }) {
  const [w, h] = tuple(canvas, 2, 'canvas')
  const [ox, oy] = tuple(anchor, 2, 'anchor')
  const [px, py] = tuple(Array.isArray(p) ? p : [p, p], 2, 'scale')
  check(w > 0 && h > 0 && px > 0 && py > 0, 'dimensions')
  const x = u => (u - ox) / px, y = v => (oy - v) / py
  function surface({ rect = [0, 0, w, h], uv, slope }) {
    const [l, t, r, b] = bounds(rect, w, h)
    const [u0, v0, u1, v1] = bounds(uv ?? [0, 0, 1, 1], 1, 1)
    const mid = x((l + r) / 2), half = (r - l) / (2 * px)
    const depth = slope ? slope.depth : 0
    if (slope) check(Number.isFinite(depth) && depth !== 0, 'depth')
    const rows = slope?.rows ?? [[0, half, slope ? slope.front : y(b)], [1, half, slope ? slope.back : y(t)]]
    check(Array.isArray(rows) && rows.length >= 2, 'rows')
    const vertices = [], coords = [], indices = []
    // Top row first, so a cropped sheet and a full sheet have the same orientation.
    for (let i = rows.length - 1; i >= 0; i--) {
      const [f, width, height] = tuple(rows[i], 3, 'row')
      check(width > 0 && (i ? f > rows[i - 1][0] : f === 0) && (i < rows.length - 1 || f === 1), 'row range')
      const j = vertices.length / 3, v = 1 - v1 + f * (v1 - v0)
      vertices.push(mid - width, height, -depth * f, mid + width, height, -depth * f)
      coords.push(u0, v, u1, v)
      if (i) indices.push(j, j + 2, j + 1, j + 2, j + 3, j + 1)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(coords, 2))
    g.setIndex(indices)
    g.computeVertexNormals()
    return g
  }
  return { surface, x, y }
}

// Chain the card's material customization. Keep uniforms live across recompiles.
function windowLight(T, material, mask, light) {
  const base = material.onBeforeCompile, cache = material.customProgramCacheKey()
  const power = { value: 0 }, tint = new T.Color(light.color ?? 0xffb458)
  const intensity = light.intensity ?? 1
  check(Number.isFinite(intensity) && intensity >= 0, 'intensity')
  material.customProgramCacheKey = () => cache + '|facade-light-v1'
  material.onBeforeCompile = function (shader, renderer) {
    base.call(this, shader, renderer)
    const marker = '#include <emissivemap_fragment>'
    check(shader.fragmentShader.includes(marker), 'emissive shader hook')
    shader.uniforms.facadeMask = { value: mask }
    shader.uniforms.facadeTint = { value: tint }
    shader.uniforms.facadePower = power
    shader.fragmentShader = `
      uniform sampler2D facadeMask;
      uniform vec3 facadeTint;
      uniform float facadePower;
    ` + shader.fragmentShader.replace(marker, marker + `
      vec4 pane = texture2D(facadeMask, vMapUv);
      totalEmissiveRadiance += facadeTint * facadePower * pane.r * pane.a;
    `)
  }
  return level => { power.value = intensity * level }
}

// Finite camera-to-person segment. The exit band is measured in world units.
function crosses(T, mesh, eye, end, margin) {
  const direction = end.clone().sub(eye), distance = direction.length()
  if (!distance) return false
  const ray = new T.Ray(eye, direction.normalize())
  const { index, attributes: { position } } = mesh.geometry
  const a = new T.Vector3(), b = a.clone(), c = a.clone(), point = a.clone()
  const read = (v, i) => v.fromBufferAttribute(position, index.getX(i)).applyMatrix4(mesh.matrixWorld)
  function near(u, v) {
    const d2 = ray.distanceSqToSegment(u, v, point)
    return d2 <= margin * margin && point.distanceTo(eye) < distance
  }
  for (let i = 0; i < index.count; i += 3) {
    read(a, i)
    read(b, i + 1)
    read(c, i + 2)
    if (ray.intersectTriangle(a, b, c, false, point) && point.distanceTo(eye) < distance) return true
    if (margin > 0 && (near(a, b) || near(b, c) || near(c, a))) return true
  }
  return false
}

export function createFacade(T, spec, textures) {
  const { x, y, surface } = drawing(T, spec)
  const root = new T.Group(), sockets = Object.create(null)
  root.position.fromArray(tuple(spec.at ?? [0, 0, 0], 3, 'position'))
  const owned = new Set(), layers = new Map(), cuts = new Map(), proxies = []
  const hits = [], occluders = []
  let disposed = false
  function own(resource) {
    owned.add(resource)
    return resource
  }
  function copy(source, mask = false) {
    if (!source?.isTexture || !source.image) throw new TypeError('Expected a loaded facade texture')
    const map = own(source.clone())
    map.colorSpace = mask ? T.NoColorSpace : T.SRGBColorSpace
    map.magFilter = map.minFilter = T.NearestFilter
    map.generateMipmaps = false
    map.needsUpdate = true
    return map
  }
  function parent(id) {
    if (id == null) return root
    check(layers.has(id), 'parent (place parent before child)')
    return layers.get(id).mesh
  }
  function attach(node, item) {
    const z = item.z ?? 0
    check(Number.isFinite(z), 'z')
    node.position.z = z
    parent(item.parent).add(node)
  }
  // engine-three also raycasts the entire scene recursively. Only proxies
  // represent solid areas. Three r187 stops descending when raycast returns false.
  function visible(node) {
    for (; node; node = node.parent) if (!node.visible) return false
    return !disposed
  }
  function skipArt() {
    return this.visible && !disposed
  }
  function raycastProxy(ray, results) {
    if (!visible(this)) return false
    T.Mesh.prototype.raycast.call(this, ray, results)
  }
  root.raycast = skipArt
  function area(id, geometry, host, item) {
    const proxy = new T.Mesh(geometry, pickMaterial)
    proxy.name = key(id)
    proxy.raycast = raycastProxy
    if (host) host.add(proxy)
    else attach(proxy, item)
    proxies.push(proxy)
  }
  function addLayer(item) {
    const id = key(item.id)
    check(!layers.has(id), 'duplicate layer')
    const map = copy(textures[key(item.map)])
    const material = own(new T.MeshLambertMaterial({ map, alphaTest: .5, side: T.DoubleSide }))
    item.configure?.(material)
    const mesh = new T.Mesh(own(surface(item)), material)
    mesh.name = id
    mesh.raycast = skipArt
    mesh.castShadow = mesh.receiveShadow = true
    attach(mesh, item)
    const entry = { mesh, map, parent: layers.get(item.parent), closed: item.closed, opened: item.opened, cut: item.cut }
    layers.set(id, entry)
    if (item.light) {
      entry.light = key(item.light.id)
      entry.setPower = windowLight(T, material, copy(textures[key(item.light.mask)], true), item.light)
    }
    if (item.hit != null) area(item.hit, mesh.geometry, mesh)
    if (item.cut != null) {
      const group = key(item.cut)
      if (!cuts.has(group)) cuts.set(group, [])
      cuts.get(group).push(entry)
    }
  }
  function apply({ open = {}, lights = {}, cut = {} } = {}) {
    if (disposed) return
    for (const layer of layers.values()) {
      const { mesh, closed, opened, light } = layer
      layer.active = (layer.parent?.active ?? true) && !(closed && open[closed] === true) && (!opened || open[opened] === true)
      mesh.visible = layer.active && !(layer.cut && cut[layer.cut] === true)
      if (light) {
        const value = Object.hasOwn(lights, light) ? lights[light] : 0
        const level = value === true ? 1 : value === false ? 0 : value
        check(Number.isFinite(level) && level >= 0, 'light level')
        layer.setPower(level)
      }
    }
    hits.length = 0
    for (const proxy of proxies) if (visible(proxy)) hits.push(proxy)
    root.updateWorldMatrix(true, true)
  }
  function replaceLayer(id, texture) {
    check(!disposed && layers.has(id), 'layer')
    const layer = layers.get(id), old = layer.map
    layer.mesh.material.map = layer.map = copy(texture)
    owned.delete(old)
    old.dispose()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    root.removeFromParent()
    root.clear()
    for (const resource of owned) resource.dispose()
    owned.clear()
    layers.clear()
    hits.length = proxies.length = occluders.length = 0
  }
  const pickMaterial = own(new T.MeshBasicMaterial({ visible: false, side: T.DoubleSide }))
  try {
    if (spec.body) {
      const { size, center, color } = spec.body
      check(tuple(size, 3, 'body size').every(n => n > 0), 'body size')
      const body = new T.Mesh(own(new T.BoxGeometry(...size)), own(new T.MeshLambertMaterial({ color })))
      body.position.fromArray(tuple(center, 3, 'body center'))
      body.raycast = skipArt
      body.castShadow = body.receiveShadow = true
      root.add(body)
    }
    for (const layer of spec.layers) addLayer(layer)
    for (const item of spec.sockets ?? []) {
      const id = key(item.id)
      check(!sockets[id], 'duplicate socket')
      const [u, v] = tuple(item.at, 2, 'socket')
      const node = sockets[id] = new T.Group()
      node.name = id
      node.position.set(x(u), y(v), 0)
      if (item.facing) node.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1),
        new T.Vector3(...tuple(item.facing, 3, 'facing')).normalize())
      attach(node, item)
    }
    for (const hit of spec.hits ?? []) area(hit.id, own(surface(hit)), null, hit)
    for (const [id, members] of cuts) {
      occluders.push({
        id,
        blocked(eye, foot, head, wasCut = false, margin = .05) {
          const band = wasCut ? margin : 0
          return members.some(({ mesh, active }) => active &&
            (crosses(T, mesh, eye, foot, band) || crosses(T, mesh, eye, head, band)))
        }
      })
    }
    apply()
    return { root, sockets, hits, occluders, apply, replaceLayer, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
