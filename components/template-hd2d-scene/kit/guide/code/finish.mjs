// 最後一步：遠處模糊、很輕的光暈、轉成螢幕顏色。到此為止，不加曲線、不加飽和、不加對比，畫什麼就出什麼。
// 霧在這裡會比直接出圖濃一點，所以調霧要看這條路徑拍出來的圖。
// 哪裡糊，用 lens.mjs 算好傳進來；不傳就只糊遠的。
// 人不跟著模糊：把每個人傳進 people，會在模糊之後單獨畫，仍會被前面的東西擋住，影子也還在。
export function finish(T, renderer, scene, camera, {people = [], blurFrom = 80, blurFull = 94, nearFull = 0, nearFrom = 0, tilt = null, blur = 5, glow = .07} = {}) {
  const size = renderer.getDrawingBufferSize(new T.Vector2()), w = size.x, h = size.y
  renderer.toneMapping = T.NoToneMapping
  const shot = new T.WebGLRenderTarget(w, h, {type: T.HalfFloatType, samples: 4}); shot.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType)
  const lens = new T.ShaderMaterial({depthFunc: T.AlwaysDepth, uniforms: {c: {value: shot.texture}, d: {value: shot.depthTexture}, px: {value: new T.Vector2(1 / w, 1 / h)},
    range: {value: new T.Vector2(camera.near, camera.far)}, far: {value: new T.Vector2(blurFrom, blurFull)}, r: {value: blur * h / 1080}, glow: {value: glow}, close: {value: new T.Vector2(nearFull, nearFrom)}, band: {value: new T.Vector3(...tilt ?? [0, 0, 1])}},
    defines: {...(nearFrom > 0 && {NEAR: 1}), ...(tilt && {TILT: 1})},
    vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: `varying vec2 v;uniform sampler2D c,d;uniform vec2 px,range,far,close;uniform vec3 band;uniform float r,glow;
    float away(vec2 p){float z=texture2D(d,p).r*2.-1.;return 2.*range.x*range.y/(range.x+range.y-z*(range.y-range.x));}
    #ifdef TILT
    float soft(vec2 p){return smoothstep(band.y,band.z,abs(1.-p.y-band.x));}
    #else
    float soft(vec2 p){return smoothstep(far.x,far.y,away(p));}
    #endif
    float front(vec2 p){return 1.-smoothstep(close.x,close.y,away(p));} // 糊掉的前景會往外暈，蓋到後面清楚的東西
    void main(){float k=soft(v),n=1.,fn=0.;vec3 s=texture2D(c,v).rgb,g=vec3(0.),fs=vec3(0.);
      #ifdef NEAR
      fn=front(v);fs=s*fn;
      #endif
      for(int i=1;i<33;i++){float a=float(i)*2.39996,t=sqrt(float(i)/32.);vec2 o=vec2(cos(a),sin(a))*t*px;
        vec2 q=v+o*r*k;float m=soft(q);s+=texture2D(c,q).rgb*m*k;n+=m*k;
        #ifdef NEAR
        vec2 e=v+o*r;float u=front(e);fs+=texture2D(c,e).rgb*u;fn+=u;
        #endif
        g+=max(min(texture2D(c,v+o*r*5.).rgb,vec3(2.))-.8,0.);}
      vec3 rgb=s/n;
      #ifdef NEAR
      if(fn>0.)rgb=mix(rgb,fs/fn,clamp(fn/33.*1.6,0.,1.));
      #endif
      gl_FragColor=vec4(rgb+g/32.*glow*4.,1.);gl_FragDepth=texture2D(d,v).r;
      #include <colorspace_fragment>
    }`})
  const flat = new T.Scene(), front = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); flat.add(new T.Mesh(new T.PlaneGeometry(2, 2), lens))
  const skins = new Set(); for (const p of people) p.traverse(o => { o.layers.enable(1); if (o.material) skins.add(o.material) })
  scene.traverse(o => { if (o.isLight) o.layers.enable(1) })
  return () => {
    for (const m of skins) { m.colorWrite = false; m.depthWrite = false }   // 先不畫人，只讓他投影
    renderer.setRenderTarget(shot); renderer.clear(); renderer.render(scene, camera)
    renderer.setRenderTarget(null); renderer.clear(); renderer.render(flat, front)
    if (!people.length) return
    for (const m of skins) { m.colorWrite = true; m.depthWrite = true }
    const back = scene.background, auto = renderer.autoClear, shade = renderer.shadowMap.autoUpdate, mask = camera.layers.mask
    scene.background = null; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; camera.layers.set(1)
    renderer.render(scene, camera)
    scene.background = back; renderer.autoClear = auto; renderer.shadowMap.autoUpdate = shade; camera.layers.mask = mask
  }
}
