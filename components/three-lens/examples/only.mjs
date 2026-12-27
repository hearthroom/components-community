// Call render(focusDistance) in place of renderer.render(scene, camera).
// The same camera draws the source and resolves the depth. Bloom stays off.
export function addFocus({ THREE, scene, camera, renderer, createLens }) {
  const screen = new THREE.Scene();
  const lens = createLens(THREE);
  screen.add(lens.mesh);
  const size = new THREE.Vector2();
  const target = new THREE.WebGLRenderTarget(1, 1, { depthTexture: new THREE.DepthTexture(1, 1) });
  return {
    render(focus) {
      renderer.getDrawingBufferSize(size);
      target.setSize(size.x, size.y);
      const previous = renderer.getRenderTarget();
      const face = renderer.getActiveCubeFace(),
        level = renderer.getActiveMipmapLevel();
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      } finally {
        renderer.setRenderTarget(previous, face, level);
      }
      lens.setSize(size.x, size.y);
      lens.render(renderer, { color: target.texture, depth: target.depthTexture, camera, focus });
      renderer.render(screen, camera);
    },
    dispose() {
      lens.dispose();
      target.dispose();
    },
  };
}
