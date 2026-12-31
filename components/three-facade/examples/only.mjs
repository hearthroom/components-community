// Call from create(ctx). Keep loading, map rules and the render loop in the card.
export async function addShop(ctx, createFacade) {
  const [wall, door, roof, mask] = await Promise.all(
    ['wall', 'door', 'roof', 'mask'].map(key => ctx.texture(key))
  )
  if (!ctx.active()) return
  const shop = createFacade(ctx.THREE, {
    canvas: [64, 64], p: 16, anchor: [32, 64],
    layers: [
      { id: 'wall', map: 'wall', light: { id: 'room', mask: 'mask' } },
      { id: 'door', parent: 'wall', map: 'door', rect: [24, 32, 40, 64],
        z: .02, closed: 'entry', hit: 'leaf' },
      { id: 'roof', map: 'roof', z: .2, cut: 'roof', hit: 'roof',
        slope: { front: 3, back: 4, depth: 2 } }
    ],
    sockets: [{ id: 'entry', at: [32, 64] }],
    hits: [{ id: 'entry', rect: [24, 32, 40, 64] }]
  }, { wall, door, roof, mask })
  ctx.scene.add(shop.root)
  let wasCut = false
  return {
    shop,
    update(eye, foot, head, isOpen, brightness) {
      shop.root.updateWorldMatrix(true, true)
      wasCut = shop.occluders[0].blocked(eye, foot, head, wasCut)
      shop.apply({ open: { entry: isOpen }, lights: { room: brightness }, cut: { roof: wasCut } })
    },
    dispose: shop.dispose
  }
}
