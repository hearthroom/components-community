// GeoJSON Polygon/MultiPolygon point test: inside an outer ring and outside its holes.
export function geometryContains(geometry, [x, y]) {
  if (!geometry) return false;
  const inside = (ring) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  };
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates]
    : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
  return polygons.some((p) => p.length && inside(p[0]) && !p.slice(1).some(inside));
}
