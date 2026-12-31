// One full-resolution depth texture is shared by the lens and all actors.
// Keep all intermediate targets linear. Only the final screen pass encodes RGB.
const vertexShader = `
  varying vec2 st;
  void main(){ st=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }`;
const common = `
  varying vec2 st;
  uniform sampler2D image, zBuffer;
  uniform vec2 stepUV, rangeZ, nearRange, farRange, tiltBand;
  uniform bool useDepth, useNear, useFar, useTilt;
  uniform float focus, strength, tiltCenter;
  float blurWeight(vec2 uv){
    if(useTilt) return smoothstep(tiltBand.x, tiltBand.y, abs(1. - uv.y - tiltCenter));
    if(!useDepth) return 0.;
    float z=texture2D(zBuffer,uv).r;
    float d=rangeZ.x*rangeZ.y/mix(rangeZ.y,rangeZ.x,z);
    float w=0.;
    if(useFar) w=max(w, smoothstep(farRange.x, farRange.y, d));
    if(useNear) w=max(w, 1. - smoothstep(nearRange.x, nearRange.y, d));
    return w;
  }`;
const blur =
  common +
  `
  void main(){
    vec3 sum=vec3(0.);
    float count=0., bloom=0.;
    for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){
      vec2 p=st+vec2(float(x),float(y))*stepUV;
      vec3 rgb=texture2D(image,p).rgb;
      float weight=blurWeight(p);
      sum+=rgb*weight;
      count+=weight;
      bloom+=smoothstep(.62,1.,max(max(rgb.r,rgb.g),rgb.b));
    }
    gl_FragColor=vec4(count>.001 ? sum/count : texture2D(image,st).rgb,bloom/25.);
  }`;
const compose =
  common +
  `
  uniform bool enabled, useSafe;
  uniform vec2 safeUV, safeRadius;
  uniform sampler2D lens;
  void main(){
    vec3 rgb=texture2D(image,st).rgb;
    if(enabled){
      vec4 soft=texture2D(lens,st);
      float safe=useSafe ? smoothstep(1.,1.35,length((st-safeUV)/safeRadius)) : 1.;
      rgb=mix(rgb,soft.rgb,blurWeight(st)*safe)+strength*soft.a*vec3(.42,.35,.28);
    }
    gl_FragColor=vec4(rgb,1.);
    #include <colorspace_fragment>
  }`;

function validBand(band) {
  return Array.isArray(band) && band.length === 2 && Number.isFinite(band[0]) && Number.isFinite(band[1]) && band[0] < band[1];
}

