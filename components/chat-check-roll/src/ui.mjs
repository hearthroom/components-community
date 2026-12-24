// Visual dice check card UI & stateful controller for official/chat-check-roll.
// Pure presentation isolation: visual roll ticker NEVER consumes deterministic RNG.
// Follows --chat-* theme variables in light & dark mode, @layer hr-comp (zero !important),
// respects prefers-reduced-motion, and invokes sdk.message.send synchronously on user click.
import { createSeededRng } from '../../game-rng-kit/src/index.mjs';
import { CHECK_ROLL_TEXT, checkRollLocale } from './copy.mjs';
import { resolveCheck, formatCheckPrompt } from './engine.mjs';

export const CHECK_ROLL_CSS_VARS = Object.freeze([
  '--hr-check-bg',
  '--hr-check-surface',
  '--hr-check-fg',
  '--hr-check-muted',
  '--hr-check-border',
  '--hr-check-accent',
  '--hr-check-crit',
  '--hr-check-success',
  '--hr-check-partial',
  '--hr-check-fail',
  '--hr-check-fumble',
  '--hr-check-radius',
  '--hr-check-font',
]);

/** Exact preset pairing with official/sfx-synth and visual cues for official/game-juice. */
export const CHECK_TIER_FEEDBACK = Object.freeze({
  critSuccess: Object.freeze({ sfx: 'victory', flashColor: '#f5b942', trauma: 0.18, punchScale: 1.18, textPreset: 'crit' }),
  success: Object.freeze({ sfx: 'confirm', flashColor: '#34c77b', trauma: 0, punchScale: 1.08, textPreset: 'info' }),
  partial: Object.freeze({ sfx: 'stamp', flashColor: '#e9a23b', trauma: 0.08, punchScale: 1.04, textPreset: 'info' }),
  failure: Object.freeze({ sfx: 'alert', flashColor: '#e55c5c', trauma: 0.22, punchScale: 1.0, textPreset: 'damage' }),
  critFailure: Object.freeze({ sfx: 'hurt', flashColor: '#e5484d', trauma: 0.55, punchScale: 0.94, textPreset: 'damage' }),
});

