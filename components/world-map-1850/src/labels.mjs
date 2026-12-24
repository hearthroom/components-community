// Where names go. The result depends on the zoom, not on where the map is
// dragged to, so it is worked out once per zoom level and names never jump.
const POWER_SIZES = [22, 18, 15, 12.5, 11];
const KM2_PER_UNIT = 1115; // one square map unit at the equator

// Neighbouring regions of one power, joined over land.
export function clusters(world) {
  const seen = new Set(), found = [];
  for (const first of world.regionIds()) {
    const power = world.owner(first);
    if (!power || seen.has(first)) continue;
    const ids = [first];
    seen.add(first);
    for (const id of ids) for (const next of world.neighbors(id, { sea: false })) {
      if (!seen.has(next) && world.owner(next) === power) { seen.add(next); ids.push(next); }
    }
    found.push({ power, ids });
  }
  return found;
}

// Two lines when a name has a space to break at, keeping them close in length.
function twoLines(name) {
  const words = name.split(' ');
  if (words.length < 2) return null;
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')], longest = Math.max(...lines.map((line) => line.length));
    if (!best || longest < best.longest) best = { lines, longest };
  }
  return best.lines;
}

// Where to try a name: its own spot first, then nearby, a line or a third of its width at a time.
const NUDGES = [0, -1, 1, -2, 2, -3, 3, -4, 4].flatMap((down) => [0, -1, 1].map((across) => [across, down]))
  .sort((a, b) => Math.hypot(a[0] * 2, a[1]) - Math.hypot(b[0] * 2, b[1]));

// regions: [{ id, path, label, areaKm2 }]. boxes: { id: { x, y, right, bottom } } in map units.
// cities: [{ id, region, x, y, rank }] already limited to the ones on show, most important first.
// contains(region, x, y) in map units. width(text, size, kind) -> CSS px. show: { powers, regions, cities, small }.
// Returns [{ kind, id, lines, size, x, y, dx }] with x, y in map units.
export function placeNames({ world, regions, boxes, cities, scale, contains, width, show }) {
  const byId = new Map(regions.map((region) => [region.id, region]));
  const placed = [], taken = [];
  const free = (box) => !taken.some((t) => box.x < t.right && box.right > t.x && box.y < t.bottom && box.bottom > t.y);
  const across = (lines, size, kind) => Math.max(...lines.map((line) => width(line, size, kind)));
  // dx 0 centres the name on the point; otherwise it starts that many pixels to the side.
  const place = (kind, id, lines, size, [x, y], dx = 0) => {
    const w = across(lines, size, kind), h = size * 1.15 * lines.length;
    const left = dx ? x * scale + dx : x * scale - w / 2, top = y * scale - h / 2;
    const box = { x: left - 2, y: top - 1, right: left + w + 2, bottom: top + h + 1 };
    if (!free(box)) return false;
    taken.push(box);
    placed.push({ kind, id, lines, size, x, y, dx });
    return true;
  };
  const within = (members, x, y) => members.some((region) => {
    const box = boxes[region.id];
    return x >= box.x && x <= box.right && y >= box.y && y <= box.bottom && contains(region, x, y);
  });
  const placeInside = (kind, id, lines, size, members, spots) => {
    const stepX = across(lines, size, kind) / 3 / scale, stepY = size * 1.15 / scale;
    return spots.some(([x, y]) => NUDGES.some(([right, down]) => {
      const at = [x + right * stepX, y + down * stepY];
      return (!right && !down || within(members, ...at)) && place(kind, id, lines, size, at);
    }));
  };

  // Cities reserve their dots first, so no name covers one.
  if (show.cities) for (const city of cities) taken.push({ x: city.x * scale - 3, y: city.y * scale - 3, right: city.x * scale + 3, bottom: city.y * scale + 3 });

  const named = new Set();
  if (show.powers) {
    const groups = clusters(world).map((cluster) => {
      const members = cluster.ids.map((id) => byId.get(id)), area = members.reduce((sum, region) => sum + region.areaKm2, 0);
      const center = [0, 1].map((axis) => members.reduce((sum, region) => sum + region.label[axis] * region.areaKm2, 0) / area);
      const away = (region) => Math.hypot(region.label[0] - center[0], region.label[1] - center[1]);
      const box = members.map((region) => boxes[region.id]).reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }));
      return { ...cluster, members, spots: [...members].sort((a, b) => away(a) - away(b)).slice(0, 4).map((region) => region.label),
        land: area / KM2_PER_UNIT * scale * scale, w: (box.right - box.x) * scale, h: (box.bottom - box.y) * scale };
    }).sort((a, b) => b.land - a.land);
    const seen = new Set(), left = [];
    for (const { power, ids, members, spots, land, w, h } of groups) {
      const name = world.power(power).name, split = twoLines(name);
      const done = POWER_SIZES.some((size) => [[name], ...(split ? [split] : [])].some((lines) => {
        // Scattered islands span a wide box but have little land to write on.
        const wide = across(lines, size, 'power'), high = size * 1.15 * lines.length;
        return wide <= w * 0.9 && high <= h * 0.8 && wide * high <= land * 2 && placeInside('power', power, lines, size, members, spots);
      }));
      if (done) { seen.add(power); if (ids.length === 1) named.add(ids[0]); } else left.push({ power, name, ids, spots });
    }
    // A country too small to write on gets its name beside it, once.
    if (show.small) for (const { power, name, ids, spots } of left) {
      if (seen.has(power)) continue;
      const w = width(name, 11, 'power');
      if ([9, -9 - w].some((dx) => place('power', power, [name], 11, spots[0], dx))) { seen.add(power); if (ids.length === 1) named.add(ids[0]); }
    }
  }
  const capitals = world.capitals();
  const nameCities = (list) => {
    if (show.cities) for (const city of list) {
      const name = world.city(city.id).name;
      if (!place('city', city.id, [name], 11, [city.x, city.y], 6)) place('city', city.id, [name], 11, [city.x, city.y], -6 - width(name, 11, 'city'));
    }
  };
  nameCities(cities.filter((city) => capitals.has(city.id)));
  if (show.regions) for (const region of [...regions].sort((a, b) => b.areaKm2 - a.areaKm2)) {
    const name = world.region(region.id).name, box = boxes[region.id], split = twoLines(name);
    if (named.has(region.id) || show.cities && cities.some((city) => city.region === region.id && world.city(city.id).name === name)) continue;
    for (const lines of [[name], ...(split ? [split] : [])]) {
      if (across(lines, 11, 'region') <= (box.right - box.x) * scale * 1.05 && placeInside('region', region.id, lines, 11, [region], [region.label])) break;
    }
  }
  nameCities(cities.filter((city) => !capitals.has(city.id)));
  return placed;
}
