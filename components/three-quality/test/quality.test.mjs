import {test} from 'node:test'
import assert from 'node:assert/strict'
import {FXAAPass} from 'three/addons/postprocessing/FXAAPass.js'
import {createPace,createSampling,createQuality,createFXAA} from '../dist/index.mjs'

test('authors own the fields, local overrides survive automatic steps and can be released',()=>{
  const q=createQuality({full:{light:true,fog:3},fast:{light:false,fog:1}})
  assert.deepEqual(q('full',{light:false}),{light:false,fog:3})
  assert.deepEqual(q('fast',{fog:0,other:3}),{light:false,fog:0})
  assert.equal(q('fast').fog,1)
  assert.throws(()=>q('tiny'))
})
test('a new scene and background stalls restart warmup, manual reset clears sticky slow tiers',()=>{
  const pace=createPace({steps:2,warmup:1,frames:3,slow:40})
  for(const n of [60,45,45,300,60,20,46,22,45,12])assert.equal(pace.frame(n),false)
  assert.equal(pace.frame(45),true)
  pace.rest()
  assert.equal(pace.level,1)
  pace.reset()
  assert.equal(pace.level,0)
  assert.throws(()=>createPace({frames:0}))
})
test('MSAA pairs colour with depth and will not silently exceed the requested cost',()=>{
  const gl={RGBA8:1,DEPTH_COMPONENT24:2,getInternalformatParameter:(_,f)=>f===1?[4,2]:[4]}
  const sample=createSampling({budget:32*100})
  assert.equal(sample(gl,10,10,2),0)
  assert.equal(sample(gl,10,10,2,true),4)
  assert.equal(sample(gl,10,10,0,true),0)
  assert.equal(sample(gl,11,10,4),0)
  assert.equal(sample(null,10,10,4),0)
})
test('the real Three FXAA pass uses drawing-buffer pixels after resizing',()=>{
  const pass=createFXAA(FXAAPass,800,400)
  assert.deepEqual(pass.material.uniforms.resolution.value.toArray(),[1/800,1/400])
  pass.setSize(400,300)
  assert.equal(pass.material.uniforms.resolution.value.y,1/300)
  pass.dispose()
})

test('a lost WebGL context cannot poison the first query or reuse an earlier sample count',()=>{
  let lost=true, counts=[4,2], queries=0
  const gl={isContextLost:()=>lost,getInternalformatParameter(){ queries++; return lost?null:counts }}
  const sample=createSampling()
  assert.equal(sample(gl,100,100,4),0)
  lost=false
  assert.equal(sample(gl,100,100,4),4)
  assert.equal(queries,2)
  lost=true
  assert.equal(sample(gl,100,100,4),0)
  lost=false
  counts=[2]
  assert.equal(sample(gl,100,100,4),2)
  assert.equal(queries,4)
})

test('loss between depth and colour queries discards the incomplete capability pair',()=>{
  let lost=false, interrupt=true
  const gl={isContextLost:()=>lost,getInternalformatParameter(){
    if(interrupt){interrupt=false; lost=true; return null}
    return [4]
  }}
  const sample=createSampling()
  assert.equal(sample(gl,100,100,4),0)
  lost=false
  assert.equal(sample(gl,100,100,4),4)
})

test('null stored overrides follow the preset',()=>{
  const resolve=createQuality({default:{light:true}})
  assert.deepEqual(resolve('default',null),{light:true})
})
