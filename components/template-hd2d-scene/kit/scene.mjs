// Return the scene and the camera for one view. Everything in this file is yours to change.
export function build(T, view, {w, h, renderer}) {
  const scene = new T.Scene(), camera = new T.PerspectiveCamera(40, w / h, .1, 300)
  scene.add(new T.Mesh(new T.BoxGeometry(.4, 1, .3), new T.MeshBasicMaterial({color: 0xcc5533})))
  camera.position.set(0, 3, 8); camera.lookAt(0, .5, 0)
  return {scene, camera}
}
