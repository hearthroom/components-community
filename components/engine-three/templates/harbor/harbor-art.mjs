// Bake the fixed, flat-coloured parts into one vertex-colour mesh per moving
// assembly. No model files, external fonts, shadow maps or post-processing.
export function model(T, build) {
  const positions = [], colors = [];
  function add(geometry, color, x, y, z, yaw = 0) {
    geometry.rotateY(yaw).translate(x, y, z);
    const p = geometry.getAttribute('position'), index = geometry.index;
    const c = new T.Color(color);
    for (let i = 0; i < (index?.count ?? p.count); i++) {
      const j = index ? index.getX(i) : i;
      positions.push(p.getX(j), p.getY(j), p.getZ(j));
      colors.push(c.r, c.g, c.b);
    }
    geometry.dispose();
  }
  const box = (color, x, y, z, w, h, d, yaw) => add(new T.BoxGeometry(w, h, d), color, x, y, z, yaw);
  const drum = (color, x, y, z, top, bottom, h, n = 10) =>
    add(new T.CylinderGeometry(top, bottom, h, n), color, x, y, z);
  build({ box, drum, add });
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return new T.Mesh(geo, new T.MeshLambertMaterial({ vertexColors: true }));
}

const red = 0xf3472d, ivory = 0xfff5ce, navy = 0x203954, gold = 0xffb425;

export function tug(T) {
  return model(T, ({ box, drum, add }) => {
    // Bow points toward negative Z. The three hull bands taper below the gunwale.
    for (const [y, r, color] of [[0, .37, navy], [.08, .42, red], [.15, .435, ivory]]) {
      add(new T.CylinderGeometry(r, r - .04, .09, 8).scale(.72, 1, 1), color, 0, y, 0);
    }
    box(red, 0, .22, .01, .42, .08, .43);
    box(navy, 0, .32, -.055, .34, .17, .28);
    for (const x of [-.16, 0, .16]) box(ivory, x, .32, -.055, .028, .17, .30);
    box(gold, 0, .43, -.055, .43, .065, .37);
    box(ivory, 0, .475, -.055, .26, .015, .06);
    box(ivory, 0, .475, -.055, .06, .015, .24);
    drum(navy, 0, .41, .19, .073, .085, .36);
    drum(red, 0, .55, .19, .081, .081, .07);
    for (const side of [-1, 1]) for (const z of [-.12, .12]) {
      add(new T.TorusGeometry(.065, .024, 5, 10).rotateY(Math.PI/2), navy, side * .295, .11, z);
    }
  });
}

export function coast(T) {
  return model(T, ({ box, drum, add }) => {
    function pine(x, y, z, h) {
      drum(0x694438, x, y + .2*h, z, .06*h, .09*h, .4*h, 5);
      drum(0x12695e, x, y + .51*h, z, 0, .37*h, .68*h, 7);
      drum(0x42a968, x, y + .77*h, z, 0, .28*h, .59*h, 7);
    }
    function island(x, z, r) {
      drum(0x62e0ce, x, -.06, z, r + .36, r + .36, .14, 13);
      drum(0xffdb91, x, .04, z, r, r + .2, .21, 11);
      drum(0x84ba62, x, .16, z, r * .75, r * .82, .15, 9);
      for (let i = 0; i < 7; i++) {
        const a = i * 2.4, d = r * (i % 2 ? .65 : .45);
        pine(x + d*Math.cos(a), .22, z + d*Math.sin(a), .55 + (i % 4)*.18);
      }
    }
    island(-4.6, -5.2, 1.9);
    island(3.5, -6.4, 2.1);
    island(6, 1.7, 1.75);
    island(-6.1, 2.3, 1.6);
    island(-3.6, 6.4, 1.8);
    island(4.1, 7, 1.9);
    for (const [x, z, scale] of [[-5.2,-.4,.42],[4,-3.3,.58],[2.1,4.8,.45],[-1.8,5.6,.29],[1.3,-5,.31]]) {
      for (let i = 0; i < 3; i++) {
        const r = scale * (1 - .22*i);
        const px = x + i * scale, pz = z + Math.sin(i*4)*scale;
        drum(0x82e4dd, px, 0, pz, r*1.2, r*1.2, .025);
        add(new T.DodecahedronGeometry(r).rotateZ(i+.3), i ? 0x79919c : 0x556c83, px, .025, pz);
      }
    }
    for (const [bx, bz] of [[-5.1,.65], [4.7,-1.56], [1.4,5.65], [-.52,-5.8]]) {
      for (let i = 0; i < 3; i++) {
        const x = bx + .62*i, z = bz + .31*i;
        // A small flock of gulls, with their shadows moving over the reef.
        for (const side of [-1,1]) {
          box(0x126e8a,x+side*.08,.022,z+.12,.19,.01,.035,-side*.48);
          box(ivory,x+side*.08,.52,z,.19,.03,.05,-side*.48);
        }
      }
    }
    for (const [bx,bz] of [[-3.19,3.19],[3.19,3.19],[3.19,-3.19]]) {
      drum(red,bx,.09,bz,.095,.16,.17);
      drum(ivory,bx,.23,bz,.05,.09,.15);
      drum(red,bx,.35,bz,.042,.042,.1);
    }
  });
}

