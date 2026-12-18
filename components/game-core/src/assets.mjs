import { clone } from './state.mjs';
import relayErrors from '../../../contracts/relay-errors.json' with { type: 'json' };

const knownErrors = new Set(Object.keys(relayErrors));
const TIMEOUT = 8000;

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    const timer = setTimeout(() => finish(new Error('Asset timed out')), TIMEOUT);
    function finish(error) {
      clearTimeout(timer);
      image.removeEventListener('load', loaded);
      image.removeEventListener('error', failed);
      if (error) {
        image.removeAttribute('src');
        reject(error);
      } else {
        resolve();
      }
    }
    const loaded = () => finish();
    const failed = () => finish(new Error('Asset could not load'));
    image.addEventListener('load', loaded, { once: true });
    image.addEventListener('error', failed, { once: true });
    image.crossOrigin = 'anonymous';
    image.src = url;
  });
}

export function assetApi(input, emit) {
  const manifest = clone(input ?? { version: 1, assets: {} });
  if (manifest.version !== 1 || !manifest.assets || Array.isArray(manifest.assets) || typeof manifest.assets !== 'object') {
    throw new TypeError('Invalid asset manifest');
  }
  let forceRelay = false;
  const loaded = new Map();

  function entry(key) {
    return Object.hasOwn(manifest.assets, key) ? manifest.assets[key] : null;
  }

  function url(key) {
    const found = entry(key);
    if (!found?.url) throw new Error('Asset URL is missing');
    if (found.url.startsWith('/gh/')) {
      const origin = globalThis.location?.origin;
      if (!origin || origin === 'null') throw new Error('Asset relay requires a sandbox origin');
      const resolved = new URL(found.url, origin);
      if (resolved.origin !== origin || !resolved.pathname.startsWith('/gh/')) throw new Error('Invalid relay URL');
      if (forceRelay) resolved.searchParams.set('relay', '1');
      return resolved.href;
    }
    const resolved = new URL(found.url);
    if (resolved.protocol !== 'https:' || resolved.username || resolved.password) throw new Error('Invalid library URL');
    return resolved.href;
  }

  async function requestAsset(address) {
    const response = await fetch(address, {
      credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) {
      const code = response.headers.get('X-HR-Relay-Error');
      await response.body?.cancel();
      throw new Error(knownErrors.has(code) ? code : 'asset_load_failed');
    }
    return response;
  }

  async function fetchAsset(address) {
    const response = await requestAsset(address);
    // Consume the body so a response interrupted after headers still fails.
    for await (const _chunk of response.body ?? []) { /* warm the browser cache */ }
  }

  async function preloadEntry(key, found) {
    const address = url(key);
    // The relay already proxies fetch requests regardless of region.
    if (found.kind === 'audio') return (await requestAsset(address)).arrayBuffer();
    if (found.kind !== 'image' || typeof Image !== 'function') return fetchAsset(address);
    try {
      await loadImage(address);
    } catch (firstError) {
      if (!found.url.startsWith('/gh/')) throw firstError;
      if (!forceRelay) emit('asset:fallback', { key });
      forceRelay = true;
      const proxied = url(key);
      try {
        await loadImage(proxied);
      } catch {
        await fetchAsset(proxied);
        throw new Error('asset_decode_failed');
      }
    }
  }

  function preloadKey(key, found) {
    if (!loaded.has(key)) {
      const task = preloadEntry(key, found).catch((error) => {
        if (loaded.get(key) === task) {
          loaded.delete(key);
          emit('asset:missing', { key, code: error.message });
        }
        throw error;
      });
      loaded.set(key, task);
    }
    return loaded.get(key);
  }

  async function preload(group) {
    const members = Object.entries(manifest.assets).filter(([, value]) => value.group === group);
    await Promise.all(members.map(([key, found]) => preloadKey(key, found)));
  }

  async function audioBytes(key) {
    const found = entry(key);
    if (found?.kind !== 'audio') throw new Error('Expected an audio asset');
    const bytes = await preloadKey(key, found);
    // Web Audio detaches the buffer passed to decodeAudioData.
    return bytes.slice(0);
  }

  function releaseAudio(key) {
    if (entry(key)?.kind === 'audio') loaded.delete(key);
  }

  return { url, preload, audioBytes, releaseAudio, manifest: () => clone(manifest) };
}
