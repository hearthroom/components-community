// The caller owns the renderer, scene, URL resolver and cancellation signal.
export async function addModel({ THREE, renderer, scene, url, decoderURL, loadModel }, signal) {
  const env = {
    THREE,
    renderer,
    url,
    active: () => !signal.aborted,
    decoderURL,
  };
  const model = await loadModel(env, 'art/scene.glb', signal);
  if (signal.aborted) {
    model.dispose();
    throw signal.reason;
  }
  scene.add(model.root);
  return model;
}
