# World map of 1850

Ready-made data and drawing on top of community/map-render, which installs with it.
Pass on what start() receives; the files are found by themselves:

    const { createWorldMap } = await use('world-map-1850');
    const map = await createWorldMap({ canvas, manifest, url, use, sdk,
      owners: saved, onPick: (region, power) => region && choose(region.id) });

- createWorldMap is async. Give the canvas a CSS width and height, and
  touch-action: none so phones can drag.
- Use only IDs that exist. List them with map.regionIds() and map.powerIds(), or
  read data/names.en.json and data/powers-1850.json. Never invent one: setOwner
  throws RangeError and applies nothing from that call.
- setOwner(regions, power) changes land and redraws. Save map.changes(), and give
  it back as owners next time. Do not save the whole map.
- New factions go in powers: { id: { name, color, capital } } before land is given
  to them.
- region.land and region.sea are neighbours; use them for moves. The map has no
  turns, armies, economy or AI. Draw your own pieces in draw(view) and call
  map.render() when they change. view.hit(id, x, y) makes a piece tappable; its ID
  arrives in onPick's third argument as hits.
- fit('britain') frames the whole empire. To show the homeland, pass region IDs.
- Hatching means no single state ruled the land directly. It is one rule for the
  whole world; do not remove it for single places, and do not present the map as
  exact or as a view on modern borders.
- For another year pass era with your own powers, owners and dependencies. Every
  region needs an owner. Region and city names stay as they are.
- Terrain is optional: map.map.getState().artwork.status becomes 'unavailable' when
  it cannot load, and everything else still works.
- Call map.destroy() when the view goes away, and before making a second map on the
  same canvas.
