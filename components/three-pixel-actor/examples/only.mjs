// Add one sprite to an existing world. Keep using the world's depth buffer.
export function addActor({ THREE, scene, camera, renderer, texture, createPixelActor }) {
  const actor = createPixelActor(THREE, { texture, frame: [16, 16], walk: [0, 1], fps: 8 });
  scene.add(actor.mesh);
  const size = new THREE.Vector2();
  return {
    update(position, seconds) {
      camera.updateMatrixWorld();
      actor.update(position, camera, renderer.getDrawingBufferSize(size), seconds);
    },
    dispose: actor.dispose,
  };
}
