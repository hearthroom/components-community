import { SIZE, DOCK, crateCells } from '../../../template-harbor/src/harbor.mjs';
import { beacon, ocean, coast, model, ripples, tug } from './harbor-art.mjs';

const DIRS = [
  ['n', 0, -1, 'ArrowUp'], ['s', 0, 1, 'ArrowDown'],
  ['e', 1, 0, 'ArrowRight'], ['w', -1, 0, 'ArrowLeft'],
];
const SEA = { calm: 0xffffff, fog: 0xbfc7cf, storm: 0x8569bd };
const center = (SIZE - 1) / 2;
const inside = n => n >= 0 && n < SIZE;

// Fit the near edge (widest in perspective) and keep the grid between the
// shared card's status row and its forecast prompt. North stays at the top.
function frameBoard({ camera }, w, h) {
  const top = w < 600 ? 104 : 60, bottom = 102;
  const elevation = Math.PI * (w < 600 ? .33 : .29);
  const distance = 22, cos = Math.cos(elevation), sin = Math.sin(elevation);
  const fit = Math.max(1, Math.min(w * .945, (h - top - bottom) / sin));
  const focal = fit / SIZE * (distance - SIZE/2 * cos);
  camera.fov = 2 * Math.atan(h / (2 * focal)) * 180 / Math.PI;
  camera.position.set(0, distance * sin, distance * cos);
  camera.lookAt(0, 0, 0);
  camera.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
}

function navigate(ctx, dx, dy) {
  const s = ctx.game.state;
  if (!s.started || s.over) return;
  const x = s.boat.x + dx, y = s.boat.y + dy;
  if (!inside(x) || !inside(y)) return;
  if (!dx && !dy && x === DOCK.x && y === DOCK.y && s.cargo) {
    ctx.dispatch('dock', {});
    return;
  }
  const dir = DIRS.find(([, a, b]) => dx === a && dy === b);
  if (dir) ctx.dispatch('move', { dir: dir[0] });
}

