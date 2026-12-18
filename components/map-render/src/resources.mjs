// Loads a JSON map resource through the platform asset interface.
// Two checks bind the download to the caller's game definition:
//   1. the source entry must declare the same identity {id, sha256} the game asks for;
//   2. the downloaded bytes must match the entry's byte size limit and SHA-256.
// Concurrent calls for the same entry share one download; a failed download
// is evicted so a later call can retry.

const cache = new WeakMap();
const HASH = /^[a-f0-9]{64}$/;

/** True when two identities name the same map id and identity hash. */
export const same = (a, b) => a?.id === b?.id && a?.sha256 === b?.sha256;

function failure(code, message) {
  const error = Error(message);
  error.code = code;
  return error;
}
const mismatch = () => failure('MAP_MISMATCH', 'map resource does not match the requested identity');

/**
 * @param {{id: string, sha256: string} | null | undefined} identity
 *   map identity required by the caller's game definition; null means no map.
 * @param {{
 *   sources: Record<string, {key: string, sha256: string, identity: {id: string, sha256: string}}>,
 *   assetUrl: (key: string) => string,
 *   validate?: (data: unknown, identity: {id: string, sha256: string}) => boolean,
 *   fetch?: typeof fetch,
 *   isCurrent?: () => boolean,
 *   yieldTask?: () => Promise<void>,
 *   crypto?: Crypto,
 *   maxBytes?: number,
 * }} options
 *   sources maps identity ids to asset entries; entry.sha256 is the hash of the
 *   exact bytes. validate checks the parsed content against the caller's own
 *   contract (for example, that it carries the identity and every expected region).
 */
export async function ensure(identity, { sources, assetUrl, validate = () => true, fetch: download = globalThis.fetch,
  isCurrent = () => true, yieldTask = () => Promise.resolve(), crypto = globalThis.crypto, maxBytes = 1048576 } = {}) {
  if (!identity) return null;
  const entry = sources?.[identity.id];
  if (!entry || !same(identity, entry.identity) || !HASH.test(entry.sha256) || typeof entry.key !== 'string' || !entry.key ||
    typeof assetUrl !== 'function') throw mismatch();
  let pending = cache.get(entry);
  if (!pending) {
    pending = (async () => {
      const url = assetUrl(entry.key);
      if (typeof url !== 'string' || !url) throw mismatch();
      const response = await download(url, { credentials: 'omit', redirect: 'error' });
      if (!response.ok) throw failure('MAP_NETWORK', 'map resource download failed: ' + response.status);
      const raw = await response.arrayBuffer();
      if (raw.byteLength > maxBytes) throw mismatch();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)), (n) => n.toString(16).padStart(2, '0')).join('');
      if (hash !== entry.sha256) throw mismatch();
      await yieldTask();
      const data = JSON.parse(new TextDecoder().decode(raw));
      if (!validate(data, identity)) throw mismatch();
      return data;
    })();
    cache.set(entry, pending);
    pending.catch(() => { if (cache.get(entry) === pending) cache.delete(entry); });
  }
  const data = await pending;
  if (!isCurrent()) throw failure('MAP_STALE', 'map request is no longer current');
  return data;
}
