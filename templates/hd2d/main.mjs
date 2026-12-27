// Copy this file into assets/game/main.mjs. See README for the card entry.
// The card owns the stage, game, camera movement and graphics settings.
function entryKey(manifest, name) {
  const matches = Object.keys(manifest.assets).filter(
    (key) => key.includes('/' + name + '@') && key.endsWith('/dist/index.mjs'),
  );
  if (matches.length !== 1) throw new Error('Expected one installed version of ' + name);
  return matches[0];
}

export async function start({ sdk, manifest }) {
  async function use(name) {
    const entry = manifest.assets[entryKey(manifest, name)];
    return import(new URL(entry.url, location.origin).href);
  }
  const { createGame } = await use('game-core');
  const engine = await use('engine-three');
  const { loadModel } = await use('three-assets');
  const { createPixelActor } = await use('three-pixel-actor');
  const { createLens } = await use('three-lens');
  const game = createGame({ id: 'crossing', saveVersion: 1, initial: () => ({}), commands: {} }, sdk, {
    assetManifest: manifest,
  });
  return mount(
    {
      sdk,
      game,
      engine,
      createPixelActor,
      createLens,
      model: 'art/scene.glb',
      quality: 'high',
      actors: ['red', 'blue'].map((id) => ({
        id,
        label: id === 'blue' ? 'B' : 'A',
        atlas: 'art/' + id + '.png',
        frame: [16, 16],
        walk: [0, 1],
        height: 1.42,
      })),
      pose(id, state, t) {
        const x = 2.7 * Math.sin(t * 0.76);
        return id === 'red' ? [x, 0, -0.55] : [-x, 0, 0.95];
      },
      // Omit this callback to follow the first actor.
      camera: (_, t) => ({ eye: [0.48 * Math.sin(t * 0.8), 3.2, 7], look: [0, 1.15, 0] }),
      water: { size: [11, 2.5], at: [0, 0.018, 2.55] },
      particles: true,
    },
    loadModel,
  );
}

// 1. The card loads the model and both sheets during the adapter's create hook.

const aborted = () => new DOMException('Stage closed', 'AbortError');

export async function mount(options, loadModel) {
  const { sdk, game, engine, model, actors = [], quality = 'medium', decoderURL } = options;
  checkQuality(quality);
  if (!engine?.THREE || !engine.createThreeAdapter || !game || typeof model !== 'string' || !model)
    throw new TypeError('Expected engine-three, game and a model asset key');
  const point = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (options.sun !== undefined && (!point(options.sun) || !options.sun.some(Boolean)))
    throw new TypeError('Invalid sun vector');
  if (options.focus !== undefined && (!Number.isFinite(options.focus) || options.focus <= 0))
    throw new TypeError('Invalid focus distance');
  if (options.water?.at !== undefined && !point(options.water.at))
    throw new TypeError('Invalid water position');
  const ids = new Set();
  for (const { id, atlas, frame, at } of actors) {
    if (!id || ids.has(id) || !atlas || !Array.isArray(frame) || frame.length !== 2)
      throw new TypeError('Expected a unique id, atlas and [width,height]');
    if (at !== undefined && !point(at)) throw new TypeError('Invalid at position');
    ids.add(id);
  }
  const controller = new AbortController();
  const { signal } = controller;
  let view,
    resource,
    element,
    adapter,
    selected = quality;
  function release() {
    if (signal.aborted) return;
    controller.abort();
    try {
      view?.dispose();
    } finally {
      try {
        resource?.dispose();
      } finally {
        element?.remove();
        element = view = resource = adapter = null;
      }
    }
  }
  function close() {
    if (signal.aborted) return;
    try {
      adapter?.unmount();
    } finally {
      release();
    }
  }
  const scene = {
    async create(ctx) {
      const loaderContext = {
        ...ctx,
        decoderURL:
          decoderURL ?? ((file) => {
            const key = entryKey(game.assets.manifest(), 'three-assets');
            return ctx.url(key.slice(0, -'index.mjs'.length) + 'decoders/' + file);
          }),
      };
      const loaded = Promise.resolve(loadModel(loaderContext, model, signal)).then((result) => {
        if (signal.aborted || !ctx.active()) {
          result.dispose();
          throw aborted();
        }
        resource = result;
      });
      const sprites = actors.map(async (spec) => {
        try {
          return { ...spec, texture: await ctx.texture(spec.atlas) };
        } catch (cause) {
          if (signal.aborted) throw aborted();
          throw Object.assign(new Error('Could not load sprite sheet', { cause }), {
            code: 'atlas_load_failed',
            key: spec.atlas,
          });
        }
      });
      // SDK textures are adapter-owned image requests. Do not let a pending
      // image hold the card startup promise open after the stage closes.
      let cancel;
      const closed = new Promise((_, reject) => {
        cancel = () => reject(aborted());
        if (signal.aborted) cancel();
        else signal.addEventListener('abort', cancel, { once: true });
      });
      const [, sheets] = await Promise.race([closed, Promise.all([loaded, Promise.all(sprites)])]).finally(
        () => signal.removeEventListener('abort', cancel),
      );
      if (signal.aborted || !ctx.active()) throw aborted();
      view = createView(ctx, resource.root, { ...options, actors: sheets, quality });
    },
    update(ctx, dt) {
      try {
        view.update(dt);
      } catch (error) {
        // The adapter will still render once after update returns.
        queueMicrotask(() => {
          close();
          if (options.onError) options.onError(error);
          else throw error;
        });
      }
    },
    resize() {
      view?.resize();
    },
    rebuild() {
      view?.reset();
    },
    pick: options.onPick ? (_ctx, _hits, event) => view?.pick(event) : undefined,
    dispose: release,
  };
  try {
    sdk.stage.open('full');
    const host = sdk.stage.el();
    element = host.ownerDocument.createElement('div');
    Object.assign(element.style, { width: '100%', height: '100dvh', position: 'relative' });
    host.append(element);
    adapter = engine.createThreeAdapter({
      THREE: engine.THREE,
      sdk,
      scene,
      options: { renderer: { antialias: false } },
    });
    await adapter.mount(element, game);
    if (signal.aborted) throw aborted();
    return {
      get quality() {
        return selected;
      },
      warnings: resource.warnings,
      setQuality(value) {
        if (signal.aborted) throw aborted();
        view.setQuality(value);
        selected = value;
      },
      setLens(enabled) {
        if (signal.aborted) throw aborted();
        view.setLens(enabled);
      },
      dispose: close,
    };
  } catch (error) {
    close();
    throw error;
  }
}

