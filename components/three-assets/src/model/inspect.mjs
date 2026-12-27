// Validate the self-contained subset before the loader creates typed arrays or starts a decoder.
const MiB = 1024 * 1024;
export const maxFile = 100 * MiB;
const supported = new Set([
  'KHR_lights_punctual', 'KHR_mesh_quantization',
  'KHR_texture_basisu', 'KHR_texture_transform', 'EXT_texture_webp', 'EXT_texture_avif',
  'EXT_mesh_gpu_instancing', 'EXT_meshopt_compression', 'KHR_meshopt_compression',
  'EXT_materials_bump', ...['clearcoat', 'dispersion', 'ior', 'sheen', 'specular',
    'iridescence', 'anisotropy', 'unlit', 'volume', 'emissive_strength'].map(k => 'KHR_materials_' + k)
]);
const numeric = n => Number.isSafeInteger(n) && n >= 0;
function check(ok, code = 'INVALID_GLB', detail = code) {
  if (!ok) throw Object.assign(new Error(detail), { code });
}
function at(list, index) {
  check(numeric(index) && list?.[index] != null);
  return list[index];
}
function range(size, offset, length) {
  check(numeric(offset) && numeric(length) && length > 0 && length <= size - offset);
}
function dataURI(uri) {
  check(typeof uri === 'string' && uri.startsWith('data:'), 'EXTERNAL_RESOURCE');
  const comma = uri.indexOf(',');
  const head = uri.slice(5, comma);
  check(comma > 0 && head.endsWith(';base64'));
  const raw = atob(uri.slice(comma + 1));
  return { type: head.slice(0,-7), bytes: Uint8Array.from(raw, ch => ch.charCodeAt(0)) };
}

function container(bytes) {
  check(bytes.byteLength <= maxFile, 'FILE_LIMIT');
  const v = new DataView(bytes);
  const u32 = i => v.getUint32(i, true);
  check(bytes.byteLength >= 20 && u32(0) === 0x46546c67 && u32(4) === 2 && u32(8) === bytes.byteLength);
  let doc, binary;
  for (let i = 12; i < bytes.byteLength;) {
    range(bytes.byteLength, i, 8);
    const size = u32(i), type = u32(i + 4);
    range(bytes.byteLength, i + 8, size);
    check(size % 4 === 0);
    if (i === 12) {
      check(type === 0x4e4f534a);
      doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, 20, size)));
    } else if (type === 0x004e4942) {
      check(i === 20 + u32(12));
      binary = bytes.slice(i + 8, i + 8 + size);
    } else check(type !== 0x4e4f534a);
    i += size + 8;
  }
  check(doc?.asset?.version === '2.0');
  return { doc, binary };
}

function checkNodes(doc) {
  const nodes = doc.nodes || [];
  const children = new Set();
  const degrees = nodes.map(node => {
    if (node.mesh !== undefined) at(doc.meshes, node.mesh);
    for (const child of node.children || []) {
      at(nodes, child);
      check(!children.has(child));
      children.add(child);
    }
    return node.children?.length || 0;
  });
  const pending = degrees.map((_, i) => i).filter(i => !children.has(i));
  for (let i = 0; i < pending.length; i++) {
    for (const child of nodes[pending[i]].children || []) pending.push(child);
  }
  check(pending.length === nodes.length);
  for (const scene of doc.scenes || []) for (const i of scene.nodes || []) at(nodes, i);
  at(doc.scenes, doc.scene ?? 0);
}