const CSS_ID = 'hr-comp-chat-check-roll-css';
const CSS = `@layer hr-comp{
.hr-chk{box-sizing:border-box;width:100%;max-width:440px;padding:16px;border-radius:var(--hr-check-radius,14px);border:1px solid var(--hr-check-border,var(--chat-border,rgba(128,128,128,.28)));background:var(--hr-check-bg,var(--chat-surface,#1e1f24));color:var(--hr-check-fg,var(--chat-text,#f5f5f7));font-family:var(--hr-check-font,inherit);font-size:14px;line-height:1.45;display:flex;flex-direction:column;gap:12px}
.hr-chk *{box-sizing:border-box}
.hr-chk__head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;flex-wrap:wrap}
.hr-chk__title{margin:0;font-size:16px;font-weight:700;overflow-wrap:anywhere;flex:1;min-width:140px}
.hr-chk__badges{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.hr-chk__chip{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:600;border:1px solid var(--hr-check-border,var(--chat-border,rgba(128,128,128,.28)));background:var(--hr-check-surface,var(--chat-bg,#141519));color:var(--hr-check-muted,var(--chat-text-muted,#a6acb8));white-space:nowrap}
.hr-chk__chip--adv{color:var(--hr-check-success,#34c77b);border-color:color-mix(in srgb,var(--hr-check-success,#34c77b) 45%,transparent)}
.hr-chk__chip--dis{color:var(--hr-check-fail,#e55c5c);border-color:color-mix(in srgb,var(--hr-check-fail,#e55c5c) 45%,transparent)}
.hr-chk__mods{display:flex;flex-wrap:wrap;gap:6px}
.hr-chk__mod{padding:2px 8px;border-radius:8px;font-size:12px;background:var(--hr-check-surface,var(--chat-bg,#141519));color:var(--hr-check-muted,var(--chat-text-muted,#a6acb8));border:1px solid var(--hr-check-border,var(--chat-border,rgba(128,128,128,.22)))}
.hr-chk__stage{display:flex;align-items:center;gap:14px;padding:12px 14px;border-radius:12px;background:var(--hr-check-surface,var(--chat-bg,#141519));border:1px solid var(--hr-check-border,var(--chat-border,rgba(128,128,128,.22)))}
.hr-chk__die{position:relative;flex:none;width:64px;height:64px;display:flex;align-items:center;justify-content:center;color:var(--hr-check-accent,var(--chat-accent,#ef4f6f))}
.hr-chk__die svg{position:absolute;inset:0;width:100%;height:100%;opacity:.26}
.hr-chk__die-val{position:relative;z-index:1;font-size:24px;font-weight:800;font-variant-numeric:tabular-nums;color:var(--hr-check-fg,var(--chat-text,#f5f5f7))}
.hr-chk--rolling .hr-chk__die{animation:hr-chk-tumble 240ms linear infinite}
@keyframes hr-chk-tumble{0%{transform:rotate(0deg) scale(1)}25%{transform:rotate(14deg) scale(1.07)}50%{transform:rotate(0deg) scale(.96)}75%{transform:rotate(-14deg) scale(1.07)}100%{transform:rotate(0deg) scale(1)}}
.hr-chk__readout{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.hr-chk__tier{display:inline-flex;align-items:center;gap:6px;width:fit-content;padding:3px 10px;border-radius:999px;font-size:13px;font-weight:700;background:color-mix(in srgb,currentColor 16%,transparent)}
.hr-chk__tier[hidden]{display:none}
.hr-chk__tier--critSuccess{color:var(--hr-check-crit,#f5b942)}
.hr-chk__tier--success{color:var(--hr-check-success,#34c77b)}
.hr-chk__tier--partial{color:var(--hr-check-partial,#e9a23b)}
.hr-chk__tier--failure{color:var(--hr-check-fail,#e55c5c)}
.hr-chk__tier--critFailure{color:var(--hr-check-fumble,#e5484d)}
[data-theme="light"] .hr-chk__tier--critSuccess{color:var(--hr-check-crit,#9a6300)}
[data-theme="light"] .hr-chk__tier--success{color:var(--hr-check-success,#157a47)}
[data-theme="light"] .hr-chk__tier--partial{color:var(--hr-check-partial,#9c5800)}
[data-theme="light"] .hr-chk__tier--failure{color:var(--hr-check-fail,#c22d2d)}
[data-theme="light"] .hr-chk__tier--critFailure{color:var(--hr-check-fumble,#b41d23)}
.hr-chk__meta{margin:0;font-size:13px;color:var(--hr-check-muted,var(--chat-text-muted,#a6acb8));overflow-wrap:anywhere}
.hr-chk__effects{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
.hr-chk__effects[hidden]{display:none}
.hr-chk__effect{padding:4px 10px;border-radius:8px;font-size:13px;background:color-mix(in srgb,var(--hr-check-accent,var(--chat-accent,#ef4f6f)) 12%,transparent);color:var(--hr-check-fg,var(--chat-text,#f5f5f7));overflow-wrap:anywhere}
.hr-chk__actions{display:flex;flex-wrap:wrap;gap:8px}
.hr-chk__btn{flex:1;min-width:120px;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid var(--hr-check-border,var(--chat-border,rgba(128,128,128,.3)));background:var(--hr-check-surface,var(--chat-bg,#141519));color:var(--hr-check-fg,var(--chat-text,#f5f5f7));font:inherit;font-size:14px;font-weight:600;cursor:pointer;transition:opacity 160ms ease}
.hr-chk__btn--primary{border-color:transparent;background:var(--hr-check-accent,var(--chat-accent,#ef4f6f));color:#fff}
.hr-chk__btn:disabled{opacity:.55;cursor:default}
.hr-chk__btn[hidden]{display:none}
.hr-chk__btn:focus-visible{outline:2px solid var(--hr-check-accent,var(--chat-accent,#ef4f6f));outline-offset:2px}
.hr-chk__err{margin:0;font-size:12px;color:var(--hr-check-fumble,var(--chat-danger,#e5484d))}
.hr-chk__err[hidden]{display:none}
.hr-chk:lang(ja){word-break:auto-phrase;line-break:strict}
.hr-chk:lang(ko){word-break:keep-all}
@media (prefers-reduced-motion:reduce){.hr-chk--rolling .hr-chk__die{animation:none}}
}`;

