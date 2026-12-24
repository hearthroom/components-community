// Who holds what: names, ownership and neighbours. No drawing here.
export const LANGUAGES = ['zh-Hant', 'zh-Hans', 'en', 'ja', 'ko'];

/** Any BCP-47 tag to one of the five shipped languages; English when unknown. */
export function pickLanguage(tag) {
  const key = String(tag || '').toLowerCase();
  if (key.startsWith('zh')) return /hans|cn|sg|my/.test(key) ? 'zh-Hans' : 'zh-Hant';
  return ['ja', 'ko'].find((lang) => key.startsWith(lang)) ?? 'en';
}

// map: data/map.json. era: data/powers-<year>.json. names: { regions, cities }.
// owners: changes to apply to the era's starting owners. powers: additions or overrides.
export function createWorld({ map, era, names, language, owners, powers }) {
  const regions = new Map(map.regions.map((region) => [region.id, region]));
  const cities = new Map(map.cities.map((city) => [city.id, city]));
  const citiesOf = new Map(map.regions.map((region) => [region.id, []]));
  for (const city of map.cities) citiesOf.get(city.region).push(city.id);
  const start = era.owners, held = { ...start };
  const known = new Map(era.powers.map((power) => [power.id, power]));
  for (const [id, extra] of Object.entries(powers ?? {})) known.set(id, { kind: 'state', color: '#b8a78f', name: id, ...known.get(id), ...extra, id });
  let revision = 0;

  function setOwner(target, powerId) {
    const next = typeof target === 'object' && !Array.isArray(target) ? Object.entries(target)
      : (Array.isArray(target) ? target : [target]).map((id) => [id, powerId]);
    for (const [id, owner] of next) {
      if (!regions.has(id)) throw new RangeError(`world-map-1850: there is no region "${id}"`);
      if (owner !== null && !known.has(owner)) throw new RangeError(`world-map-1850: there is no power "${owner}"; add new ones with the powers option`);
    }
    for (const [id, owner] of next) held[id] = owner;
    revision++;
  }
  setOwner(owners ?? {});

  // Hatching follows one rule for the whole map: land that no single state ruled
  // directly. That is every group of peoples or polities, every power with an
  // overlord, and every region its owner held as a dependency at the start.
  function indirect(id) {
    const power = known.get(held[id]);
    return !!power && (power.kind === 'group' || !!power.relation || !!era.dependencies[id] && held[id] === start[id]);
  }
  // A dependency takes its overlord's colour; a tributary keeps its own.
  function colorOf(id) {
    const power = known.get(held[id]);
    return power && (power.relation === 'dependency' && known.get(power.suzerain) || power).color;
  }
  const text = (name) => typeof name === 'string' ? name : name?.[language] ?? name?.en ?? '';

  return {
    get revision() { return revision; },
    get language() { return language; },
    setNames(nextNames, nextLanguage) { names = nextNames; language = nextLanguage; revision++; },
    setOwner, indirect, colorOf,
    owner: (id) => held[id] ?? null,
    capitals: () => new Set([...known.values()].map((power) => power.capital).filter(Boolean)),
    changes: () => Object.fromEntries(Object.entries(held).filter(([id, owner]) => start[id] !== owner)),
    neighbors: (id, { sea = true } = {}) => [...(map.land[id] ?? []), ...(sea ? map.sea[id] ?? [] : [])],
    regionIds: () => [...regions.keys()],
    powerIds: () => [...known.keys()],
    region(id) {
      const region = regions.get(id);
      return region ? { id, name: names.regions[id], owner: held[id] ?? null, indirect: indirect(id), areaKm2: region.areaKm2,
        land: [...(map.land[id] ?? [])], sea: [...(map.sea[id] ?? [])], cities: [...citiesOf.get(id)] } : null;
    },
    power(id) {
      const power = known.get(id);
      return power ? { id, name: text(power.name), color: power.color, kind: power.kind, relation: power.relation ?? null,
        suzerain: power.suzerain ?? null, capital: power.capital ?? null, regions: Object.keys(held).filter((region) => held[region] === id) } : null;
    },
    city(id) {
      const city = cities.get(id);
      return city ? { id, name: names.cities[id], region: city.region, rank: city.rank, port: city.port } : null;
    },
  };
}