export function beacon(T) {
  return model(T, ({ box, drum }) => {
    // The beacon stands outside the playable cells. Planks lead to the berth.
    const x = 0, z = -1.7;
    drum(0xf6cf8a, x,.06,z,.74,.88,.24);
    drum(0x737485, x,.22,z,.56,.62,.2);
    for (let i = 0; i < 4; i++) {
      drum(i%2 ? red : ivory, x,.49+i*.35,z,.39-i*.04,.43-i*.04,.35);
    }
    drum(navy, x,1.75,z,.47,.42,.105);
    drum(0xffdb64, x,1.98,z,.23,.26,.36);
    for (const dx of [-.18,.18]) box(navy,x+dx,1.98,z+.16,.035,.4,.035);
    drum(red,x,2.31,z,.025,.41,.32);
    drum(gold,x,2.52,z,.04,.04,.18);
    box(red,x+.19,2.6,z,.38,.17,.045);
    for (let i = 0; i < 10; i++) box(i % 2 ? 0xd38a49 : 0xf4b764, x,.085,-1.18+i*.161,.96,.12,.148);
    for (const dx of [-.44,.44]) for (const dz of [-.98,.35]) {
      drum(0x704432,x+dx,.15,dz,.065,.075,.34);
      drum(ivory,x+dx,.33,dz,.069,.069,.03);
    }
  });
}

export function ripples(T) {
  return model(T, ({ box }) => {
    for (let i = 0; i < 210; i++) {
      const x = (i * 17.13 % 22) - 11, z = (i * 6.53 % 18) - 9;
      if (Math.abs(x) < 3.4 && Math.abs(z) < 3.4) continue;
      box(i % 4 ? 0x6fd7da : 0xcbffef, x, .015, z, .1 + .055*(i%6), .006, .026, .06);
    }
  });
}

// A shallow reef around a deep channel. Sample once on the CPU, interpolate
// per vertex on the GPU. Weather multiplies the same mesh's colour.
export function ocean(T) {
  const geometry = new T.PlaneGeometry(32, 32, 48, 48);
  const p = geometry.getAttribute('position'), colors = [];
  const deep = new T.Color(0x086790), surf = new T.Color(0x53e7cf);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getY(i);
    const depth = .18 + .11*Math.sin(x*2+z) + .06*Math.cos(z*3-x)
      + Math.min(.66, Math.max(0, Math.hypot(x,z)-1) * .12);
    const c = deep.clone().lerp(surf, depth);
    colors.push(c.r, c.g, c.b);
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const mesh = new T.Mesh(geometry, new T.MeshBasicMaterial({ vertexColors: true }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.userData.board = true;
  return mesh;
}
