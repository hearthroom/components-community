// 暗、透底、貼岸更暗，只有小片碎光。水不畫成像素。
// 幾何的 uv：x 橫過河面，0 和 1 是兩岸；y 順著水流，單位是格。width 是河幾格寬。fall 給 1 就畫成跌水，用在直立的面。splash 是水面上瀑布落下來的 y，那裡會起白沫。
export function water(T, time, {width = 3, fall = 0, splash = -99, deep = 0x0d2322, bed = 0x6a5b42, shade = 0x1d2b20} = {}) {
  const m = new T.ShaderMaterial({fog: true, uniforms: T.UniformsUtils.merge([T.UniformsLib.fog, {tm: {value: 0}, fall: {value: fall}, across: {value: width}, splash: {value: splash}, deep: {value: new T.Color(deep)}, bed: {value: new T.Color(bed)}, shade: {value: new T.Color(shade)}}]),
    vertexShader: `varying vec2 q;varying vec3 wp;
    #include <fog_pars_vertex>
    void main(){q=uv;vec4 w=modelMatrix*vec4(position,1.);wp=w.xyz;vec4 mvPosition=viewMatrix*w;gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
    }`,
    fragmentShader: `varying vec2 q;varying vec3 wp;uniform float tm,fall,across,splash;uniform vec3 deep,bed,shade;
    #include <fog_pars_fragment>
    float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
    float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
    void main(){
      float side=min(q.x,1.-q.x),shore=1.-smoothstep(.02,.2,side);
      vec2 p=vec2(q.x*across,q.y-tm*.45);
      float big=n(p*vec2(1.3,2.1)),mid=n(p*vec2(4.,9.)+big*1.5),fine=n(p*vec2(13.,29.)+mid);
      vec2 s=floor((wp.xz+.05*(mid-.5))*24.)/24.;
      vec3 stones=bed*(.45+.8*n(s*vec2(5.,7.)))*(.7+.5*n(s*19.));
      vec3 c=mix(mix(deep,stones,.12+.55*smoothstep(.34,.02,side)),shade,.35*smoothstep(.35,.7,big));
      c+=vec3(.12,.12,.08)*smoothstep(.66,.95,.5*mid+.3*big+.3*fine)*(1.-shore);
      c+=vec3(.9,.8,.55)*smoothstep(.87,.97,fine*.6+mid*.45)*smoothstep(.5,.75,big)*(1.-shore);
      c*=1.-.5*shore;
      // 跌水：粗細不一的幾股，中間有缺口看得到後面的石頭，越往下越碎。
      float lane=q.x*across,bend=.08*sin(q.y*3.+lane*2.);
      float rope=n(vec2((lane+bend)*2.3,q.y*.5-tm*1.1)),strand=n(vec2((lane+bend)*9.,q.y*1.1-tm*2.6)),bead=n(vec2(lane*24.,q.y*5.-tm*6.));
      float body=smoothstep(.28,.62,rope*.6+strand*.5);
      vec3 drop=mix(vec3(.035,.045,.04),vec3(.30,.33,.31)+.45*smoothstep(.55,.9,.5*strand+.5*bead),body);
      // 落點前後半格起白沫，往外散掉。
      float foam=smoothstep(.75,.05,abs(q.y-splash))*smoothstep(.35,.75,.5*fine+.5*mid+.25*(1.-abs(q.y-splash)));
      c=mix(c,vec3(.62,.66,.62),foam*.8);
      gl_FragColor=vec4(mix(c,drop,fall),1.);
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`})
  m.uniforms.tm = time
  return m
}
