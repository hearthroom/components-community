// The sprite rectangle lives in physical pixels. Keep its zoom when the camera
// oscillates around a half-pixel boundary.
function pixelScale(scale, previous) {
  return previous && Math.abs(scale - previous) < 0.65 ? previous : Math.max(1, Math.round(scale));
}

function nameplate(T, text) {
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d');
  pen.font = '16px sans-serif';
  canvas.width = Math.min(1024, Math.ceil(pen.measureText(text).width) + 10);
  canvas.height = 24;
  pen.font = '16px sans-serif';
  pen.textBaseline = 'middle';
  pen.fillStyle = '#101721';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#fff';
  pen.fillText(text, 5, 12, canvas.width - 10);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.magFilter = map.minFilter = T.NearestFilter;
  map.generateMipmaps = false;
  return map;
}

export function createPixelActor(T, spec, makeLabel = nameplate) {
  const {
    texture: source,
    frame: [w, h],
    walk = [0],
    height = 1.25,
    fps = 8,
    sizing = 'snap',
  } = spec;
  const cols = source.image.width / w,
    rows = source.image.height / h;
  if (
    ![w, h, cols, rows].every((x) => Number.isInteger(x) && x > 0) ||
    !Array.isArray(walk) ||
    !walk.length ||
    !walk.every((i) => Number.isInteger(i) && i >= 0 && i < cols * rows) ||
    ![height, fps].every((n) => Number.isFinite(n) && n > 0)
  ) {
    throw new RangeError(spec.id ? 'Invalid sprite sheet: ' + spec.id : 'Invalid sprite sheet');
  }
  if (sizing !== 'snap' && sizing !== 'world') {
    throw new RangeError('Invalid sizing mode');
  }
  let actorHeight = height;
  const labelTexture = spec.label ? makeLabel(T, spec.label) : null;
  const texture = source.clone();
  texture.magFilter = texture.minFilter = T.NearestFilter;
  texture.generateMipmaps = false;
  texture.repeat.set(1 / cols, 1 / rows);
  texture.needsUpdate = true;
  const uniforms = {
    sheet: { value: texture },
    hasDepth: { value: false },
    depthMap: { value: null },
    cell: { value: new T.Vector4() },
    rect: { value: new T.Vector4() },
    clipZ: { value: new T.Vector2() },
  };
  const material = new T.ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform vec4 cell, rect;
      uniform vec2 clipZ;
      varying vec2 spriteUV, screenUV;
      void main(){
        screenUV=rect.xy+uv*rect.zw;
        spriteUV=cell.xy+uv*cell.zw;
        gl_Position=vec4(screenUV*2.-1.,mix(clipZ.x,clipZ.y,uv.y),1.);
      }`,
    fragmentShader: `
      uniform bool hasDepth;
      uniform sampler2D sheet,depthMap;
      varying vec2 spriteUV,screenUV;
      void main(){
        if(hasDepth && gl_FragCoord.z>texture2D(depthMap,screenUV).r+0.000002) discard;
        vec4 pixel=texture2D(sheet,spriteUV);
        if(pixel.a<.5) discard;
        gl_FragColor=vec4(pixel.rgb,1.);
        #include <colorspace_fragment>
      }`,
  });
  const geometry = new T.PlaneGeometry(1, 1);
  const mesh = new T.Mesh(geometry, material);
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  let label;
  if (labelTexture) {
    label = new T.Mesh(
      geometry,
      new T.ShaderMaterial({
        vertexShader: material.vertexShader,
        fragmentShader: material.fragmentShader,
        uniforms: {
          depthMap: uniforms.depthMap,
          hasDepth: uniforms.hasDepth,
          sheet: { value: labelTexture },
          cell: { value: new T.Vector4(0, 0, 1, 1) },
          rect: { value: new T.Vector4() },
          clipZ: { value: new T.Vector2() },
        },
      }),
    );
    label.frustumCulled = false;
    label.renderOrder = 2;
    mesh.add(label);
  }
  // Only the light's shadow camera sees the caster. Do not write the sprite
  // into world colour, world depth or post-processing.
  const caster = new T.Mesh(
    geometry,
    new T.MeshBasicMaterial({
      map: texture,
      alphaTest: 0.5,
      side: T.DoubleSide,
      colorWrite: false,
      depthWrite: false,
    }),
  );
  caster.castShadow = true;
  caster.layers.set(1);
  caster.scale.set((actorHeight * w) / h, actorHeight, 1);
  const foot = new T.Vector3(),
    top = new T.Vector3(),
    last = new T.Vector3(),
    clip = new T.Vector4();
  let disposed = false,
    started = false,
    elapsed = 0,
    scale = 0;
  return {
    mesh,
    labelTexture,
    caster,
    texture,
    setHeight(nextHeight) {
      if (disposed) throw new Error('Actor disposed');
      if (!Number.isFinite(nextHeight) || nextHeight <= 0) {
        throw new RangeError('Invalid sprite height');
      }
      actorHeight = nextHeight;
      caster.scale.set((actorHeight * w) / h, actorHeight, 1);
      scale = 0;
    },
    update(position, camera, size, dt, depth = null, frame = null) {
      if (disposed) throw new Error('Actor disposed');
      uniforms.depthMap.value = null;
      uniforms.hasDepth.value = false;
      if (depth && (!depth.isDepthTexture || depth.image.width !== size.x || depth.image.height !== size.y))
        throw new TypeError('Expected a matching DepthTexture');
      if (frame != null && (!Number.isInteger(frame) || frame < 0 || frame >= cols * rows))
        throw new RangeError('Invalid sprite frame');
      if (position.isVector3) foot.copy(position);
      else foot.fromArray(position);
      if (
        ![foot.x, foot.y, foot.z, size.x, size.y, dt].every(Number.isFinite) ||
        size.x <= 0 ||
        size.y <= 0 ||
        dt < 0
      )
        throw new RangeError('Invalid pose, size or delta');
      const moving = started && last.distanceToSquared(foot) > 1e-10;
      last.copy(foot);
      started = true;
      elapsed = moving ? elapsed + dt : 0;
      const index = frame ?? walk[Math.floor(elapsed * fps) % walk.length];
      texture.offset.set((index % cols) / cols, 1 - (Math.floor(index / cols) + 1) / rows);
      uniforms.cell.value.set(texture.offset.x, texture.offset.y, 1 / cols, 1 / rows);
      uniforms.depthMap.value = depth;
      uniforms.hasDepth.value = !!depth;
      caster.position.copy(foot);
      caster.position.y += actorHeight / 2;
      caster.rotation.y = Math.atan2(camera.position.x - foot.x, camera.position.z - foot.z);
      top.copy(foot);
      top.y += actorHeight;
      if (sizing === 'world') {
        clip.set(foot.x, foot.y, foot.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
        if (!(clip.w > 0)) {
          mesh.visible = false;
          return;
        }
        foot.project(camera);
        top.project(camera);
        mesh.visible = foot.z >= -1 && foot.z <= 1 && top.y > foot.y;
        if (!mesh.visible) return;
        const p = camera.projectionMatrix.elements;
        const rectW = ((actorHeight * w) / h) * p[0] / (2 * clip.w);
        const rectH = (actorHeight * p[5]) / (2 * clip.w);
        const footU = (1 + clip.x / clip.w) / 2;
        const footV = (1 + clip.y / clip.w) / 2;
        uniforms.rect.value.set(footU - rectW / 2, footV, rectW, rectH);
        uniforms.clipZ.value.set(foot.z, top.z);
        if (label) {
          const { width, height: lh } = labelTexture.image;
          const u = label.material.uniforms;
          u.rect.value.set(
            Math.round(footU * size.x - width / 2) / size.x,
            ((footV + rectH) * size.y + 3) / size.y,
            width / size.x,
            lh / size.y,
          );
          u.clipZ.value.set(top.z, top.z);
        }
        return;
      }
      foot.project(camera);
      top.project(camera);
      mesh.visible = foot.z >= -1 && foot.z <= 1 && top.y > foot.y;
      if (!mesh.visible) return;
      scale = pixelScale(((top.y - foot.y) * size.y) / (2 * h), scale);
      const x = Math.round(((foot.x + 1) * size.x) / 2 - (w * scale) / 2);
      const y = Math.round(((foot.y + 1) * size.y) / 2);
      uniforms.rect.value.set(x / size.x, y / size.y, (w * scale) / size.x, (h * scale) / size.y);
      uniforms.clipZ.value.set(foot.z, top.z);
      if (label) {
        const { width, height: lh } = labelTexture.image;
        const u = label.material.uniforms;
        u.rect.value.set(
          Math.round(x + (w * scale - width) / 2) / size.x,
          (y + h * scale + 3) / size.y,
          width / size.x,
          lh / size.y,
        );
        u.clipZ.value.set(top.z, top.z);
      }
    },
    reset() {
      started = false;
      elapsed = scale = 0;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      uniforms.depthMap.value = null;
      mesh.removeFromParent();
      caster.removeFromParent();
      label?.material.dispose();
      labelTexture?.dispose();
      texture.dispose();
      material.dispose();
      caster.material.dispose();
      geometry.dispose();
    },
  };
}
