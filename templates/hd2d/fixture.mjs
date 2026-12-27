import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
globalThis.FileReader = class {
  async readAsArrayBuffer(b) {
    this.result = await b.arrayBuffer();
    this.onloadend();
  }
};
const scene = new T.Scene(),
  cube = new T.BoxGeometry();
function box(x, y, z, w, h, d, color, lit = false) {
  const m = new T.Mesh(
    cube,
    new T.MeshStandardMaterial({ color, emissive: lit ? color : 0, emissiveIntensity: 2 }),
  );
  m.position.set(x, y, z);
  m.scale.set(w, h, d);
  scene.add(m);
}
box(0, -0.2, 0, 20, 0.4, 18, 0x91a79e);
for (let i = -6; i <= 6; i++) {
  const h = 2 + Math.cos(i * 4);
  box(i * 1.12, h / 2, -5, 0.95, h, 2, i % 2 ? 0x486686 : 0x324765);
  box(i * 1.12, h - 0.45, -3.99, 0.38, 0.43, 0.05, 0xffbe62, true);
}
for (const x of [-1.35, 1.35]) box(x, 1, 0.4, 0.52, 2, 0.52, 0x46667b);
// Radial joints let adjacent stones meet without overlapping their front faces.
const stones = 11, step = Math.PI / stones;
const wedge = new T.BoxGeometry(1, 0.52, 0.52);
const positions = wedge.getAttribute('position');
for (let i = 0; i < positions.count; i++) {
  const radius = 1.35 + positions.getY(i);
  positions.setXY(i, Math.sign(positions.getX(i)) * radius * Math.sin(step / 2), radius * Math.cos(step / 2));
}
wedge.computeVertexNormals();
for (let i = 0; i < stones; i++) {
  const arch = new T.Mesh(wedge, new T.MeshStandardMaterial({ color: i % 2 ? 0x628699 : 0x53798d }));
  arch.position.set(0, 2, 0.4);
  arch.rotation.z = Math.PI / 2 - (i + 0.5) * step;
  scene.add(arch);
}
for (const x of [-4, 4]) box(x, 0.55, 0.9, 1, 1.1, 1, 0x59768f);
writeFileSync('scene.glb', Buffer.from(await new GLTFExporter().parseAsync(scene, { binary: true })));
function u(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}
function chunk(t, d) {
  const data = Buffer.concat([Buffer.from(t), d]);
  return Buffer.concat([u(d.length), data, u(crc32(data))]);
}
for (const [name, body] of [
  ['red', 0xe84138ff],
  ['blue', 0x153fddff],
]) {
  const b = Buffer.alloc(16 * 129);
  for (let f = 0; f < 2; f++)
    for (let y = 0; y < 16; y++)
      for (let x = 0; x < 16; x++) {
        const leg = (x > 4 && x < 7 && y < 16 - f) || (x > 8 && x < 11 && y < 15 + f);
        const c =
          y > 0 && y < 7 && x > 3 && x < 12
            ? y === 4 && (x === 6 || x === 10)
              ? 0x12192aff
              : y < 4
                ? body
                : 0xffe2abff
            : y > 6 && y < 13 && x > 2 && x < 13
              ? body
              : y >= 13 && leg
                ? 0x102542ff
                : 0;
        b.writeUInt32BE(c, y * 129 + 1 + (x + f * 16) * 4);
      }
  writeFileSync(
    '' + name + '.png',
    Buffer.concat([
      Buffer.from('89504e470d0a1a0a', 'hex'),
      chunk('IHDR', Buffer.concat([u(32), u(16), Buffer.from([8, 6, 0, 0, 0])])),
      chunk('IDAT', deflateSync(b)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}