export function createLens(T) {
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const uniforms = {
    image: { value: null },
    zBuffer: { value: null },
    lens: { value: null },
    enabled: { value: false },
    stepUV: { value: new T.Vector2() },
    rangeZ: { value: new T.Vector2() },
    strength: { value: 0 },
    useDepth: { value: false },
    useNear: { value: false },
    useFar: { value: false },
    useTilt: { value: false },
    useSafe: { value: false },
    focus: { value: 1 },
    nearRange: { value: new T.Vector2(0, 1) },
    farRange: { value: new T.Vector2(1.3, 4) },
    tiltCenter: { value: 0.5 },
    tiltBand: { value: new T.Vector2(0.1, 0.3) },
    safeUV: { value: new T.Vector2(0.5, 0.5) },
    safeRadius: { value: new T.Vector2(0.1, 0.1) },
  };
  function triangle(fragmentShader) {
    const mat = new T.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new T.Mesh(geometry, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1;
    return mesh;
  }
  const screen = triangle(compose),
    filter = triangle(blur),
    post = new T.Scene();
  post.add(filter);
  screen.visible = false;
  let small = null,
    width,
    height,
    disposed = false;
  function clearInputs() {
    screen.visible = false;
    uniforms.image.value = uniforms.zBuffer.value = uniforms.lens.value = null;
    uniforms.useDepth.value = uniforms.useNear.value = uniforms.useFar.value = false;
    uniforms.useTilt.value = uniforms.useSafe.value = uniforms.enabled.value = false;
  }
  function releaseGPU() {
    clearInputs();
    filter.material.dispose();
    screen.material.dispose();
    geometry.dispose();
    small?.dispose();
    small = null;
  }
  return {
    mesh: screen,
    setSize(w, h) {
      if (![w, h].every((n) => Number.isInteger(n) && n > 0)) throw new RangeError('Invalid lens size');
      if (w !== width || h !== height) clearInputs();
      width = w;
      height = h;
    },
    render(
      renderer,
      {
        color,
        camera,
        depth = null,
        focus = null,
        bloom = 0,
        downsample = 2,
        nearBand = null,
        farBand = null,
        tilt = null,
        safeZone = null,
      },
    ) {
      if (disposed) throw new Error('Lens disposed');
      clearInputs();
      const fits = (tex) =>
        tex?.isTexture && width && tex.image?.width === width && tex.image.height === height;
      if (!fits(color) || !camera?.isCamera) throw new TypeError('Expected sized color texture and camera');
      if (!Number.isFinite(bloom) || bloom < 0 || !Number.isInteger(downsample) || downsample < 1)
        throw new RangeError('Invalid bloom or downsample');
      if (nearBand != null && !validBand(nearBand)) throw new RangeError('Invalid blur band');
      if (farBand != null && !validBand(farBand)) throw new RangeError('Invalid blur band');
      if (tilt != null) {
        if (
          typeof tilt !== 'object' ||
          !Number.isFinite(tilt.center) ||
          tilt.center <= 0 ||
          tilt.center >= 1 ||
          !validBand(tilt.band) ||
          tilt.band[0] < 0
        ) {
          throw new RangeError('Invalid tilt');
        }
        uniforms.useTilt.value = true;
        uniforms.tiltCenter.value = tilt.center;
        uniforms.tiltBand.value.set(tilt.band[0], tilt.band[1]);
      }
      if (safeZone != null) {
        if (
          typeof safeZone !== 'object' ||
          !Array.isArray(safeZone.uv) ||
          safeZone.uv.length !== 2 ||
          !safeZone.uv.every(Number.isFinite) ||
          !Array.isArray(safeZone.radius) ||
          safeZone.radius.length !== 2 ||
          !safeZone.radius.every((n) => Number.isFinite(n) && n > 0)
        ) {
          throw new RangeError('Invalid safeZone');
        }
        uniforms.useSafe.value = true;
        uniforms.safeUV.value.set(safeZone.uv[0], safeZone.uv[1]);
        uniforms.safeRadius.value.set(safeZone.radius[0], safeZone.radius[1]);
      }
      if (!uniforms.useTilt.value && (focus != null || nearBand != null || farBand != null)) {
        if (focus != null && (!Number.isFinite(focus) || focus <= 0)) throw new RangeError('Invalid focus');
        if (
          !fits(depth) ||
          !depth.isDepthTexture ||
          !camera.isPerspectiveCamera ||
          !(camera.near > 0 && camera.far > camera.near && Number.isFinite(camera.far))
        )
          throw new TypeError('Focus needs matching perspective depth');
        uniforms.useDepth.value = true;
        uniforms.zBuffer.value = depth;
        uniforms.rangeZ.value.set(camera.near, camera.far);
        if (focus != null) uniforms.focus.value = focus;
        if (farBand != null) {
          uniforms.useFar.value = true;
          uniforms.farRange.value.set(farBand[0], farBand[1]);
        } else if (focus != null) {
          uniforms.useFar.value = true;
          uniforms.farRange.value.set(focus + 0.3, focus + 3);
        }
        if (nearBand != null) {
          uniforms.useNear.value = true;
          uniforms.nearRange.value.set(nearBand[0], nearBand[1]);
        }
      }
      uniforms.image.value = color;
      uniforms.strength.value = bloom;
      const needsBlur = uniforms.useTilt.value || uniforms.useNear.value || uniforms.useFar.value;
      if (needsBlur || bloom > 0) {
        const previous = renderer.getRenderTarget();
        const face = renderer.getActiveCubeFace?.(),
          level = renderer.getActiveMipmapLevel?.();
        try {
          small ??= new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
          small.setSize(
            Math.max(1, Math.floor(width / downsample)),
            Math.max(1, Math.floor(height / downsample)),
          );
          uniforms.stepUV.value.set(1 / small.width, 1 / small.height);
          renderer.setRenderTarget(small);
          renderer.render(post, camera);
          uniforms.lens.value = small.texture;
          uniforms.enabled.value = true;
        } finally {
          renderer.setRenderTarget(previous, face, level);
        }
      } else if (small) {
        small.dispose();
        small = null;
      }
      screen.visible = true;
    },
    releaseGPU,
    dispose() {
      if (disposed) return;
      disposed = true;
      screen.removeFromParent();
      releaseGPU();
    },
  };
}
