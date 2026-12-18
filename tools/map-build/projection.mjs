// Offline topology projection: simplify, optional crop, project, quantize.
// The caller chooses the projection, crop and id field. The libraries are
// passed in (see loadLibraries) so this module has no install-time imports:
//   mapshaper (MPL-2.0), topojson-client (ISC), d3-geo (ISC).
import { geometryContains } from './geometry.mjs';

const KEEP_FIELD = 'map_build_keep';

export async function loadLibraries() {
  const [mapshaper, topojson, d3] = await Promise.all([import('mapshaper'), import('topojson-client'), import('d3-geo')]);
  return { mapshaper: mapshaper.default ?? mapshaper, feature: topojson.feature, geoPath: d3.geoPath };
}

// Validate everything that is interpolated into a mapshaper command.
function commandOptions({ proj, clip = null, simplify = 0.018, quantization = 30000, idField = 'id' }) {
  const tokens = typeof proj === 'string' ? proj.trim().split(/\s+/) : [];
  if (!tokens.length || !tokens.every((t) => /^\+[a-z_][a-z0-9_]*(=[A-Za-z0-9_.,+-]+)?$/.test(t)) || !/^\+proj=/.test(tokens[0])) {
    throw Error('projection must be a proj4 string such as "+proj=eqearth"');
  }
  if (clip !== null && !(Array.isArray(clip) && clip.length === 4 && clip.every(Number.isFinite) &&
      clip[0] < clip[2] && clip[1] < clip[3])) throw Error('clip must be [west, south, east, north] or null');
  if (!(Number.isFinite(simplify) && simplify > 0 && simplify <= 1)) throw Error('simplify must be a fraction in (0, 1]');
  if (!(Number.isInteger(quantization) && quantization >= 2 && quantization <= 1e8)) throw Error('quantization must be an integer');
  if (typeof idField !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(idField)) throw Error('idField must be an identifier');
  return {
    proj: tokens.join(' '), idField, quantization, simplify,
    percent: String(+(simplify * 100).toFixed(6)),
    clip: clip ? '-clip bbox=' + clip.join(',') : '',
  };
}

export async function projectTopology(topologyJSON, { mapshaper, ...options }) {
  const o = commandOptions(options);
  const command = `-i topology.json -simplify ${o.percent}% weighted keep-shapes ${o.clip} -proj ${o.proj} -o projected.json format=topojson quantization=${o.quantization}`;
  const output = await mapshaper.applyCommands(command, { 'topology.json': topologyJSON });
  return output['projected.json'];
}

// Like projectTopology, and guarantees every input region survives. keep-shapes
// protects only one ring per feature, so:
// - anchors [{ region, point: [x, y], label? }] mark components (e.g. small
//   islands) that must keep their outline; each point must hit exactly one
//   component of its region before and after projection;
// - a region that collapses to zero area is re-run unsimplified.
// Variable simplification takes the smaller threshold on shared arcs, so a
// protected component also keeps the neighbour's matching edge.
export async function projectProtected(topologyJSON, { mapshaper, feature, geoPath, anchors = [], ...options }) {
  const o = commandOptions(options);
  const id = (g) => g.properties?.[o.idField];
  const source = JSON.parse(topologyJSON), sourceObject = Object.values(source.objects)[0];
  if (sourceObject.geometries.some((g) => g.properties && Object.hasOwn(g.properties, KEEP_FIELD))) {
    throw Error(`input already uses the reserved property ${KEEP_FIELD}`);
  }
  const expected = sourceObject.geometries.map(id);
  const sourceFeatures = feature(source, sourceObject).features, protectedParts = new Set();
  const name = (anchor, i) => anchor.label ?? `anchor ${i}`;
  anchors.forEach((anchor, i) => {
    const row = sourceFeatures.find((f) => id(f) === anchor.region);
    if (!row) throw Error(`protected component has unknown region: ${anchor.region}`);
    const parts = row.geometry.type === 'Polygon' ? [row.geometry.coordinates] : row.geometry.coordinates;
    const found = parts.map((coordinates, k) => geometryContains({ type: 'Polygon', coordinates }, anchor.point) ? k : -1).filter((k) => k >= 0);
    if (found.length !== 1) throw Error(`protected anchor must hit one source component: ${name(anchor, i)}`);
    protectedParts.add(anchor.region + ':' + found[0]);
  });
  const protectedProjection = async (repaired) => {
    const t = JSON.parse(topologyJSON), object = Object.values(t.objects)[0];
    const targeted = new Set([...anchors.map((a) => a.region), ...repaired]);
    object.geometries = object.geometries.flatMap((g) => {
      const regionId = id(g);
      if (!targeted.has(regionId)) return [{ ...g, properties: { ...g.properties, [KEEP_FIELD]: false } }];
      const parts = g.type === 'MultiPolygon' ? g.arcs : [g.arcs];
      return parts.map((arcs, k) => ({ ...g, type: 'Polygon', arcs,
        properties: { ...g.properties, [KEEP_FIELD]: repaired.includes(regionId) || protectedParts.has(regionId + ':' + k) } }));
    });
    const command = `-i input.json -simplify variable percentage="${KEEP_FIELD} ? 1 : ${o.simplify}" weighted keep-shapes -dissolve ${o.idField} ${o.clip} -proj ${o.proj} -o projected.json format=topojson quantization=${o.quantization}`;
    const output = await mapshaper.applyCommands(command, { 'input.json': JSON.stringify(t) });
    return output['projected.json'];
  };
  let json = anchors.length ? await protectedProjection([]) : await projectTopology(topologyJSON, { mapshaper, ...options });
  const collapsed = (value) => {
    const t = JSON.parse(value), rows = feature(t, Object.values(t.objects)[0]).features, path = geoPath(null);
    return expected.filter((regionId) => !rows.some((f) => id(f) === regionId && f.geometry && path.area(f) > 0));
  };
  const repaired = collapsed(json);
  if (repaired.length) json = await protectedProjection(repaired);
  const missing = collapsed(json);
  if (missing.length) throw Error(`projection lost regions: ${missing.join(', ')}`);
  if (anchors.length) {
    const points = { type: 'FeatureCollection', features: anchors.map((a, i) => ({ type: 'Feature', properties: { i }, geometry: { type: 'Point', coordinates: a.point } })) };
    const pointOutput = await mapshaper.applyCommands(`-i points.json -proj ${o.proj} -o out.json format=geojson geojson-type=FeatureCollection`, { 'points.json': JSON.stringify(points) });
    const projectedPoints = JSON.parse(pointOutput['out.json']).features, t = JSON.parse(json), rows = feature(t, Object.values(t.objects)[0]).features;
    for (const p of projectedPoints) {
      const anchor = anchors[p.properties.i], hits = rows.filter((f) => geometryContains(f.geometry, p.geometry.coordinates)).map(id);
      if (hits.length !== 1 || hits[0] !== anchor.region) throw Error(`projected anchor changed region: ${name(anchor, p.properties.i)} -> ${hits.join(',')}`);
    }
  }
  return { json, repaired, preservedComponents: [...protectedParts].sort() };
}
