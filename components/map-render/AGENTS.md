# Interactive region map

Load the bundle from the card's asset manifest and draw on your own canvas:

    const { createMap, regionLayer, createLOD } = await import(url('map-render'));
    const map = createMap({ canvas, data, lod: createLOD([{ enter: 2, leave: 1.6 }]),
      layers: [regionLayer({ fill: (r) => colourOf(r.id) })],
      onPick: (ids) => select(ids[0]) });

- Nothing is drawn but the background colour until you pass a colour layer such as
  regionLayer. Your card decides what each area means and its colour; call
  map.render() after state changes and map.destroy() when the view goes away.
- Region paths are parsed as absolute M and L commands with Z. Curves still paint,
  but picking, labels and borders follow the straight-line outline.
- data needs viewBox and regions [{ id, path, label? }]; add adjacency only when
  you pass boundaries: true.
- To load region JSON from an asset key, use ensureResource with its sha256; it
  refuses redirects, so give it a direct asset URL.
- Label helpers compute positions only; draw the text in your own layer. Wrap
  createTextMeasure for place(): measure: (size) => m(name, size).
- view.hit() markers are cleared on every redraw; register them inside draw(view).
- The first tap of a double tap also fires onPick.
- Painted artwork is optional and fails quietly: getState().artwork.status becomes
  'unavailable' and the vector map still draws.