// 2. Water, particles and quality settings belong to this example.

export function checkQuality(value) {
  if (!['high', 'medium', 'low'].includes(value)) throw new RangeError('Expected high, medium or low');
  return value;
}

function ambient(T, options, world) {
  const extras = [];
  if (options.water) {
    const { size = [4, 1], at = [0, 0, 2] } = options.water;
    const water = new T.Mesh(
      new T.PlaneGeometry(...size),
      new T.ShaderMaterial({
        uniforms: { clock: { value: 0 }, detail: { value: 0 }, sky: { value: world.background } },
        vertexShader: `varying vec2 p; varying vec3 surface;
        void main(){p=uv; surface=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `varying vec2 p; varying vec3 surface; uniform float detail,clock; uniform vec3 sky;
        void main(){
          vec3 rgb=vec3(.025,.23,.32);
          if(detail>.5){
            float a=p.x*26.+clock*.7;
            float b=p.y*40.+clock+sin(a);
            rgb+=.2*smoothstep(.8,1.,sin(b));
            if(detail>1.5){
              vec3 normal=normalize(vec3(-.1*cos(a)*cos(b),1.,.16*cos(b)));
              vec3 r=reflect(normalize(surface-cameraPosition),normal);
              rgb=mix(rgb,sky,.08+.34*pow(1.-clamp(r.y,0.,1.),3.));
            }
          }
          gl_FragColor=vec4(rgb,1.);
          #include <colorspace_fragment>
        }`,
      }),
    );
    water.position.fromArray(at);
    water.rotation.x = -Math.PI / 2;
    world.add(water);
    extras.push(water);
  }
  if (options.particles) {
    const positions = [];
    for (let i = 0; i < 72; i++)
      positions.push(Math.sin(33 * i) * 5, (i % 17) * 0.25, Math.cos(i * 17) * 3 - 2);
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    const dust = new T.Points(geo, new T.PointsMaterial({ size: 0.046, color: 0xffdc85 }));
    world.add(dust);
    extras.push(dust);
  }
  return {
    update(t, quality) {
      for (const obj of extras) {
        if (obj.isPoints) {
          obj.visible = quality !== 'low';
          obj.geometry.setDrawRange(0, quality === 'high' ? 72 : 36);
          obj.position.y = Math.sin(t) * 0.15;
          obj.rotation.y = t * 0.06;
        } else {
          obj.material.uniforms.clock.value = t;
          obj.material.uniforms.detail.value = quality === 'high' ? 2 : quality === 'medium' ? 1 : 0;
        }
      }
    },
    dispose() {
      for (const obj of extras) {
        obj.geometry.dispose();
        obj.material.dispose();
      }
    },
  };
}

// 3. Assemble the world, sprites and optional post-processing.
export function createView(ctx, root, options) {
  const { THREE: T, camera, renderer, game } = ctx;
  const world = new T.Scene(),
    actors = [],
    size = new T.Vector2(),
    focusPoint = new T.Vector3();
  let t = 0,
    disposed = false,
    quality,
    lastQuality,
    fx,
    lens,
    buffers,
    worldNodes = [],
    wantLens = !!options.createLens;
  const background = ctx.scene.background,
    fog = ctx.scene.fog;
  function routeWorld() {
    if (wantLens ? lens : root.parent === ctx.scene) return;
    if (wantLens) {
      lens = options.createLens(T);
      world.add(...worldNodes);
      ctx.scene.background = background;
      ctx.scene.fog = fog;
      ctx.scene.add(lens.mesh);
    } else {
      lens?.dispose();
      buffers?.dispose();
      buffers = lens = null;
      // Only move this example's objects. Keep any host objects intact.
      ctx.scene.add(...worldNodes);
      ctx.scene.background = world.background;
    }
  }
  const light = new T.DirectionalLight(0xffedcd, 2.35);
  const shadows = renderer.shadowMap.enabled;
  const lightOffset = new T.Vector3(),
    right = new T.Vector3(),
    up = new T.Vector3();
  // Three installs per-context dispose listeners on the CPU objects. Release
  // those bindings before the renderer switches contexts. Leave the meshes,
  // bitmap sources and material parameters intact for the next upload.
  const canvas = renderer.domElement;
  function onLost() {
    const owned = new Set();
    function collect(node) {
      if (node.geometry) owned.add(node.geometry);
      if (node.skeleton?.boneTexture) owned.add(node.skeleton.boneTexture);
      for (const m of [node.material].flat()) {
        if (!m) continue;
        owned.add(m);
        for (const value of Object.values(m)) if (value?.isTexture) owned.add(value);
      }
    }
    for (const node of worldNodes) node.traverse(collect);
    for (const actor of actors) actor.mesh.traverse(collect);
    for (const actor of actors) {
      const map = actor.labelTexture;
      if (map) owned.add(map);
    }
    for (const object of owned) object.dispose();
    light.shadow.dispose();
    light.shadow.map = null;
    buffers?.dispose();
    lens?.releaseGPU();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    canvas?.removeEventListener('webglcontextlost', onLost);
    for (const actor of actors) actor.dispose();
    light.shadow.dispose();
    fx?.dispose();
    lens?.dispose();
    buffers?.dispose();
    for (const node of worldNodes) node.removeFromParent();
    ctx.scene.background = background;
    ctx.scene.fog = fog;
    root.removeFromParent();
    world.clear();
    renderer.shadowMap.enabled = shadows;
  }
  try {
    quality = checkQuality(options.quality ?? 'medium');
    world.background = new T.Color(options.background ?? 0xaccad6);

    light.position
      .fromArray(options.sun ?? [3, 5, 2])
      .normalize()
      .multiplyScalar(12);
    lightOffset.copy(light.position);
    const basis = new T.Matrix4().lookAt(lightOffset, light.target.position, light.up);
    right.setFromMatrixColumn(basis, 0);
    up.setFromMatrixColumn(basis, 1);
    world.add(light.target);
    light.shadow.camera.layers.enable(1);
    light.shadow.normalBias = 0.015;
    world.add(root, light, new T.HemisphereLight(0xd4edff, 0x77788c, 1.4));
    root.traverse((m) => {
      if (m.isMesh) m.castShadow = m.receiveShadow = true;
    });
    for (const spec of options.actors) {
      const actor = options.createPixelActor(T, spec);
      actors.push(actor);
      world.add(actor.caster);
      actor.mesh.visible = false;
      ctx.scene.add(actor.mesh);
    }
    fx = ambient(T, options, world);
    worldNodes = world.children.slice();
    if (!wantLens) routeWorld();
    canvas?.addEventListener('webglcontextlost', onLost);
  } catch (error) {
    dispose();
    throw error;
  }

  function update(dt) {
    if (disposed || renderer.getContext?.().isContextLost?.()) return;
    if (lastQuality !== quality) {
      renderer.shadowMap.enabled = light.castShadow = quality !== 'low';
      if (light.shadow.map) {
        light.shadow.map.dispose();
        light.shadow.map = null;
      }
      const side = quality === 'high' ? 1024 : 512;
      light.shadow.mapSize.set(side, side);
      world.fog = quality === 'low' ? null : new T.Fog(world.background, 10, 28);
      lastQuality = quality;
    }
    t += dt;
    const positions = options.actors.map((spec) => {
      const xyz = options.pose?.(spec.id, game.state, t) ?? spec.at ?? [0, 0, 0];
      if (xyz.length !== 3 || !xyz.every(Number.isFinite))
        throw new TypeError('Invalid position: ' + spec.id);
      return xyz;
    });
    const target = positions[0] ?? [0, 0, 0];
    const { eye, look } = options.camera?.(game.state, t) ?? {
      eye: [target[0], 3 + target[1], 7 + target[2]],
      look: [target[0], 0.8 + target[1], target[2]],
    };
    if (![eye, look].every((v) => v?.length === 3 && v.every(Number.isFinite)))
      throw new TypeError('Invalid camera position');
    if (light.castShadow) {
      // Snap in the light's projection plane, not on the world axes.
      const center = light.target.position.fromArray(look);
      const lens = light.shadow.camera,
        step = (lens.right - lens.left) / light.shadow.mapSize.x;
      for (const axis of [right, up]) {
        const d = center.dot(axis);
        center.addScaledVector(axis, Math.round(d / step) * step - d);
      }
      light.position.copy(center).add(lightOffset);
    }
    camera.position.fromArray(eye);
    camera.lookAt(...look);
    camera.updateMatrixWorld();
    if (!size.x || !size.y) renderer.getDrawingBufferSize(size);
    routeWorld();
    if (lens && (buffers?.width !== size.x || buffers?.height !== size.y)) {
      buffers?.dispose();
      buffers = new T.WebGLRenderTarget(size.x, size.y, {
        depthTexture: new T.DepthTexture(size.x, size.y, T.UnsignedIntType),
      });
    }
    // Update the shadow casters before drawing. The sprites sample this
    // frame's depth later, when engine-three draws the final scene.
    actors.forEach((actor, i) => actor.update(positions[i], camera, size, dt, buffers?.depthTexture));
    fx.update(t, quality);
    const focus =
      options.focus ??
      Math.max(
        camera.near,
        -focusPoint.fromArray(quality === 'high' ? target : look).applyMatrix4(camera.matrixWorldInverse).z,
      );
    if (!lens) {
      ctx.scene.fog = world.fog;
      return; // The adapter draws the world directly.
    }
    // Capture the world once. The final scene only has the lens and sprites.
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace?.(),
      level = renderer.getActiveMipmapLevel?.();
    try {
      renderer.setRenderTarget(buffers);
      renderer.render(world, camera);
    } finally {
      renderer.setRenderTarget(previous, face, level);
    }
    lens.setSize(size.x, size.y);
    lens.render(renderer, {
      color: buffers.texture,
      depth: buffers.depthTexture,
      camera,
      focus: quality === 'low' ? null : focus,
      bloom: quality === 'low' ? 0 : 1,
      downsample: quality === 'high' ? 2 : 4,
    });
  }

  return {
    update,
    dispose,
    // The adapter can compose immediately before another update. Both the
    // triangle and actors still refer to the same frame in screen space.
    resize() {
      size.set(0, 0);
    },
    reset() {
      t = 0;
      lastQuality = null;
      for (const actor of actors) actor.reset();
    },
    setLens(enabled) {
      if (enabled && !options.createLens) throw new Error('Missing lens factory');
      wantLens = !!enabled;
    },
    setQuality(value) {
      quality = checkQuality(value);
    },
    pick(event) {
      const rect = renderer.domElement.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width,
        y = 1 - (event.clientY - rect.top) / rect.height;
      const ray = new T.Raycaster();
      ray.setFromCamera(new T.Vector2(x * 2 - 1, y * 2 - 1), camera);
      const hit = ray.intersectObject(root, true)[0];
      const point = new T.Vector3();
      let best = hit?.distance ?? Infinity,
        id = null;
      actors.forEach(({ mesh }, i) => {
        const { rect, clipZ } = mesh.material.uniforms;
        const r = rect.value,
          z = clipZ.value;
        const u = (x - r.x) / r.z,
          v = (y - r.y) / r.w;
        if (!mesh.visible || u < 0 || u >= 1 || v < 0 || v >= 1) return;
        const distance = point
          .set(x * 2 - 1, y * 2 - 1, z.x + (z.y - z.x) * v)
          .unproject(camera)
          .distanceTo(camera.position);
        if (distance < best) {
          id = options.actors[i].id;
          best = distance;
        }
      });
      options.onPick?.({ id, object: id === null ? (hit?.object ?? null) : null }, event);
    },
  };
}