const meshopt = v => v.extensions?.EXT_meshopt_compression ?? v.extensions?.KHR_meshopt_compression;
function geometry(doc, binary) {
  const buffers = (doc.buffers || []).map((b,i) => {
    check(numeric(b.byteLength) && b.byteLength > 0);
    if (b.uri !== undefined) {
      const { type, bytes } = dataURI(b.uri);
      check(['application/octet-stream', 'application/gltf-buffer'].includes(type) && bytes.length === b.byteLength);
      return bytes.buffer;
    }
    if (i > 0) return null; // meshopt can describe a virtual fallback buffer.
    check(binary && binary.byteLength >= b.byteLength && binary.byteLength - b.byteLength <= 3);
    return binary;
  });
  const views = doc.bufferViews || [];
  let total = 0;
  const charge = bytes => {
    total += bytes;
    check(numeric(total) && total <= 256 * MiB, 'GEOMETRY_LIMIT');
  };
  const counted = new Set();
  for (const view of views) {
    const offset = view.byteOffset ?? 0;
    range(at(doc.buffers, view.buffer).byteLength, offset, view.byteLength);
    const ext = meshopt(view);
    if (!ext) {
      check(buffers[view.buffer]);
      continue;
    }
    at(buffers, ext.buffer);
    range(doc.buffers[ext.buffer].byteLength, ext.byteOffset ?? 0, ext.byteLength);
    check(numeric(ext.count) && numeric(ext.byteStride) && ext.count * ext.byteStride === view.byteLength);
    const span = [view.buffer, offset, view.byteLength].join(':');
    if (!counted.has(span)) charge(view.byteLength);
    counted.add(span);
  }
  const component = {5120:1,5121:1,5122:2,5123:2,5125:4,5126:4};
  const dims = {SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16};
  for (const a of doc.accessors || []) {
    const width = component[a.componentType] * dims[a.type];
    check(numeric(width) && numeric(a.count) && a.count > 0);
    const v = a.bufferView === undefined ? null : at(views, a.bufferView);
    if (!v || !meshopt(v) || a.sparse) charge(width * a.count);
    if (v) {
      const stride = v.byteStride ?? width;
      check(numeric(stride) && stride >= width);
      range(v.byteLength, a.byteOffset ?? 0, (a.count - 1) * stride + width);
    }
    if (a.sparse) {
      const { indices, values, count } = a.sparse;
      check(numeric(count) && count <= a.count && [5121,5123,5125].includes(indices.componentType));
      range(at(views, indices.bufferView).byteLength, indices.byteOffset ?? 0, count * component[indices.componentType]);
      range(at(views, values.bufferView).byteLength, values.byteOffset ?? 0, count * width);
    }
  }
  for (const mesh of doc.meshes || []) for (const p of mesh.primitives) {
    if (p.material !== undefined) at(doc.materials, p.material);
    if (p.indices !== undefined) {
      const indices = at(doc.accessors, p.indices);
      check(indices.type === 'SCALAR' && [5121,5123,5125].includes(indices.componentType) && !indices.normalized);
    }
    for (const index of [...Object.values(p.attributes), ...(p.indices === undefined ? [] : [p.indices])]) {
      const a = at(doc.accessors, index);
      check(a.bufferView !== undefined ||  a.sparse);
    }
  }
  return buffers;
}

export function textureBudget(renderer) {
  const limit = Math.min(16384, renderer.capabilities.maxTextureSize);
  let total = 0;
  return (width, height, depth = 1, declared = 0) => {
    check([width,height,depth].every(n => numeric(n) && n > 0 && n <= limit), 'TEXTURE_LIMIT');
    total += Math.max(width * height * depth * 4, declared);
    check(numeric(total) && total <= 512 * MiB, 'TEXTURE_LIMIT');
  };
}

// vkFormat values in r187 KTX2Loader's raw FORMAT_MAP. The DFD alone
// cannot determine the byte width of a native GPU format.
const rawBytes = new Map([
  [9,1], [15,1], [16,2], [22,2], [37,4], [43,4], // R8, RG8, RGBA8 (linear/sRGB)
  [76,2], [83,4], [91,8], [97,8], // 16-bit components
  [100,4], [103,8], [109,16], [122,4], [123,4] // float32 and packed float
]);
const astcFootprints = [
  [4,4], [5,4], [5,5], [6,5], [6,6], [8,5], [8,6],
  [8,8], [10,5], [10,6], [10,8], [10,10], [12,10], [12,12]
];

function nativeSliceBytes(format, w, h) {
  if (rawBytes.has(format)) return w * h * rawBytes.get(format);
  if (format >= 131 && format <= 156) {
    const bytes = [131,132,133,134,139,140,147,148,149,150,153,154].includes(format) ? 8 : 16;
    return Math.ceil(w/4) * Math.ceil(h/4) * bytes;
  }
  // ASTC pairs UNORM and SRGB per footprint. SFLOAT has one value per footprint.
  const index = format >= 157 && format <= 184 ? Math.floor((format - 157) / 2) : format - 1000066000;
  const block = astcFootprints[index];
  if (block) return Math.ceil(w / block[0]) * Math.ceil(h / block[1]) * 16;
  return null;
}

export function inspectKTX(bytes, charge) {
  const magic = [171,75,84,88,32,50,48,187,13,10,26,10];
  check(bytes.length >= 104 && magic.every((v,i) => bytes[i] === v), 'INVALID_KTX2');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u32 = i => view.getUint32(i,true);
  const u64 = i => Number(view.getBigUint64(i,true));
  const width = u32(20), height = u32(24), depth = u32(28) || 1;
  const layers = u32(32) || 1, faces = u32(36), levels = Math.max(1,u32(40));
  const first = 80 + 24 * levels;
  const format = u32(12), scheme = u32(44);
  check(width && height && [1,6].includes(faces) && levels <= 1 + Math.floor(Math.log2(Math.max(width,height,depth)))
    && first <= bytes.length && u32(44) <= 2, 'INVALID_KTX2');
  const areas = [[u32(48),u32(52)], [u32(56),u32(60)], [u64(64),u64(72)]];
  check(areas[0][1] >= (format === 1000066000 ? 13 : 4), 'INVALID_KTX2');
  for (let i = 0; i < levels; i++) {
    const start = 80 + i * 24;
    const length = u64(start + 8), expanded = u64(start + 16);
    check(length > 0 && (scheme === 1 || expanded > 0) &&
      (scheme !== 0 || length === expanded), 'INVALID_KTX2');
    areas.push([u64(start), length]);
    const w = Math.max(1,width >>> i), h = Math.max(1,height >>> i), d = Math.max(1,depth >>> i);
    charge(w,h,d,Math.max(expanded, w*h*d*layers*faces*4));
    const slice = nativeSliceBytes(format, w, h);
    if (slice !== null) {
      check(scheme !== 1 && expanded === slice * d * layers * faces, 'INVALID_KTX2');
    }
  }
  let end = first;
  for (const [offset, size] of areas.sort((a,b) => a[0]-b[0])) {
    if (!size) continue;
    check(numeric(offset) && numeric(size) && offset >= end && size <= bytes.length-offset, 'INVALID_KTX2');
    end = offset + size;
  }
  return u32(12);
}

