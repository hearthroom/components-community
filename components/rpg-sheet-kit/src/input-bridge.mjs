// Safe draft insertion bridge for Hearthroom's sandbox `sdk.input`.
// Never calls `sdk.message.send()` automatically: tapping an item or quest
// only places an editable action draft into the composer and focuses it.

/**
 * Insert a text draft into the player's chat composer via `sdk.input`.
 * Gracefully catches IME composition (`INVALID_ARGS`) and non-chat hosts.
 *
 * @param {any} sdk
 * @param {string} text
 * @param {{ mode?: 'set' | 'append' | 'insert', focus?: boolean }} [options]
 * @returns {{ ok: boolean, reason?: string, text: string }}
 */
export function fillInputDraft(sdk, text, options = {}) {
  const draft = typeof text === 'string' ? text : '';
  if (!draft.trim()) return { ok: false, reason: 'empty_text', text: '' };
  const input = sdk?.input;
  if (!input || typeof input.set !== 'function') {
    return { ok: false, reason: 'no_input', text: draft };
  }
  const mode = options.mode || 'set';
  try {
    if (mode === 'append' && typeof input.add === 'function') {
      input.add(draft);
    } else if (mode === 'insert' && typeof input.insert === 'function') {
      input.insert(draft);
    } else if (mode === 'append' && typeof input.get === 'function') {
      input.set(String(input.get() || '') + draft);
    } else {
      input.set(draft);
    }
    if (options.focus !== false && typeof input.focus === 'function') {
      input.focus();
    }
    return { ok: true, text: draft };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'INVALID_ARGS' || /compos|ime/i.test(String(err?.message || ''))) {
      return { ok: false, reason: 'ime_composing', text: draft };
    }
    return { ok: false, reason: 'error', text: draft };
  }
}