const DIE_SVG = Object.freeze({
  d20: '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><polygon points="32,4 58,19 58,45 32,60 6,45 6,19"/></svg>',
  d100: '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><polygon points="32,4 60,32 32,60 4,32"/></svg>',
  '2d6': '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><rect x="8" y="8" width="48" height="48" rx="12"/></svg>',
  opposed: '<svg viewBox="0 0 64 64" aria-hidden="true" fill="currentColor"><path d="M32 5 L56 15 V33 C56 47 45 56 32 60 C19 56 8 47 8 33 V15 Z"/></svg>',
});

const TIER_GLYPH = Object.freeze({
  critSuccess: '★',
  success: '✓',
  partial: '◐',
  failure: '✕',
  critFailure: '!',
});

function injectCss(doc) {
  if (!doc || !doc.head || doc.getElementById(CSS_ID)) return;
  const style = doc.createElement('style');
  style.id = CSS_ID;
  style.textContent = CSS;
  doc.head.appendChild(style);
}

function shouldReduceMotion(doc, setting) {
  if (setting === true) return true;
  if (setting === false) return false;
  try {
    return Boolean(doc?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

function formatSigned(n) {
  return n >= 0 ? `+${n}` : String(n);
}

function systemLabel(t, system) {
  if (system === 'd100') return t.systemD100;
  if (system === '2d6') return t.system2d6;
  if (system === 'opposed') return t.systemOpposed;
  return t.systemD20;
}

function tierLabelOf(t, tier) {
  switch (tier) {
    case 'critSuccess': return t.tierCritSuccess;
    case 'success': return t.tierSuccess;
    case 'partial': return t.tierPartial;
    case 'failure': return t.tierFailure;
    case 'critFailure': return t.tierCritFailure;
    default: return tier;
  }
}

function visualPreviewFace(system, step) {
  if (system === 'd100') return ((step * 17 + 13) % 100) + 1;
  if (system === '2d6') return ((step * 5 + 3) % 11) + 2;
  return ((step * 7 + 5) % 20) + 1;
}

/**
 * Mount an interactive or pre-resolved check card into `container`.
 * @param {object} options
 */
export function mountCheckCard(options) {
  const { container } = options || {};
  if (!container) throw new TypeError('chat-check-roll: mountCheckCard needs a container');
  const doc = container.ownerDocument;
  injectCss(doc);

  const lang = checkRollLocale(options.locale ?? options.sdk?.user?.get?.()?.locale ?? 'zh-Hant');
  const t = { ...CHECK_ROLL_TEXT[lang], ...(options.copy || {}) };
  const check = options.check || options.resolution?.publicResult;
  if (!check || typeof check !== 'object') {
    throw new TypeError('chat-check-roll: mountCheckCard requires check or resolution');
  }

  const system = check.system || 'd20';
  const firewall = check.firewall !== false;
  const hasCheckSpec = Boolean(options.check && typeof options.check === 'object');
  const allowReroll = Boolean(options.allowReroll && hasCheckSpec);
  const cardRng = options.rng || (typeof options.seed === 'string' ? createSeededRng(options.seed) : null);
  const rollDurationMs = Number.isSafeInteger(options.rollDurationMs) && options.rollDurationMs >= 0
    ? options.rollDurationMs
    : 520;

  let destroyed = false;
  let rolling = false;
  let sent = false;
  let currentResolution = options.resolution || null;
  let tickTimer = null;
  let finishTimer = null;

  const el = (tag, cls, text) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };

  const root = el('section', 'hr-chk');
  root.lang = lang;
  root.setAttribute('aria-label', check.label || systemLabel(t, system));

  // Header
  const head = el('div', 'hr-chk__head');
  const title = el('h3', 'hr-chk__title', check.label || '');
  const badges = el('div', 'hr-chk__badges');
  badges.append(el('span', 'hr-chk__chip', systemLabel(t, system)));

  const showStance = !(system === 'opposed' && check.expr);
  if (showStance && check.stance === 'advantage') {
    badges.append(el('span', 'hr-chk__chip hr-chk__chip--adv', t.stanceAdvantage));
  } else if (showStance && check.stance === 'disadvantage') {
    badges.append(el('span', 'hr-chk__chip hr-chk__chip--dis', t.stanceDisadvantage));
  }
  if (!firewall && system === 'd100' && check.difficulty && check.difficulty !== 'regular') {
    const dKey = check.difficulty === 'extreme' ? 'difficultyExtreme' : 'difficultyHard';
    badges.append(el('span', 'hr-chk__chip', t[dKey]));
  }
  if (firewall) {
    badges.append(el('span', 'hr-chk__chip', t.hiddenDc));
  } else if (check.dc != null) {
    badges.append(el('span', 'hr-chk__chip', t.openDc.replace('{dc}', String(check.dc))));
  }
  head.append(title, badges);
  root.append(head);

  // Stat & modifier pills (never displays hidden DC or opponent stats)
  const mods = el('div', 'hr-chk__mods');
  const hasStat = typeof check.stat === 'number' && (check.stat !== 0 || check.statLabel);
  if (hasStat) {
    const statText = check.statLabel
      ? `${check.statLabel} ${system === 'd100' ? check.stat : formatSigned(check.stat)}`
      : t.baseStat.replace('{v}', system === 'd100' ? String(check.stat) : formatSigned(check.stat));
    mods.append(el('span', 'hr-chk__mod', statText));
  }
  if (Array.isArray(check.modifiers)) {
    for (const m of check.modifiers) {
      if (!m || typeof m !== 'object') continue;
      mods.append(el('span', 'hr-chk__mod', `${m.label} ${formatSigned(m.value)}`));
    }
  }
  if (mods.children.length > 0) root.append(mods);

  // Visual dice stage
  const stage = el('div', 'hr-chk__stage');
  const dieBox = el('div', 'hr-chk__die');
  dieBox.innerHTML = Object.hasOwn(DIE_SVG, system) ? DIE_SVG[system] : DIE_SVG.d20;
  const dieVal = el('span', 'hr-chk__die-val', '—');
  dieBox.append(dieVal);

  const readout = el('div', 'hr-chk__readout');
  const tierBadge = el('span', 'hr-chk__tier');
  tierBadge.setAttribute('role', 'status');
  tierBadge.setAttribute('aria-live', 'polite');
  tierBadge.hidden = true;
  const metaLine = el('p', 'hr-chk__meta', t.readyHint || '');
  readout.append(tierBadge, metaLine);
  stage.append(dieBox, readout);
  root.append(stage);

  // Public effects list (shown only after reveal)
  const effectsList = el('ul', 'hr-chk__effects');
  effectsList.hidden = true;
  root.append(effectsList);

  // Action buttons
  const actions = el('div', 'hr-chk__actions');
  const rollBtn = el('button', 'hr-chk__btn hr-chk__btn--primary', t.rollAction);
  rollBtn.type = 'button';
  rollBtn.dataset.action = 'roll';

  const canSend = typeof options.onSend === 'function' || typeof options.sdk?.message?.send === 'function';
  const sendBtn = el('button', 'hr-chk__btn hr-chk__btn--primary', t.sendAction);
  sendBtn.type = 'button';
  sendBtn.dataset.action = 'send';
  sendBtn.hidden = true;

  const canFill = typeof options.onFill === 'function'
    || (Boolean(options.fillInput) && typeof options.sdk?.input?.set === 'function');
  const fillBtn = el('button', 'hr-chk__btn', t.fillAction);
  fillBtn.type = 'button';
  fillBtn.dataset.action = 'fill';
  fillBtn.hidden = true;

  const errLine = el('p', 'hr-chk__err', '');
  errLine.setAttribute('role', 'alert');
  errLine.hidden = true;

  if (!options.resolution || allowReroll) actions.append(rollBtn);
  if (canSend) actions.append(sendBtn);
  if (canFill) actions.append(fillBtn);
  if (actions.children.length > 0) root.append(actions);
  root.append(errLine);

  function clearTimers() {
    if (tickTimer !== null) { clearInterval(tickTimer); tickTimer = null; }
    if (finishTimer !== null) { clearTimeout(finishTimer); finishTimer = null; }
  }

  function triggerFeedback(tier) {
    const fb = CHECK_TIER_FEEDBACK[tier] || CHECK_TIER_FEEDBACK.failure;
    try { options.sfx?.play?.(fb.sfx); } catch { /* presentation only */ }
    const reduced = shouldReduceMotion(doc, options.reducedMotion);
    if (!options.juice) return;
    try {
      options.juice.flash?.(stage, { color: fb.flashColor, durationMs: 220 });
      if (!reduced) {
        if (fb.trauma > 0) options.juice.shake?.(fb.trauma);
        if (fb.punchScale !== 1) options.juice.punch?.(dieBox, { scale: fb.punchScale, durationMs: 220 });
      }
    } catch { /* presentation only */ }
  }

  function paintResult(resolution, withFeedback) {
    currentResolution = resolution;
    const pub = resolution.publicResult;
    root.classList.remove('hr-chk--rolling');
    dieVal.textContent = String(pub.total);

    tierBadge.className = `hr-chk__tier hr-chk__tier--${pub.tier}`;
    tierBadge.textContent = `${TIER_GLYPH[pub.tier] || ''} ${tierLabelOf(t, pub.tier)}`.trim();
    tierBadge.hidden = false;

    const rollsStr = pub.rolls.join(', ');
    if (pub.rolls.length > 1 || (pub.system !== 'd100' && (pub.stat !== 0 || pub.modifierTotal !== 0))) {
      metaLine.textContent = t.rolledMeta
        .replace('{rolls}', rollsStr)
        .replace('{total}', String(pub.total));
    } else {
      metaLine.textContent = t.rolledSingle.replace('{total}', String(pub.total));
    }

    effectsList.replaceChildren();
    if (pub.effects.length > 0) {
      for (const eff of pub.effects) {
        effectsList.append(el('li', 'hr-chk__effect', eff));
      }
      effectsList.hidden = false;
    } else {
      effectsList.hidden = true;
    }

    if (allowReroll) {
      rollBtn.textContent = t.rerollAction;
      rollBtn.disabled = false;
      rollBtn.classList.remove('hr-chk__btn--primary');
    } else {
      rollBtn.textContent = t.rollAction;
      rollBtn.disabled = true;
      rollBtn.classList.remove('hr-chk__btn--primary');
    }

    if (canSend) {
      sent = false;
      sendBtn.disabled = false;
      sendBtn.textContent = t.sendAction;
      sendBtn.hidden = false;
    }
    if (canFill) {
      fillBtn.disabled = false;
      fillBtn.textContent = t.fillAction;
      fillBtn.hidden = false;
    }

    if (withFeedback) triggerFeedback(pub.tier);
  }

  function startRoll() {
    if (destroyed || rolling || !hasCheckSpec) return;
    if (currentResolution && !allowReroll) return;

    // Resolve deterministically BEFORE mutating UI state so a throwing spec/callback never wedges the card.
    const resolution = resolveCheck(options.check, {
      rng: cardRng || undefined,
      locale: lang,
      copy: options.copy,
    });

    rolling = true;
    errLine.hidden = true;
    rollBtn.disabled = true;
    rollBtn.textContent = t.rolling;
    sendBtn.hidden = true;
    fillBtn.hidden = true;

    try {
      options.sfx?.unlock?.();
      options.sfx?.play?.('diceRoll', { vary: 0.1 });
    } catch { /* presentation only */ }

    const finalize = () => {
      clearTimers();
      if (destroyed) return;
      rolling = false;
      paintResult(resolution, true);
      options.onRoll?.(resolution);
    };

    const reduced = shouldReduceMotion(doc, options.reducedMotion);
    if (reduced || rollDurationMs === 0) {
      finalize();
      return;
    }

    root.classList.add('hr-chk--rolling');
    let visualStep = 0;
    dieVal.textContent = String(visualPreviewFace(system, visualStep++));
    tickTimer = setInterval(() => {
      if (destroyed) { clearTimers(); return; }
      dieVal.textContent = String(visualPreviewFace(system, visualStep++));
    }, 55);
    finishTimer = setTimeout(finalize, rollDurationMs);
  }

  // IMPORTANT: invoke sdk.message.send synchronously inside the click handler (zero await before send)
  // so the host recognizes the user gesture without triggering an extra confirmation modal.
  function handleSend() {
    if (destroyed || !currentResolution || sent) return;
    const targetRes = currentResolution;
    errLine.hidden = true;
    sent = true;
    sendBtn.disabled = true;
    sendBtn.textContent = t.sentAction;
    const text = targetRes.promptText;
    let out;
    try {
      out = typeof options.onSend === 'function'
        ? options.onSend(targetRes.publicResult, text, targetRes)
        : options.sdk?.message?.send?.(text);
    } catch {
      if (destroyed || currentResolution !== targetRes) return;
      sent = false;
      sendBtn.disabled = false;
      sendBtn.textContent = t.sendAction;
      errLine.textContent = t.sendFailed;
      errLine.hidden = false;
      return;
    }
    if (out && typeof out.then === 'function') {
      out.then(undefined, () => {
        if (destroyed || currentResolution !== targetRes) return;
        sent = false;
        sendBtn.disabled = false;
        sendBtn.textContent = t.sendAction;
        errLine.textContent = t.sendFailed;
        errLine.hidden = false;
      });
    }
  }

  function handleFill() {
    if (destroyed || !currentResolution) return;
    const targetRes = currentResolution;
    errLine.hidden = true;
    const text = targetRes.promptText;
    let out;
    try {
      out = typeof options.onFill === 'function'
        ? options.onFill(targetRes.publicResult, text, targetRes)
        : options.sdk?.input?.set?.(text);
    } catch {
      if (destroyed || currentResolution !== targetRes) return;
      errLine.textContent = t.sendFailed;
      errLine.hidden = false;
      return;
    }
    fillBtn.textContent = t.filledAction;
    if (out && typeof out.then === 'function') {
      out.then(undefined, () => {
        if (destroyed || currentResolution !== targetRes) return;
        fillBtn.textContent = t.fillAction;
        errLine.textContent = t.sendFailed;
        errLine.hidden = false;
      });
    }
  }

  rollBtn.addEventListener('click', startRoll);
  sendBtn.addEventListener('click', handleSend);
  fillBtn.addEventListener('click', handleFill);

  container.append(root);

  if (options.resolution) {
    paintResult(options.resolution, Boolean(options.animate));
  }

  return Object.freeze({
    element: root,
    roll: startRoll,
    get result() { return currentResolution; },
    destroy() {
      destroyed = true;
      clearTimers();
      rollBtn.removeEventListener('click', startRoll);
      sendBtn.removeEventListener('click', handleSend);
      fillBtn.removeEventListener('click', handleFill);
      root.remove();
    },
  });
}

/**
 * Stateful convenience controller for chat adventures & TRPG cards.
 * Keeps a single deterministic RNG stream and records public-only check history.
 * @param {object} options
 */
export function createCheckRoller(options = {}) {
  const rng = options.rng || createSeededRng(typeof options.seed === 'string' ? options.seed : 'chat-check-roll');
  const locale = checkRollLocale(options.locale ?? options.sdk?.user?.get?.()?.locale ?? 'zh-Hant');
  const maxHistory = Number.isSafeInteger(options.maxHistory) && options.maxHistory > 0 ? options.maxHistory : 50;
  const records = [];
  const activeCards = new Set();

  function recordPublic(pub) {
    records.push(pub);
    if (records.length > maxHistory) records.shift();
  }

  function roll(spec, rollOpts = {}) {
    const res = resolveCheck(spec, {
      rng,
      locale: rollOpts.locale ?? locale,
      copy: rollOpts.copy ?? options.copy,
    });
    recordPublic(res.publicResult);
    return res;
  }

  function mount(container, spec, overrides = {}) {
    const card = mountCheckCard({
      container,
      check: spec,
      rng,
      locale: overrides.locale ?? locale,
      copy: overrides.copy ?? options.copy,
      sfx: overrides.sfx ?? options.sfx,
      juice: overrides.juice ?? options.juice,
      sdk: overrides.sdk ?? options.sdk,
      reducedMotion: overrides.reducedMotion ?? options.reducedMotion,
      allowReroll: overrides.allowReroll ?? options.allowReroll,
      rollDurationMs: overrides.rollDurationMs ?? options.rollDurationMs,
      fillInput: overrides.fillInput ?? options.fillInput,
      onSend: overrides.onSend ?? options.onSend,
      onFill: overrides.onFill ?? options.onFill,
      onRoll(res) {
        recordPublic(res.publicResult);
        overrides.onRoll?.(res);
      },
    });
    activeCards.add(card);
    return Object.freeze({
      element: card.element,
      roll: card.roll,
      get result() { return card.result; },
      destroy() {
        activeCards.delete(card);
        card.destroy();
      },
    });
  }

  return Object.freeze({
    roll,
    mount,
    formatPrompt(resolution, opts = {}) {
      return formatCheckPrompt(resolution, { locale, copy: options.copy, ...opts });
    },
    history() {
      return Object.freeze([...records]);
    },
    destroy() {
      for (const card of [...activeCards]) card.destroy();
      activeCards.clear();
    },
  });
}