// Reject oversized common textures before handing compressed pixels to the browser.
function dimensionsOf(type, bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type === 'image/png') {
    check(bytes.length >= 24 && v.getUint32(0) === 0x89504e47 && v.getUint32(4) === 0x0d0a1a0a &&
      v.getUint32(12) === 0x49484452, 'INVALID_TEXTURE');
    return [v.getUint32(16), v.getUint32(20)];
  }
  if (type === 'image/jpeg') {
    check(bytes.length >= 4 && v.getUint16(0) === 0xffd8, 'INVALID_TEXTURE');
    for (let i = 2; i + 8 < bytes.length;) {
      check(bytes[i++] === 255, 'INVALID_TEXTURE');
      while (bytes[i] === 255) i++;
      const marker = bytes[i++];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
        return [v.getUint16(i + 5), v.getUint16(i + 3)];
      }
      const length = v.getUint16(i);
      check(length >= 2, 'INVALID_TEXTURE');
      i += length;
    }
    check(false, 'INVALID_TEXTURE');
  }
  if (type === 'image/webp') {
    check(bytes.length >= 30 && v.getUint32(0) === 0x52494646 && v.getUint32(8) === 0x57454250, 'INVALID_TEXTURE');
    const codec = v.getUint32(12);
    if (codec === 0x56503858) return [(v.getUint32(24,true) & 0xffffff)+1, (v.getUint32(26,true) >>> 8)+1];
    if (codec === 0x5650384c) return [(v.getUint16(21,true)&16383)+1, ((v.getUint32(21,true)>>>14)&16383)+1];
    check(codec === 0x56503820, 'INVALID_TEXTURE');
    return [v.getUint16(26,true)&16383, v.getUint16(28,true)&16383];
  }
}

export function inspect(bytes, renderer) {
  const {doc, binary} = container(bytes);
  const used = new Set(doc.extensionsUsed || []);
  // Reject optional declarations too, even when fallback geometry exists.
  const draco = 'KHR_draco_mesh_compression';
  const compressed = used.has(draco) || doc.extensionsRequired?.includes(draco) ||
    doc.meshes?.some(mesh => mesh.primitives?.some(p => Object.hasOwn(p.extensions ?? {}, draco)));
  check(!compressed, 'UNSUPPORTED_EXTENSION',
    'Draco is not supported. Re-export the GLB with meshopt compression or without mesh compression.');
  for (const name of doc.extensionsRequired || []) {
    check(supported.has(name), 'UNSUPPORTED_EXTENSION', name);
    check(used.has(name));
  }
  checkNodes(doc);
  const buffers = geometry(doc, binary);
  const charge = textureBudget(renderer);
  const seen = new Map();
  const images = (doc.images || []).map(image => {
    let type = image.mimeType, bytes, id;
    if (image.uri !== undefined) {
      const data = dataURI(image.uri);
      check(image.bufferView === undefined && (!type || type === data.type));
      type = data.type;
      bytes = data.bytes;
      id = image.uri;
    } else {
      const view = at(doc.bufferViews, image.bufferView);
      check(!meshopt(view));
      bytes = new Uint8Array(at(buffers,view.buffer), view.byteOffset ?? 0, view.byteLength);
      id = [view.buffer, view.byteOffset ?? 0, view.byteLength].join(':');
    }
    check(['image/png','image/jpeg','image/webp','image/avif','image/ktx2'].includes(type), 'INVALID_TEXTURE');
    if (seen.has(id)) {
      check(seen.get(id).type === type);
      return seen.get(id);
    }
    const format = type === 'image/ktx2' ? inspectKTX(bytes, charge) : null;
    const dimensions = dimensionsOf(type, bytes);
    if (dimensions) charge(...dimensions);
    const source = { bytes, type, format, dimensions };
    seen.set(id, source);
    return source;
  });
  for (const texture of doc.textures || []) {
    const source = texture.extensions?.KHR_texture_basisu?.source;
    if (source !== undefined) check(at(images, source).type === 'image/ktx2', 'INVALID_KTX2');
  }
  return {doc, buffers, images, used, charge};
}
