// Revision-pinned paginated reader for sdk.history.list with commit-boundary
// revalidation, cursor-loop rejection, bounded retry on HISTORY_STALE / HISTORY_LIMIT,
// and async scope fencing. Adapted from star-sugar production history readers.

import { computeChainHashes, digestIdentity } from './hash.mjs';

const VALID_ROLES = new Set(['user', 'ai']);
const VALID_KINDS = new Set(['opening', 'message']);
// Platform uses 'streaming'|'complete'|'partial'|'failed'; local preview synthetic SDK uses 'done'.
const VALID_STATES = new Set(['streaming', 'complete', 'partial', 'failed', 'done']);

function normalizeDecimal(value) {
  if (typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return null;
}

function makeErr(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

function validateAndNormalizeItems(items) {
  let prevOrder = null;
  const seenIds = new Set();
  const normalized = [];

  for (let i = 0; i < items.length; i++) {
    const row = items[i];
    if (!row || typeof row !== 'object') throw makeErr('HISTORY_INVALID');
    if (typeof row.id !== 'string' || !row.id || seenIds.has(row.id)) throw makeErr('HISTORY_INVALID');
    const order = normalizeDecimal(row.order);
    const contentVersion = normalizeDecimal(row.contentVersion);
    if (order === null || contentVersion === null) throw makeErr('HISTORY_INVALID');
    if (!VALID_ROLES.has(row.role) || !VALID_KINDS.has(row.kind) || !VALID_STATES.has(row.state)) {
      throw makeErr('HISTORY_INVALID');
    }
    if (typeof row.complete !== 'boolean') throw makeErr('HISTORY_INVALID');
    const orderBig = BigInt(order);
    if (prevOrder !== null && orderBig <= prevOrder) throw makeErr('HISTORY_INVALID');

    seenIds.add(row.id);
    prevOrder = orderBig;

    const normalizedState = row.state === 'done' ? 'complete' : row.state;
    normalized.push({
      id: row.id,
      order,
      role: row.role,
      kind: row.kind,
      state: normalizedState,
      complete: row.complete,
      contentVersion,
      replyTo: typeof row.replyTo === 'string' ? row.replyTo : null,
      content: typeof row.content === 'string' ? row.content : '',
      ...(row.toolCall !== undefined ? { toolCall: row.toolCall } : {}),
    });
  }

  return normalized;
}

/**
 * Determine if a normalized history item represents a complete, settled checkpoint.
 * Per platform contract: failed, partial, and streaming replies are never complete checkpoints.
 * @param {object} item
 * @returns {boolean}
 */
export function isCompleteItem(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.complete !== true) return false;
  return item.state === 'complete';
}

/**
 * Read the full conversation history pinned to one consistent revision.
 *
 * @param {{
 *   capabilities?: () => { available?: boolean },
 *   list: (opts: { limit?: number, content?: boolean, revision?: string, cursor?: string }) => Promise<any>
 * }} history
 * @param {{
 *   isCurrent?: () => boolean,
 *   limit?: number,
 *   maxPages?: number,
 *   maxItems?: number,
 *   maxRetries?: number,
 *   content?: boolean,
 *   revalidate?: boolean,
 * }} [options]
 * @returns {Promise<{
 *   ok: true,
 *   snapshot: {
 *     conversationKey: string,
 *     convHash: string,
 *     revision: string,
 *     items: Array<object>,
 *     annotated: Array<{ index: number, order: string, role: string, kind: string, complete: boolean, msgKey: string, chainHash: string }>,
 *     complete: true
 *   }
 * } | { ok: false, code: string, snapshot: null }>}
 */
export async function readHistorySnapshot(history, options = {}) {
  const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
  const maxPages = Number.isSafeInteger(options.maxPages) && options.maxPages > 0 ? options.maxPages : 50;
  const maxItems = Number.isSafeInteger(options.maxItems) && options.maxItems > 0 ? options.maxItems : 10000;
  const maxRetries = Number.isSafeInteger(options.maxRetries) && options.maxRetries >= 0 ? options.maxRetries : 1;
  const includeContent = options.content !== false;
  const revalidate = options.revalidate !== false;
  let limit = Number.isSafeInteger(options.limit) && options.limit >= 1 && options.limit <= 200 ? options.limit : 200;

  if (!history || typeof history.list !== 'function') {
    return { ok: false, code: 'HISTORY_UNAVAILABLE', snapshot: null };
  }
  try {
    if (typeof history.capabilities === 'function' && history.capabilities()?.available !== true) {
      return { ok: false, code: 'HISTORY_UNAVAILABLE', snapshot: null };
    }
  } catch {
    return { ok: false, code: 'HISTORY_UNAVAILABLE', snapshot: null };
  }

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      let key = null;
      let revision = null;
      let cursor = undefined;
      const collected = [];
      const seenCursors = new Set();

      for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
        const listOpts = { limit, content: includeContent };
        if (revision !== null) listOpts.revision = revision;
        if (cursor !== undefined) listOpts.cursor = cursor;

        const page = await history.list(listOpts);
        if (!isCurrent()) return { ok: false, code: 'SCOPE_CHANGED', snapshot: null };

        const pageRev = normalizeDecimal(page?.revision);
        if (
          !page ||
          typeof page.conversationKey !== 'string' ||
          !page.conversationKey ||
          pageRev === null ||
          !Array.isArray(page.items) ||
          typeof page.complete !== 'boolean'
        ) {
          throw makeErr('HISTORY_INVALID');
        }

        if (key === null) {
          key = page.conversationKey;
          revision = pageRev;
        } else if (page.conversationKey !== key || pageRev !== revision) {
          throw makeErr('HISTORY_STALE');
        }

        collected.push(...page.items);
        if (collected.length > maxItems) throw makeErr('HISTORY_LIMIT');

        if (page.complete) {
          if (page.cursor !== null && page.cursor !== undefined) {
            throw makeErr('HISTORY_INVALID');
          }
          const items = validateAndNormalizeItems(collected);

          // Commit-boundary revalidation: confirm revision did not advance while paging.
          if (revalidate) {
            const head = await history.list({ limit: 1, revision, content: false });
            if (!isCurrent()) return { ok: false, code: 'SCOPE_CHANGED', snapshot: null };
            const headRev = normalizeDecimal(head?.revision);
            if (!head || head.conversationKey !== key || headRev !== revision) {
              throw makeErr('HISTORY_STALE');
            }
          }

          const convHash = digestIdentity(key, 'c');
          const chainHashes = computeChainHashes(items);
          const annotated = items.map((item, index) => ({
            index,
            order: item.order,
            role: item.role,
            kind: item.kind,
            complete: isCompleteItem(item),
            msgKey: digestIdentity(`${key}\u0000${item.id}\u0000${item.contentVersion}`, 'm'),
            chainHash: chainHashes[index],
          }));

          return {
            ok: true,
            snapshot: {
              conversationKey: key,
              convHash,
              revision,
              items,
              annotated,
              complete: true,
            },
          };
        }

        if (typeof page.cursor !== 'string' || !page.cursor || seenCursors.has(page.cursor)) {
          throw makeErr('HISTORY_CURSOR_INVALID');
        }
        seenCursors.add(page.cursor);
        cursor = page.cursor;
      }

      throw makeErr('HISTORY_LIMIT');
    } catch (err) {
      if (!isCurrent()) return { ok: false, code: 'SCOPE_CHANGED', snapshot: null };
      const code = typeof err?.code === 'string' ? err.code : 'HISTORY_INVALID';
      if (code === 'HISTORY_STALE' && attempt < maxRetries) continue;
      if (code === 'HISTORY_LIMIT' && attempt < maxRetries && limit > 50) {
        limit = 50;
        continue;
      }
      return { ok: false, code, snapshot: null };
    }
  }

  return { ok: false, code: 'HISTORY_STALE', snapshot: null };
}
