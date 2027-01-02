// 一大片平靜的水：湖、港、大池塘。岸邊看得到底，深處是暗的，映著岸上的東西。河和瀑布用 water.mjs。
// shore 是岸線，從左到右 [[x, z], ...]；from、size 是水面蓋住的長方形；level 是水面高度。陸地要蓋過水面，水才不會露出來。
// 回傳 {mesh, reflect}。每次畫場景之前先呼叫 reflect()，把 time.value 往前推水紋才會動。
export function lake(T, renderer, scene, camera, time, {shore, from, size, level = -.6, deep = 0x0a3236, bed = 0x6f5d3b, sky = 0x5b7c80, shine = .3} = {}) {
  const q = 4, W = size[0] * q, H = size[1] * q, far = new Uint8Array(W * H * 4)
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { // 離岸多遠，先算成一張小圖
    const x = from[0] + i / q, z = from[1] + j / q; let near = 64
    for (let k = 1; k < shore.length; k++) { const [a, b] = shore[k - 1], [c, e] = shore[k], t = Math.max(0, Math.min(1, ((x - a) * (c - a) + (z - b) * (e - b)) / ((c - a) ** 2 + (e - b) ** 2 || 1))); near = Math.min(near, (x - a - (c - a) * t) ** 2 + (z - b - (e - b) * t) ** 2) }
    far[(j * W + i) * 4] = Math.min(255, Math.sqrt(near) * 32); far[(j * W + i) * 4 + 3] = 255
  }
  const away = new T.DataTexture(far, W, H, T.RGBAFormat); away.magFilter = away.minFilter = T.LinearFilter; away.needsUpdate = true
  const s = renderer.getDrawingBufferSize(new T.Vector2()), mirror = new T.WebGLRenderTarget(s.x, s.y, {type: T.HalfFloatType}), eye = new T.PerspectiveCamera(), place = new T.Matrix4()
  const m = new T.ShaderMaterial({fog: true, uniforms: {...T.UniformsUtils.clone(T.UniformsLib.fog), tm: time, away: {value: away}, mirror: {value: mirror.texture}, place: {value: place}, box: {value: new T.Vector4(...from, ...size)}, deep: {value: new T.Color(deep)}, bed: {value: new T.Color(bed)}, sky: {value: new T.Color(sky)}, shine: {value: shine}},
    vertexShader: `varying vec3 wp;varying vec4 mp;uniform mat4 place;
    #include <fog_pars_vertex>
    void main(){vec4 w=modelMatrix*vec4(position,1.);wp=w.xyz;mp=place*w;vec4 mvPosition=viewMatrix*w;gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
    }`,
    fragmentShader: `varying vec3 wp;varying vec4 mp;uniform float tm,shine;uniform vec4 box;uniform vec3 deep,bed,sky;uniform sampler2D away,mirror;
    #include <fog_pars_fragment>
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
    void main(){vec2 p=wp.xz;float d=texture2D(away,(p-box.xy)/box.zw).r*255./32.;
      float a=n(p*vec2(.5,1.3)+vec2(tm*.1,tm*.06)),b=n(p*vec2(1.6,4.6)+vec2(-tm*.2,tm*.3)+a*1.4),c=n(p*vec2(5.,13.)+b*2.+tm*.3),wave=(a-.5)*.45+(b-.5)*.4+(c-.5)*.25,calm=smoothstep(0.,2.5,d);
      vec3 stones=bed*(.5+.6*h(floor((p+wave*.1)*vec2(13.,9.))))*(.7+.6*n(floor((p+wave*.1)*24.)/8.));          // 淺處看得到一顆顆石頭
      vec3 col=mix(deep*(.55+.7*n(p*.22)),stones,exp(-max(d-.1,0.)*.62)*.85);
      vec4 r=texture2D(mirror,clamp(mp.xy/mp.w+vec2(wave*.0045,wave*.02)*(.35+.65*calm),.001,.999));              // 倒影，水紋推著它晃
      col=mix(col,mix(sky,r.rgb/max(r.a,.001),smoothstep(.2,.8,r.a)),clamp(mix(shine*.6,shine*1.3,calm)+.16*(b-.5),0.,.6));
      col+=vec3(.10,.14,.14)*smoothstep(.69,.78,b*.62+c*.38)*smoothstep(.42,.62,a)*calm;                          // 水紋的亮邊，一段一段
      float lap=d+(a-.5)*.28;col*=mix(.6,1.,smoothstep(.02,.5,lap));                                              // 貼岸一圈濕暗，再一線細白沫
      col=mix(col,vec3(.6,.66,.6),smoothstep(.05,0.,abs(lap-.2-.07*c))*step(.42,c)*.5);
      gl_FragColor=vec4(col,1.);
      #include <fog_fragment>
      #include <colorspace_fragment>
    }`})
  const mesh = new T.Mesh(new T.PlaneGeometry(...size).rotateX(-Math.PI / 2), m); mesh.position.set(from[0] + size[0] / 2, level, from[1] + size[1] / 2)
  const cut = [new T.Plane(new T.Vector3(0, 1, 0), -level - .02)], look = new T.Vector3(), up = new T.Vector3()
  function reflect() { // 把鏡頭翻到水面底下，從那裡往上看岸上一次
    camera.updateMatrixWorld(); eye.copy(camera, false); camera.getWorldDirection(look); up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    eye.position.copy(camera.position); eye.position.y = 2 * level - camera.position.y; eye.up.set(up.x, -up.y, up.z); eye.lookAt(eye.position.x + look.x, eye.position.y - look.y, eye.position.z + look.z)
    eye.updateMatrixWorld(); eye.projectionMatrix.copy(camera.projectionMatrix); place.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse)
    const back = scene.background, clip = renderer.clippingPlanes, old = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha(), target = renderer.getRenderTarget()
    scene.background = null; mesh.visible = false; renderer.clippingPlanes = cut; renderer.setClearColor(0, 0); renderer.setRenderTarget(mirror); renderer.clear(); renderer.render(scene, eye)
    scene.background = back; mesh.visible = true; renderer.clippingPlanes = clip; renderer.setClearColor(old, alpha); renderer.setRenderTarget(target)
  }
  return {mesh, reflect}
}
