// Offline artwork bundling: verify a reviewed source folder against its
// receipt, check the manifest against the map, then write every file under a
// content-hash name. The output manifest refers to files by asset key (the
// published file name) and is itself content-hash named.
//
// Source folder:
//   source-receipt.json  { formatVersion: 1, revision, files: { "<path>": "<sha256>" } }
//   manifest.json        { version: 1, revision, reference, bounds, tileCorePx, gutterPx,
//                          globalBases: [row], levels: [{ scale, gridSize, tiles: [row] }],
//                          hydro?: row, attribution?: path, sources?: path }
//   row: { path, bytes, sha256?, width?, height?, decodedRGBABytes?, ... }
import { readFile, writeFile, mkdir, realpath, rename, unlink, lstat } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const hash = (data) => createHash('sha256').update(data).digest('hex');
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// reference, viewBox: the map the artwork must match.
// layout: { bases: [{ kind }], scales: [n, ...] }. limits: { core, gutter }.
export async function buildArtBundle({ sourceRoot, destination, reference, viewBox, layout,
  limits = { core: 512, gutter: 2 }, prefix = 'map-art', maxFiles = 1000, maxFileBytes = 2_000_000, maxImageSide = 2048 }) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(prefix)) throw Error('prefix must be lowercase letters, digits and hyphens');
  const root = await realpath(sourceRoot);
  const receipt = JSON.parse(await readFile(resolve(root, 'source-receipt.json'), 'utf8'));
  if (receipt.formatVersion !== 1 || typeof receipt.revision !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(receipt.revision) ||
      !receipt.files || typeof receipt.files !== 'object' || Object.keys(receipt.files).length > maxFiles) {
    throw Error('invalid source receipt');
  }
  const read = async (path) => {
    if (typeof path !== 'string' || !/^[a-zA-Z0-9_./-]+$/.test(path) || path.split('/').includes('..') || path.startsWith('/')) {
      throw Error('invalid source path: ' + String(path));
    }
    const file = await realpath(resolve(root, path));
    if (!file.startsWith(root + sep)) throw Error('source path leaves the source folder: ' + path);
    const data = await readFile(file);
    if (data.length > maxFileBytes || !Object.hasOwn(receipt.files, path) || hash(data) !== receipt.files[path]) {
      throw Error('source file does not match the receipt: ' + path);
    }
    return data;
  };
  const original = await read('manifest.json'), manifest = JSON.parse(original.toString('utf8'));
  if (manifest.version !== 1 || manifest.revision !== receipt.revision ||
      !equal(manifest.reference, reference) || !equal(manifest.bounds, viewBox) ||
      manifest.tileCorePx !== limits.core || manifest.gutterPx !== limits.gutter ||
      !Array.isArray(manifest.globalBases) || manifest.globalBases.length !== layout.bases.length ||
      !layout.bases.every(({ kind }) => manifest.globalBases.some((row) => row?.kind === kind)) ||
      !Array.isArray(manifest.levels) || !equal(manifest.levels.map((x) => x.scale), layout.scales)) {
    throw Error('artwork manifest does not match the map or layout');
  }

  await mkdir(destination, { recursive: true });
  const directory = await lstat(destination);
  if (directory.isSymbolicLink() || !directory.isDirectory()) throw Error('destination is not a plain directory');
  const outputRoot = await realpath(destination);
  const write = async (name, data) => {
    const temp = resolve(outputRoot, '.' + prefix + '-' + randomUUID() + '.tmp');
    try {
      await writeFile(temp, data, { flag: 'wx' });
      // rename replaces a stale symlink itself instead of following it.
      await rename(temp, resolve(outputRoot, name));
    } finally { await unlink(temp).catch((error) => { if (error.code !== 'ENOENT') throw error; }); }
  };

  const names = new Set(), published = new Map();
  const publish = async (path) => {
    if (published.has(path)) return published.get(path);
    let data = await read(path), extension = extname(path);
    if (!['.webp', '.json', '.md'].includes(extension)) throw Error('unsupported artwork file type: ' + path);
    // Asset hosts take JSON but not Markdown: wrap text notes such as
    // attribution verbatim, with the source digest, in a JSON envelope.
    if (extension === '.md') {
      data = Buffer.from(JSON.stringify({ formatVersion: 1, contentType: 'text/markdown', sourceSHA256: hash(data), content: data.toString('utf8') }));
      extension = '.json';
    }
    const digest = hash(data);
    const name = prefix + '-file.' + digest.slice(0, 16) + extension;
    await write(name, data);
    names.add(name);
    const row = { key: name, sha256: digest, bytes: data.length };
    published.set(path, row);
    return row;
  };

  const rows = [...manifest.globalBases, ...manifest.levels.flatMap((level) => level.tiles || []), ...(manifest.hydro ? [manifest.hydro] : [])];
  if (rows.length > maxFiles) throw Error('too many artwork files');
  const waterPath = manifest.hydro?.path;
  for (const row of rows) {
    const item = await publish(row.path);
    if (row.bytes !== item.bytes || (row.sha256 !== undefined && row.sha256 !== item.sha256)) throw Error('artwork size or hash mismatch: ' + row.path);
    if (row.width !== undefined && (!Number.isInteger(row.width) || row.width < 1 || row.width > maxImageSide ||
        !Number.isInteger(row.height) || row.height < 1 || row.height > maxImageSide || row.decodedRGBABytes !== row.width * row.height * 4)) {
      throw Error('invalid decoded image size: ' + row.path);
    }
    delete row.path;
    Object.assign(row, item);
  }
  if (waterPath !== undefined) {
    const water = JSON.parse((await read(waterPath)).toString('utf8'));
    if (!equal(water.reference, reference)) throw Error('water layer projection does not match the map');
  }
  for (const field of ['attribution', 'sources']) {
    if (manifest[field] !== undefined) manifest[field] = (await publish(manifest[field])).key;
  }
  const data = JSON.stringify(manifest), sha256 = hash(data), name = prefix + '-manifest.' + sha256.slice(0, 16) + '.json';
  await write(name, data);
  names.add(name);
  return { name, sha256, bytes: Buffer.byteLength(data), reference: manifest.reference,
    sourceManifestSHA256: hash(original), assetNames: [...names], manifest };
}