export function harborScene({ waterKey = 'water', crateKey = 'crate', sfxKey = 'sfx-pick', autoStart = true } = {}) {
  let boat, pier, sea, foam, waves, berth, pickup, clock;
  let crates, guides, reduced, destination, heading;
  function sync(ctx, moving = false) {
    const s = ctx.game.state;
    const { x, y } = s.boat;
    const cells = crateCells(s);
    sea.material.color.setHex(SEA[s.weather] ?? SEA.calm);
    crates.forEach((mesh, i) => {
      mesh.visible = !!cells[i];
      if (!mesh.visible) return;
      const [cx, cy] = cells[i];
      mesh.position.set(cx - center, .275, cy - center);
      mesh.userData.tile = { x: cx, y: cy };
    });
    if (moving) heading = Math.atan2(destination.x - x, destination.y - y);
    else heading = -Math.PI * .75;
    destination = { x, y };
    boat.userData.tile = { x, y };
    if (!moving || reduced) {
      boat.position.set(x - center, .17, y - center);
      boat.rotation.y = heading;
    }
    guides.forEach((arrow, i) => {
      const [, dx, dy] = DIRS[i];
      arrow.visible = !s.over && s.started && inside(x+dx) && inside(y+dy);
      arrow.userData.tile = { x: x + dx, y: y + dy };
      arrow.position.set(x+dx*.68-center, .21, y+dy*.68-center);
    });
    berth.visible = !s.over && !!s.cargo;
  }

  // The demo assigns each optional asset a separate group. Warm them in
  // parallel so audio readiness never holds up a texture. Share the core's
  // single retry even when an author deliberately groups assets together.
  async function load(ctx) {
    const { THREE: T, game } = ctx;
    const assets = game.assets.manifest().assets;
    const groups = new Map();
    async function apply(key, use) {
      if (!assets[key] || !ctx.active?.()) return;
      try {
        const group = assets[key].group;
        if (group) {
          if (!groups.has(group)) groups.set(group, game.assets.preload(group));
          await groups.get(group);
          if (!ctx.active()) return;
        }
        const data = await (key === sfxKey ? ctx.audio(key) : ctx.texture(key));
        if (ctx.active()) use(data);
      } catch { /* optional art or closed stage */ }
    }
    await Promise.all([
      apply(crateKey, tex => {
        const mat = crates[0].material;
        mat.color.setHex(0xffe6bf);
        mat.map = tex;
        mat.needsUpdate = true;
      }),
      apply(waterKey, tex => {
        tex.wrapS = tex.wrapT = T.RepeatWrapping;
        tex.repeat.set(2, 2);
        waves.material.map = tex;
        waves.material.needsUpdate = true;
        waves.visible = true;
      }),
      apply(sfxKey, buf => { pickup = new T.Audio(ctx.listener).setBuffer(buf); }),
    ]);
  }

  return {
    create(ctx) {
      const { THREE: T, scene } = ctx;
      if (autoStart && !ctx.game.state.started) ctx.game.dispatch('start', {}, { source: 'system' });
      clock = 0;
      reduced = !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      scene.background = new T.Color(0x28bdd0);
      scene.add(new T.HemisphereLight(0xfff9e6, 0x8fb9df, 1.7));
      const sun = new T.DirectionalLight(0xfff1d9, 2.75);
      sun.position.set(-7, 8, 2);
      scene.add(sun, coast(T));
      function plane(size, material, height) {
        const mesh = new T.Mesh(new T.PlaneGeometry(size, size), material);
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = height;
        scene.add(mesh);
        return mesh;
      }
      sea = ocean(T);
      pier = beacon(T);
      pier.position.set(DOCK.x-center, 0, DOCK.y-center);
      scene.add(sea, pier);
      waves = plane(SIZE, new T.MeshBasicMaterial({ transparent: true, opacity: .21, depthWrite: false }), .008);
      waves.visible = false;
      scene.add(model(T, ({ box }) => {
        for (let i = 0; i <= SIZE; i++) {
          const p = i - SIZE/2, border = !i || i === SIZE;
          const color = border ? 0xc3fff1 : 0x6cd8da, thickness = border ? .032 : .014;
          box(color, p, .022, 0, thickness, .008, SIZE);
          box(color, 0, .022, p, SIZE, .008, thickness);
        }
      }));
      foam = ripples(T);
      scene.add(foam);
      boat = tug(T);
      scene.add(boat);
      berth = new T.Mesh(new T.RingGeometry(.415, .495, 32), new T.MeshBasicMaterial({ color: 0xffde42 }));
      berth.rotation.x = -Math.PI/2;
      berth.position.set(DOCK.x-center, .22, DOCK.y-center);
      scene.add(berth);
      const shadow = new T.CircleGeometry(.405, 12);
      const shade = new T.MeshBasicMaterial({ color: 0x043950, transparent: true, opacity: .4, depthWrite: false });
      const wood = new T.MeshLambertMaterial({ color: 0xffad36 });
      const cube = new T.BoxGeometry(.55, .55, .55);
      crates = Array.from({ length: SIZE }, (_, i) => {
        const mesh = new T.Mesh(cube, wood);
        const pool = new T.Mesh(shadow, shade);
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(.07, -.238, .05);
        mesh.add(pool);
        mesh.rotation.y = i % 2 ? .16 : -.18;
        scene.add(mesh);
        return mesh;
      });
      guides = DIRS.map(([, dx, dy]) => {
        const arrow = model(T, ({ box }) => {
          for (const side of [-1, 1]) {
            box(0x084969, side*.087, 0, 0, .28, .018, .123, -side*.67);
            box(0xfffcce, side*.087, .02, 0, .25, .02, .082, -side*.67);
          }
        });
        // A crate in the next cell must not hide its navigation cue.
        arrow.material.depthTest = false;
        arrow.material.depthWrite = false;
        arrow.material.transparent = true;
        arrow.renderOrder = 2;
        arrow.rotation.y = Math.atan2(-dx, -dy);
        scene.add(arrow);
        return arrow;
      });
      sync(ctx);
      void load(ctx);
    },
    resize(ctx, w, h) {
      frameBoard(ctx, w, h);
      const wide = w > h * 1.35;
      pier.rotation.y = wide ? 2.23 : 0;
      pier.scale.y = wide ? .79 : 1;
    },
    update(ctx, dt) {
      if (reduced) return;
      clock += dt;
      const mix = 1 - Math.exp(-18*dt);
      boat.position.x += (destination.x - center - boat.position.x) * mix;
      boat.position.z += (destination.y - center - boat.position.z) * mix;
      boat.position.y = .17 + .028*Math.sin(clock*2.6);
      const turn = heading - boat.rotation.y;
      boat.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * mix;
      boat.rotation.z = .045 * Math.sin(clock * 2);
      foam.position.x = .14 * Math.sin(clock*.85);
      if (waves.material.map) waves.material.map.offset.y = (clock*.016) % 1;
      berth.scale.setScalar(1 + .06*Math.sin(clock*5));
      for (const arrow of guides) arrow.position.y = .21 + .04*Math.sin(clock*4);
    },
    onEvents(ctx, events) {
      if (pickup && events.some(e => e.type === 'crate:picked')) {
        if (pickup.isPlaying) pickup.stop();
        pickup.play();
      }
      sync(ctx, events.some(e => e.type === 'boat:moved'));
    },
    rebuild(ctx) { sync(ctx); },
    key(ctx, e) {
      const dir = DIRS.find(row => row[3] === e.key);
      if (!dir && !['Enter', ' '].includes(e.key)) return;
      e.preventDefault();
      navigate(ctx, dir?.[1] || 0, dir?.[2] || 0);
    },
    pick(ctx, hits) {
      const hit = hits.find(h => h.object.visible && guides.includes(h.object))
        ?? hits.find(h => h.object.visible && (h.object.userData.tile || h.object.userData.board));
      if (!hit) return;
      const t = hit.object.userData.tile ?? { x: Math.round(hit.point.x + center), y: Math.round(hit.point.z + center) };
      const s = ctx.game.state;
      navigate(ctx, t.x - s.boat.x, t.y - s.boat.y);
    },
    dispose() {
      if (pickup?.isPlaying) pickup.stop();
      pickup?.disconnect();
      pickup = null;
    },
  };
}
