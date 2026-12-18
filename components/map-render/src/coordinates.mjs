// Longitude/latitude <-> display-point transform.
// The caller injects the projection engine (the `mproj` package, the same
// engine mapshaper uses) and the metadata recorded when the map was built.
// Only the recorded affine is applied here: no re-fitting, cropping or masking.

/**
 * @param {{proj4: string, scale: number, translate: [number, number], flipY: true}} metadata
 * @param {{proj: {pj_init(def: string): unknown, pj_transform_point(src: unknown, dst: unknown, xy: number[]): void}}} engine
 *   pj_transform_point must transform `xy` in place.
 */
export function createCoordinateTransform(metadata, { proj } = {}) {
  const { proj4, scale, translate, flipY } = metadata || {};
  if (
    typeof proj4 !== 'string' ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    !Array.isArray(translate) ||
    translate.length !== 2 ||
    !translate.every(Number.isFinite) ||
    flipY !== true
  )
    throw Error('invalid projection metadata');
  if (!proj || typeof proj.pj_init !== 'function' || typeof proj.pj_transform_point !== 'function') throw Error('missing projection engine');
  const geographic = proj.pj_init('+proj=longlat +datum=WGS84'),
    projected = proj.pj_init(proj4);
  const point = (xy) => {
    if (!Array.isArray(xy) || xy.length !== 2 || !xy.every(Number.isFinite)) throw Error('invalid coordinate');
    return [...xy];
  };
  return {
    project(lonLat) {
      const xy = point(lonLat);
      if (Math.abs(xy[0]) > 180 || Math.abs(xy[1]) > 90) throw Error('invalid geographic coordinate');
      proj.pj_transform_point(geographic, projected, xy);
      return [xy[0] * scale + translate[0], -xy[1] * scale + translate[1]];
    },
    unproject(world) {
      const [x, y] = point(world),
        xy = [(x - translate[0]) / scale, (translate[1] - y) / scale];
      proj.pj_transform_point(projected, geographic, xy);
      return xy;
    },
  };
}
