// Bundle this module with the same local Three.js revision as the renderer.
// const view = install({renderer, scene, camera})
// In your frame loop call view.draw(elapsedMs, {smooth: true}) to pin FXAA,
// or view.draw(elapsedMs) for automatic quality. Resize the renderer as usual.
// Call view.setScene(nextScene, nextCamera) on transitions, view.reset() to
// try full quality again, and view.dispose() when the game closes.
import {Vector2} from 'three'
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js'
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js'
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js'
import {FXAAPass} from 'three/addons/postprocessing/FXAAPass.js'
import {createFXAA,createPace,createQuality} from '../dist/index.mjs'

export function install({renderer, scene, camera}) {
  const size = new Vector2()
  const render = new RenderPass(scene, camera)
  const pace = createPace({steps:2})
  const resolve = createQuality({normal:{smooth:true},fast:{smooth:false}})
  let composer, fxaa
  return {
    draw(elapsedMs, overrides) {
      const {x:width, y:height} = renderer.getDrawingBufferSize(size)
      if (!width || !height) {
        pace.rest()
        return
      }
      if (!composer) {
        composer = new EffectComposer(renderer)
        // Use physical pixels throughout. The renderer already applied its pixel ratio.
        composer.setPixelRatio(1)
        composer.setSize(width, height)
        fxaa = createFXAA(FXAAPass, width, height)
        composer.addPass(render)
        composer.addPass(new OutputPass())
        composer.addPass(fxaa)
      } else if (composer.readBuffer.width !== width || composer.readBuffer.height !== height) {
        composer.setSize(width, height)
      }
      pace.frame(elapsedMs)
      fxaa.enabled = resolve(pace.level ? 'fast' : 'normal', overrides).smooth
      composer.render()
    },
    setScene(nextScene, nextCamera) {
      render.scene = nextScene
      render.camera = nextCamera
      pace.rest()
    },
    reset() { pace.reset() },
    dispose() {
      if (!composer) return
      for (const pass of composer.passes) pass.dispose()
      composer.dispose()
      composer = undefined
    },
  }
}
