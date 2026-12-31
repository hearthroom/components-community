import {test} from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
import {FXAAPass} from 'three/addons/postprocessing/FXAAPass.js'
import {install} from '../examples/only.mjs'

function setup(t,width=200,height=100){
  const size=new THREE.Vector2(width,height)
  const renderer={
    getPixelRatio:()=>2,
    getSize:v=>v.copy(size).multiplyScalar(.5),
    getDrawingBufferSize:v=>v.copy(size),
  }
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera()
  const frames=[]
  // Run the actual composer and passes up to the GPU boundary.
  t.mock.method(EffectComposer.prototype,'render',function(){frames.push(this)})
  const view=install({renderer,scene,camera})
  t.after(()=>view.dispose())
  return {view,frames,size}
}

test('the example outputs display colour before FXAA and does not double the pixel ratio',t=>{
  const {view,frames,size}=setup(t)
  view.draw(16)
  const c=frames[0]
  assert.deepEqual(c.passes.map(p=>p.constructor),[RenderPass,OutputPass,FXAAPass])
  assert.equal(c.renderTarget1.width,200)
  size.set(305,125)
  view.draw(16)
  assert.equal(c.renderTarget1.width,305)
  assert.deepEqual(c.passes[2].material.uniforms.resolution.value.toArray(),[1/305,1/125])
})

test('zero-sized containers can be mounted, hidden and shown again',t=>{
  const {view,frames,size}=setup(t,0,0)
  view.draw(16)
  assert.equal(frames.length,0)
  size.set(200,100)
  view.draw(16)
  size.set(0,100)
  view.draw(16)
  assert.equal(frames.length,1)
  size.set(100,100)
  view.draw(16)
  assert.equal(frames.length,2)
})

test('scene changes discard slow history, retain the current tier and allow an explicit reset',t=>{
  const {view,frames}=setup(t)
  const slow=n=>{for(let i=0;i<n;i++) view.draw(55)}
  slow(104)
  const next=new THREE.Scene(), camera=new THREE.PerspectiveCamera()
  view.setScene(next,camera)
  slow(1)
  const [render,,fxaa]=frames.at(-1).passes
  assert.equal(render.scene,next)
  assert.equal(render.camera,camera)
  assert.equal(fxaa.enabled,true)
  slow(104)
  assert.equal(fxaa.enabled,false)
  view.setScene(new THREE.Scene(),camera)
  view.draw(16)
  assert.equal(fxaa.enabled,false)
  view.draw(16,{smooth:true})
  assert.equal(fxaa.enabled,true)
  view.reset()
  view.draw(16)
  assert.equal(fxaa.enabled,true)
})
