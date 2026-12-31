// official/virtual-input: one action map for touch, keyboard, mouse and standard gamepads. The game
// reads axis(), pressed() and pointer(); this layer draws the touch controls, the key
// card and the controls settings, and feeds the headless core.
import { createPad } from './gamepad.mjs';
export { padFamily, padButton } from './gamepad.mjs';
import { createInputCore, keyLabel, isTextTarget } from './core.mjs';

export { createInputCore, keyLabel, shapeStick, isTextTarget } from './core.mjs';

// Player-visible copy. Placeholder wording from the UI spec; the copywriter signs it off.
export const VIRTUAL_INPUT_TEXT = Object.freeze({
  'zh-Hant': {
    title: '控制設定', gamepad: '手把', scheme: '控制方案', auto: '自動', touch: '觸控', kbm: '鍵鼠',
    stick: '搖桿位置', floating: '浮動', fixed: '固定',
    hand: '慣用手', leftStick: '左手搖桿', rightStick: '右手搖桿',
    action: '動作', primary: '主鍵', alt: '備用鍵', unset: '未設定',
    listening: '按下新按鍵…', escCancel: 'Esc 取消', conflict: '「{action}」已在使用此鍵',
    swap: '交換', override: '覆蓋', cancel: '取消',
    reset: '恢復預設', resetAsk: '要恢復全部預設按鍵嗎？', resetDo: '恢復', done: '完成',
    keys: '按鍵', rebind: '改鍵', paused: '輸入中，快捷鍵暫停',
    close: '關閉', hide: '收合', up: '上', down: '下', left: '左', right: '右', locked: '固定按鍵',
  },
  'zh-Hans': {
    title: '控制设置', gamepad: '手柄', scheme: '控制方案', auto: '自动', touch: '触控', kbm: '键鼠',
    stick: '摇杆位置', floating: '浮动', fixed: '固定',
    hand: '惯用手', leftStick: '左手摇杆', rightStick: '右手摇杆',
    action: '动作', primary: '主键', alt: '备用键', unset: '未设置',
    listening: '按下新按键…', escCancel: 'Esc 取消', conflict: '“{action}”已在使用此键',
    swap: '交换', override: '覆盖', cancel: '取消',
    reset: '恢复默认', resetAsk: '要恢复全部默认按键吗？', resetDo: '恢复', done: '完成',
    keys: '按键', rebind: '改键', paused: '输入中，快捷键暂停',
    close: '关闭', hide: '收起', up: '上', down: '下', left: '左', right: '右', locked: '固定按键',
  },
  en: {
    title: 'Controls', gamepad: 'Gamepad', scheme: 'Control scheme', auto: 'Auto', touch: 'Touch', kbm: 'Keyboard',
    stick: 'Joystick', floating: 'Floating', fixed: 'Fixed',
    hand: 'Handedness', leftStick: 'Stick left', rightStick: 'Stick right',
    action: 'Action', primary: 'Key', alt: 'Alt key', unset: 'Not set',
    listening: 'Press a key…', escCancel: 'Esc to cancel', conflict: '"{action}" uses this key',
    swap: 'Swap', override: 'Replace', cancel: 'Cancel',
    reset: 'Reset to default', resetAsk: 'Reset all keys to default?', resetDo: 'Reset', done: 'Done',
    keys: 'Keys', rebind: 'Edit keys', paused: 'Typing, shortcuts paused',
    close: 'Close', hide: 'Hide', up: 'up', down: 'down', left: 'left', right: 'right', locked: 'Fixed key',
  },
  ja: {
    title: '操作設定', gamepad: 'ゲームパッド', scheme: '操作方法', auto: '自動', touch: 'タッチ', kbm: 'キーボード',
    stick: 'スティック', floating: 'フローティング', fixed: '固定',
    hand: '利き手', leftStick: '左スティック', rightStick: '右スティック',
    action: '操作', primary: 'キー', alt: '予備キー', unset: '未設定',
    listening: '新しいキーを入力…', escCancel: 'Esc で中止', conflict: '「{action}」で使用中',
    swap: '入れ替え', override: '上書き', cancel: 'キャンセル',
    reset: '初期設定に戻す', resetAsk: 'すべてのキーを初期設定に戻しますか？', resetDo: '戻す', done: '完了',
    keys: 'キー', rebind: 'キー変更', paused: '入力中はショートカット停止',
    close: '閉じる', hide: 'たたむ', up: '上', down: '下', left: '左', right: '右', locked: '固定キー',
  },
  ko: {
    title: '조작 설정', gamepad: '게임패드', scheme: '조작 방식', auto: '자동', touch: '터치', kbm: '키보드',
    stick: '조이스틱', floating: '플로팅', fixed: '고정',
    hand: '주로 쓰는 손', leftStick: '왼쪽 스틱', rightStick: '오른쪽 스틱',
    action: '동작', primary: '키', alt: '보조 키', unset: '없음',
    listening: '새 키를 누르세요…', escCancel: 'Esc로 취소', conflict: '"{action}"에서 사용 중',
    swap: '맞바꾸기', override: '덮어쓰기', cancel: '취소',
    reset: '기본값 복원', resetAsk: '모든 키를 기본값으로 되돌릴까요?', resetDo: '되돌리기', done: '완료',
    keys: '키', rebind: '키 변경', paused: '입력 중에는 단축키 중지',
    close: '닫기', hide: '접기', up: '위', down: '아래', left: '왼쪽', right: '오른쪽', locked: '고정 키',
  },
});

export function inputLocale(locale) {
  const key = String(locale || '');
  const base = key.split(/[-_]/)[0].toLowerCase();
  if (base === 'zh') return /hans|cn|sg/i.test(key) ? 'zh-Hans' : 'zh-Hant';
  return base === 'ja' || base === 'ko' ? base : 'en';
}

// The host's in-progress capsule sits bottom-left, 97.5–133.5px from the bottom and up to
// 180px wide; anything fixed in the bottom-left corner is lifted above it.
const CAPSULE_CLEAR_PX = 144;

const CSS = `@layer hr-comp{
.hr-vi{position:absolute;inset:0;z-index:20;pointer-events:none;container-type:inline-size;font:inherit;color:var(--chat-text,#fff);-webkit-user-select:none;user-select:none}
.hr-vi-touch{position:absolute;inset:0;pointer-events:none}
.hr-vi-touch[hidden],.hr-vi-keys[hidden],.hr-vi-stick[hidden]{display:none}
.hr-vi-stick{position:absolute;width:var(--hr-vi-d,104px);height:var(--hr-vi-d,104px);margin:calc(var(--hr-vi-d,104px)/-2) 0 0 calc(var(--hr-vi-d,104px)/-2);border-radius:50%;box-sizing:border-box;background:color-mix(in srgb,var(--chat-bg,#17181a) 45%,transparent);border:2px solid color-mix(in srgb,var(--chat-text,#fff) 80%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--chat-bg,#17181a) 60%,transparent),inset 0 0 0 1px color-mix(in srgb,var(--chat-bg,#17181a) 60%,transparent);touch-action:none;transition:opacity .16s}
.hr-vi-stick--idle{background:color-mix(in srgb,var(--chat-bg,#17181a) 24%,transparent);border-style:dashed}
.hr-vi-stick--fixed{pointer-events:auto;opacity:.55}
.hr-vi-stick--active{opacity:1}
.hr-vi-stick--full{border-color:var(--chat-accent,#ff6d97)}
.hr-vi-thumb{position:absolute;left:50%;top:50%;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:var(--chat-accent,#ff6d97);box-shadow:0 0 0 1px color-mix(in srgb,var(--chat-bg,#17181a) 60%,transparent)}
.hr-vi-stick--idle .hr-vi-thumb{display:none}
.hr-vi-btns{position:absolute;right:var(--hr-vi-side,24px);bottom:var(--hr-vi-right-bottom);width:160px;height:150px;pointer-events:none}
.hr-vi--right-stick .hr-vi-btns{right:auto;left:var(--hr-vi-side,24px);bottom:var(--hr-vi-left-bottom)}
.hr-vi-btn{position:absolute;display:flex;align-items:center;justify-content:center;box-sizing:border-box;border-radius:50%;padding:0;font:inherit;font-size:13px;font-weight:600;line-height:1.1;text-align:center;overflow-wrap:anywhere;color:var(--chat-text,#fff);background:color-mix(in srgb,var(--chat-bg,#17181a) 80%,transparent);border:2px solid color-mix(in srgb,var(--chat-text,#fff) 80%,transparent);box-shadow:0 0 0 1px color-mix(in srgb,var(--chat-bg,#17181a) 60%,transparent);pointer-events:auto;touch-action:none;-webkit-touch-callout:none;cursor:pointer}
.hr-vi-btn--primary{right:0;bottom:0;width:60px;height:60px}
.hr-vi-btn--secondary{right:76px;bottom:0;width:48px;height:48px}
.hr-vi-btn--aux{right:8px;bottom:76px;width:48px;height:48px}
.hr-vi--right-stick .hr-vi-btn--primary{right:auto;left:0}
.hr-vi--right-stick .hr-vi-btn--secondary{right:auto;left:76px}
.hr-vi--right-stick .hr-vi-btn--aux{right:auto;left:8px}
.hr-vi-btn[aria-pressed="true"]{background:var(--chat-accent,#ff6d97);color:#17171c}
.hr-vi-btn:focus-visible,.hr-vi-panel button:focus,.hr-vi-keys button:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
.hr-vi-keys{position:absolute;right:16px;bottom:var(--hr-vi-right-bottom);width:224px;box-sizing:border-box;padding:8px 10px;border:1px solid var(--chat-border,#333);border-radius:12px;background:color-mix(in srgb,var(--chat-surface,#1e1f24) 92%,transparent);pointer-events:auto;font-size:13px}
.hr-vi-keys__head{display:flex;align-items:center;justify-content:space-between;min-height:30px;font-weight:600}
.hr-vi-keys__row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px}
.hr-vi-keys__name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-vi-keys__caps{display:flex;gap:4px;flex:none}
.hr-vi-cap{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:24px;height:24px;padding:0 6px;border-radius:6px;border:1px solid var(--chat-border,#333);border-bottom-width:2px;background:var(--chat-modal-btn-bg,#33353b);font:inherit;font-size:12px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap}
.hr-vi-link,.hr-vi-text-btn{position:relative;padding:0;border:0;background:none;font:inherit;font-weight:600;color:var(--chat-accent,#ff6d97);cursor:pointer}
.hr-vi-link::after,.hr-vi-text-btn::after,.hr-vi-pill::after{content:'';position:absolute;inset:-8px}
.hr-vi-keys__foot{display:flex;justify-content:flex-end;padding-top:4px}
.hr-vi-pill{position:absolute;right:16px;bottom:var(--hr-vi-right-bottom);display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;height:36px;max-width:min(260px,calc(100% - 32px));padding:0 14px;border-radius:999px;border:1px solid var(--chat-border,#333);background:color-mix(in srgb,var(--chat-surface,#1e1f24) 92%,transparent);color:var(--chat-text,#fff);font:inherit;font-size:13px;font-weight:600;pointer-events:auto;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hr-vi-pill[hidden]{display:none}
.hr-vi-layer{position:absolute;inset:0;display:flex;align-items:flex-end;justify-content:center;background:color-mix(in srgb,var(--chat-modal-bg,#17181a) 60%,transparent);pointer-events:auto}
.hr-vi-panel{display:flex;flex-direction:column;box-sizing:border-box;width:100%;max-height:85%;border-radius:24px 24px 0 0;background:var(--chat-modal-bg,#17181a);color:var(--chat-modal-text,#fff);box-shadow:0 -8px 32px rgba(0,0,0,.28)}
@container (min-width:600px){.hr-vi-layer{align-items:center}.hr-vi-panel{width:520px;max-height:85%;border-radius:16px}}
.hr-vi-panel__head{display:flex;align-items:center;justify-content:space-between;padding:16px 16px 8px;font-size:18px;font-weight:600}
.hr-vi-panel__body{flex:1;min-height:0;overflow:auto;padding:0 16px 8px}
.hr-vi-panel__foot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px calc(12px + env(safe-area-inset-bottom,0px));border-top:1px solid var(--chat-border,#333)}
.hr-vi-panel__foot--end{justify-content:flex-end}
.hr-vi-section{margin:12px 0 0;font-size:14px;font-weight:600}
.hr-vi-seg{display:flex;margin-top:8px;padding:2px;border-radius:999px;background:var(--chat-modal-surface,#2c2e32)}
.hr-vi-seg button{flex:1;min-width:0;min-height:40px;padding:2px 8px;border:0;border-radius:999px;background:none;font:inherit;font-size:14px;color:var(--chat-modal-text,#fff);cursor:pointer;overflow-wrap:anywhere}
.hr-vi-seg button[aria-checked="true"]{background:var(--chat-modal-bg,#17181a);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.25)}
.hr-vi-x{position:relative;width:36px;height:36px;border:0;border-radius:50%;background:none;color:inherit;font:inherit;font-size:20px;cursor:pointer}
.hr-vi-x::after{content:'';position:absolute;inset:-4px}
.hr-vi-table{width:100%;margin-top:8px;border-collapse:collapse;font-size:14px}
.hr-vi-table th{padding:4px 0;text-align:start;font-weight:600;font-size:13px}
.hr-vi-table td{padding:4px 0;vertical-align:middle}
.hr-vi-table td:first-child{padding-inline-end:8px;overflow-wrap:anywhere}
.hr-vi-keycap{position:relative;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;box-sizing:border-box;min-width:56px;max-width:120px;min-height:36px;padding:2px 10px;border-radius:8px;border:1px solid var(--chat-modal-btn-border,var(--chat-border,#333));border-bottom-width:2px;background:var(--chat-modal-btn-bg,#33353b);color:var(--chat-modal-text,#fff);font:inherit;font-size:13px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;cursor:pointer;overflow-wrap:anywhere}
.hr-vi-keycap::after{content:'';position:absolute;inset:-4px 0}
.hr-vi-keycap--changed::before{content:'';position:absolute;top:3px;right:3px;width:6px;height:6px;border-radius:50%;background:var(--chat-modal-accent,var(--chat-accent,#ff6d97))}
.hr-vi-keycap--empty,.hr-vi-keycap--fixed{border-style:dotted;background:none}
.hr-vi-keycap--fixed{cursor:default}
.hr-vi-keycap--listening{border:2px solid var(--chat-modal-accent,var(--chat-accent,#ff6d97));background:var(--chat-modal-bg,#17181a);font-family:inherit}
.hr-vi-keycap small{font-size:11px}
.hr-vi-conflict{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:4px 0 8px;padding:8px 10px;border-radius:10px;background:var(--chat-modal-surface,#2c2e32);font-size:13px}
.hr-vi-conflict__text{display:flex;align-items:center;gap:6px;flex:1 1 100%}
.hr-vi-conflict__text::before{content:'';flex:none;width:8px;height:8px;border-radius:50%;background:var(--chat-danger,#e5484d)}
.hr-vi-pill-btn{position:relative;box-sizing:border-box;min-height:36px;padding:0 14px;border-radius:999px;border:1px solid var(--chat-modal-btn-border,var(--chat-border,#333));background:var(--chat-modal-btn-bg,transparent);color:var(--chat-modal-text,#fff);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.hr-vi-pill-btn::after{content:'';position:absolute;inset:-4px 0}
.hr-vi-pill-btn--primary{min-height:44px;border:0;background:var(--chat-modal-accent,#ff6d97);color:#17171c}
.hr-vi-monitor{position:absolute;left:0;right:0;top:0;height:28px;box-sizing:border-box;padding:0 8px;line-height:28px;font:12px ui-monospace,SFMono-Regular,Menlo,monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:color-mix(in srgb,var(--chat-bg,#17181a) 80%,transparent);color:var(--chat-text,#fff);pointer-events:none}
.hr-vi:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-vi:lang(ko){word-break:keep-all}
@media (prefers-reduced-motion:reduce){.hr-vi-stick{transition:none}}
}`;

function injectCss(doc) {
  if (doc.getElementById('hr-comp-virtual-input-css')) return;
  const style = doc.createElement('style');
  style.id = 'hr-comp-virtual-input-css';
  style.textContent = CSS;
  doc.head.appendChild(style);
}

function defaultStorage() {
  try {
    const ls = globalThis.localStorage;
    const probe = '__hr_vi_probe__';
    ls.setItem(probe, '1'); ls.removeItem(probe);
    return { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v) };
  } catch {
    const mem = new Map();
    return { get: (k) => mem.get(k), set: (k, v) => { mem.set(k, v); } };
  }
}

/**
 * @param {{storageKey: string, container: HTMLElement, actions: object, touchLayout?: object, showKeyHints?: boolean,
 *   locale?: string, copy?: object, sdk?: object, storage?: {get(key: string): unknown, set(key: string, value: unknown): unknown}}} options
 */
export function createVirtualInput(options) {
  const { container, actions, storageKey, touchLayout = {}, showKeyHints = true, sdk = null } = options || {};
  if (!container || typeof container.appendChild !== 'function') throw new TypeError('virtual-input: container must be an element');
  if (typeof storageKey !== 'string' || !storageKey) throw new TypeError('virtual-input: storageKey is required');
  const doc = container.ownerDocument, win = doc.defaultView;
  const coarse = !!win.matchMedia?.('(pointer: coarse)').matches;
  const core = createInputCore({ actions, storage: options.storage || defaultStorage(), storageKey, deadzone: touchLayout.deadzone ?? 0.14, initialScheme: coarse ? 'touch' : 'kbm' });
  const { autoOnly = false, acceptKey } = options;
  const drag = touchLayout.dragStick;
  if (autoOnly && core.locked) {
    core.lockScheme(null);
    core.noteInput(coarse ? 'touch' : 'mouse');
  }
  const lang = inputLocale(options.locale ?? sdk?.user?.get?.()?.locale ?? doc.documentElement.lang);
  const text = { ...VIRTUAL_INPUT_TEXT[lang], ...(options.copy || {}) };
  const radius = touchLayout.radiusPx ?? 52;
  const safeBottom = touchLayout.safeBottomPx ?? 16;
  // Author defaults; the player's saved choice wins.
  if (core.loadStatus !== 'restored') core.setPrefs({ joystickMode: touchLayout.joystickMode, handedness: touchLayout.handedness });
  const defs = core.actions;
  const stickAction = Object.keys(defs).find((n) => defs[n].type === 'axis2d' && defs[n].touch === 'joystick') || null;
  const touchButtons = Object.keys(defs).filter((n) => defs[n].type === 'button' && defs[n].touch && defs[n].touch.kind === 'button');
  const swipes = Object.keys(defs).filter((n) => defs[n].type === 'swipe4');
  const pointers = Object.keys(defs).filter((n) => defs[n].type === 'pointer2d');
  const hasTouch = !!stickAction || touchButtons.length > 0;
  const localListeners = new Map();
  const cleanups = [];
  let lastEvent = null, destroyed = false;

  injectCss(doc);
  const root = el('div', 'hr-vi');
  root.lang = lang;
  if (win.getComputedStyle(container).position === 'static') container.style.position = 'relative';
  // A drag that starts on the container is the player's: left to itself, the browser scrolls with it
  // and cancels the pointer. Leave the card's own gesture policy alone.
  if ((stickAction || swipes.length || pointers.length) && win.getComputedStyle(container).touchAction === 'auto') {
    const { style } = container;
    const previous = style.touchAction;
    const priority = style.getPropertyPriority('touch-action');
    style.touchAction = 'none';
    cleanups.push(() => {
      if (style.touchAction === 'none' && !style.getPropertyPriority('touch-action')) {
        style.setProperty('touch-action', previous, priority);
      }
    });
  }
  container.appendChild(root);

  function el(tag, className, attrs = {}) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = v; else if (v !== null && v !== undefined) node.setAttribute(k, v);
    }
    return node;
  }
  function listen(target, type, fn, opts) { target.addEventListener(type, fn, opts); cleanups.push(() => target.removeEventListener(type, fn, opts)); }
  function emitLocal(event, payload) {
    lastEvent = event;
    for (const cb of localListeners.get(event) || []) { try { cb(payload); } catch { /* listener bug */ } }
    debug();
  }

  // ---- layout: which side the stick lives on and how high the bottom-left cluster sits
  function applyLayout() {
    const prefs = core.prefs();
    const right = prefs.handedness === 'right-stick';
    root.classList.toggle('hr-vi--right-stick', right);
    const base = `max(${safeBottom}px, calc(16px + env(safe-area-inset-bottom, 0px)))`;
    // Anything drawn at rest in the bottom-left corner (fixed stick, first-run stick hint,
    // right-handed buttons) sits above the host capsule. A floating stick follows the thumb.
    root.style.setProperty('--hr-vi-right-bottom', base);
    root.style.setProperty('--hr-vi-left-bottom', `max(${base}, ${CAPSULE_CLEAR_PX}px)`);
    root.style.setProperty('--hr-vi-d', `${radius * 2}px`);
    placeStickHome();
  }

  // ---- touch layer
  const touchLayer = el('div', 'hr-vi-touch');
  root.appendChild(touchLayer);
  const stick = el('div', 'hr-vi-stick', { 'aria-hidden': 'true' });
  const thumb = el('div', 'hr-vi-thumb');
  stick.appendChild(thumb);
  if (stickAction) touchLayer.appendChild(stick);
  const btnWrap = el('div', 'hr-vi-btns');
  touchLayer.appendChild(btnWrap);
  const btnEls = new Map();
  for (const name of touchButtons) {
    const t = defs[name].touch;
    const b = el('button', `hr-vi-btn hr-vi-btn--${t.slot || 'primary'}`, { type: 'button', 'aria-label': defs[name].label, 'aria-pressed': 'false', text: t.text || t.icon || defs[name].label });
    btnWrap.appendChild(b);
    btnEls.set(name, b);
    let pid = null;
    if (options.gamepad) cleanups.push(core.on('scheme:change', ({scheme}) => {
      if (scheme !== 'gamepad') return;
      pid = null;
      b.setAttribute('aria-pressed', 'false');
    }));
    listen(b, 'pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      core.noteInput(e.pointerType === 'touch' ? 'touch' : 'mouse');
      pid = e.pointerId; b.setPointerCapture?.(e.pointerId);
      core.setButton(name, true); b.setAttribute('aria-pressed', 'true');
    });
    const up = (e) => { if (e.pointerId !== pid) return; pid = null; core.setButton(name, false); b.setAttribute('aria-pressed', 'false'); };
    listen(b, 'pointerup', up); listen(b, 'pointercancel', up); listen(b, 'lostpointercapture', up);
    listen(b, 'contextmenu', (e) => e.preventDefault());
  }

  let stickPid = null, stickCenter = null, pendingDrag = null;
  function placeStickHome() {
    if (!stickAction) return;
    const prefs = core.prefs();
    const fixed = prefs.joystickMode === 'fixed';
    stick.classList.toggle('hr-vi-stick--fixed', fixed);
    if (stickPid !== null) return;
    const showIdle = !drag && !fixed && !prefs.seenStick;
    stick.classList.toggle('hr-vi-stick--idle', showIdle);
    stick.hidden = !fixed && !showIdle;
    const rightSide = prefs.handedness === 'right-stick';
    const side = 24 + radius;
    stick.style.left = rightSide ? `calc(100% - ${side}px)` : `${side}px`;
    stick.style.top = `calc(100% - ${radius}px - var(${rightSide ? '--hr-vi-right-bottom' : '--hr-vi-left-bottom'}))`;
  }
  function inStickHalf(x) {
    const w = container.clientWidth || 1;
    return core.prefs().handedness === 'right-stick' ? x >= w / 2 : x < w / 2;
  }
  function localPoint(e) { const r = container.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; }
  function moveStick(e) {
    const p = localPoint(e);
    let dx = p.x - stickCenter.x, dy = p.y - stickCenter.y;
    const d = Math.hypot(dx, dy);
    const full = d >= radius;
    if (full) { dx = (dx / d) * radius; dy = (dy / d) * radius; }
    thumb.style.transform = `translate(${dx}px, ${dy}px)`;
    stick.classList.toggle('hr-vi-stick--full', full);
    core.setStick(stickAction, dx / radius, dy / radius);
  }
  function startStick(e, center) {
    stickPid = e.pointerId; stickCenter = center;
    stick.hidden = false;
    stick.classList.remove('hr-vi-stick--idle');
    stick.classList.add('hr-vi-stick--active');
    stick.style.left = `${center.x}px`; stick.style.top = `${center.y}px`;
    if (!drag && !core.prefs().seenStick) core.setPrefs({ seenStick: true });
    moveStick(e);
  }
  function endStick() {
    stickPid = null; stickCenter = null;
    thumb.style.transform = '';
    stick.classList.remove('hr-vi-stick--active', 'hr-vi-stick--full');
    core.releaseStick(stickAction);
    placeStickHome();
  }

  function cancelDrag() {
    if (!drag && !options.gamepad) return;
    pendingDrag = null;
    if (stickPid !== null) endStick();
  }
  function release() {
    pad?.reset();
    cancelDrag();
    core.releaseAll();
  }
  function setEnabled(on) {
    if (!on) { pad?.reset(); cancelDrag(); }
    core.setEnabled(on);
  }

  // Swipes and pointer tracking for touches that are not on the stick or a button.
  const swipeStarts = new Map();
  const pointerState = { x: 0, y: 0, nx: 0, ny: 0, down: false };
  function trackPointer(e, down) {
    const target = pointers.length && defs[pointers[0]].target === 'canvas' ? container.querySelector('canvas') : null;
    const r = (target || container).getBoundingClientRect();
    pointerState.x = e.clientX - r.left; pointerState.y = e.clientY - r.top;
    pointerState.nx = r.width ? pointerState.x / r.width : 0; pointerState.ny = r.height ? pointerState.y / r.height : 0;
    if (down !== undefined) pointerState.down = down;
  }

  listen(container, 'pointerdown', (e) => {
    if (destroyed || root.contains(e.target) && !touchLayer.contains(e.target)) return;
    if (e.pointerType === 'touch') core.noteInput('touch');
    else if (e.pointerType === 'mouse') {
      core.noteInput('mouse');
      const code = e.button === 0 ? 'Mouse0' : e.button === 2 ? 'Mouse2' : e.button === 1 ? 'Mouse1' : null;
      if (code) core.keyDown(code, { target: e.target });
    }
    if (pointers.length) trackPointer(e, true);
    if (e.pointerType !== 'touch' || core.scheme !== 'touch' || !core.enabled) return;
    if (drag && e.isPrimary === false) { cancelDrag(); return; }
    if (stickAction && stickPid === null && core.prefs().joystickMode === 'floating') {
      const p = localPoint(e);
      // Leave the down event alone. The card can keep a tap or long press,
      // and decide once, at the threshold, whether the drag belongs to us.
      if (drag) {
        if (drag.region === 'all' || inStickHalf(p.x)) pendingDrag = { start: e, center: p };
      } else if (inStickHalf(p.x)) { startStick(e, { x: p.x, y: p.y }); return; }
    }
    if (swipes.length) swipeStarts.set(e.pointerId, localPoint(e));
  });
  listen(stick, 'pointerdown', (e) => {
    if (core.prefs().joystickMode !== 'fixed' || stickPid !== null) return;
    e.preventDefault(); e.stopPropagation();
    core.noteInput('touch');
    const r = stick.getBoundingClientRect(), c = container.getBoundingClientRect();
    startStick(e, { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top });
  });
  listen(win, 'pointermove', (e) => {
    if (pendingDrag?.start.pointerId === e.pointerId) {
      const { start, center } = pendingDrag;
      if (Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) >= (drag.thresholdPx ?? 10)) {
        pendingDrag = null;
        if (!drag.accept || drag.accept(start, e)) {
          swipeStarts.delete(e.pointerId);
          startStick(e, center);
        }
      }
    } else if (e.pointerId === stickPid) moveStick(e);
    if (pointers.length && (e.pointerType !== 'touch' || !swipeStarts.size || swipeStarts.has(e.pointerId))) trackPointer(e);
  });
  const pointerEnd = (e) => {
    if (pendingDrag?.start.pointerId === e.pointerId) pendingDrag = null;
    if (e.pointerId === stickPid) endStick();
    if (e.pointerType === 'mouse') {
      const code = e.button === 0 ? 'Mouse0' : e.button === 2 ? 'Mouse2' : e.button === 1 ? 'Mouse1' : null;
      if (code) core.keyUp(code);
    }
    if (pointers.length) trackPointer(e, false);
    const start = swipeStarts.get(e.pointerId);
    swipeStarts.delete(e.pointerId);
    if (!start || e.type === 'pointercancel') return;
    const p = localPoint(e), dx = p.x - start.x, dy = p.y - start.y;
    for (const name of swipes) {
      const threshold = defs[name].thresholdPx ?? 32;
      if (Math.hypot(dx, dy) < threshold) continue;
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
      emitLocal('swipe', { type: 'swipe', action: name, dir });
    }
  };
  listen(win, 'pointerup', pointerEnd);
  listen(win, 'pointercancel', pointerEnd);
  listen(container, 'contextmenu', (e) => { if (core.bindings() && Object.values(core.bindings()).some((v) => Array.isArray(v) && v.includes('Mouse2'))) e.preventDefault(); });

  // ---- keyboard
  let listening = null;
  listen(win, 'keydown', (e) => {
    if (destroyed) return;
    if (settingsOpen && core.scheme === 'gamepad') {
      if (e.code === 'Escape') { e.preventDefault(); closeSettings(); return; }
      listening = null;
      core.noteInput('key');
      return;
    }
    if (listening) {
      if (e.code !== 'Escape' && acceptKey && !acceptKey(e)) return;
      onListenKey(e);
      return;
    }
    if (settingsOpen) { if (e.code === 'Escape') { e.preventDefault(); closeSettings(); } return; }
    if (acceptKey && !acceptKey(e)) return;
    const changed = core.keyDown(e.code, { target: e.target, repeat: e.repeat });
    if (changed.length || (!isTextTarget(e.target) && isBound(e.code))) e.preventDefault();
  }, true);
  listen(win, 'keyup', (e) => { core.keyUp(e.code); });
  listen(win, 'blur', release);
  listen(doc, 'visibilitychange', () => { if (doc.hidden) release(); });
  function isBound(code) { return Object.values(core.bindings()).some((v) => (Array.isArray(v) ? v.includes(code) : Object.values(v).some((s) => s.includes(code)))); }

  // ---- key card (keyboard scheme)
  const keysCard = el('div', 'hr-vi-keys', { role: 'group', 'aria-label': text.keys });
  const keysPill = el('button', 'hr-vi-pill', { type: 'button' });
  root.appendChild(keysCard); root.appendChild(keysPill);
  let keysCollapsed = false, typing = false;
  function renderKeys() {
    const show = showKeyHints && core.scheme !== 'touch' && !settingsOpen;
    keysCard.hidden = !show || keysCollapsed || typing;
    keysPill.hidden = !show || (!keysCollapsed && !typing);
    keysPill.textContent = typing ? text.paused : text.keys;
    keysPill.setAttribute('aria-expanded', String(!keysCollapsed && !typing));
    if (keysCard.hidden) return;
    keysCard.replaceChildren();
    const head = el('div', 'hr-vi-keys__head');
    head.appendChild(el('span', '', { text: text.keys }));
    const hide = el('button', 'hr-vi-text-btn', { type: 'button', text: text.hide });
    hide.onclick = () => { keysCollapsed = true; renderKeys(); keysPill.focus(); };
    head.appendChild(hide);
    keysCard.appendChild(head);
    const rows = core.scheme === 'gamepad' ? core.hintRows().map(row => ({
      ...row, keys: row.actions.map(name => pad.hint(name)?.icon).filter(Boolean),
    })).filter(row => row.keys.length) : core.hintRows();
    for (const row of rows.slice(0, 5)) {
      const r = el('div', 'hr-vi-keys__row');
      r.appendChild(el('span', 'hr-vi-keys__name', { text: row.label }));
      const caps = el('span', 'hr-vi-keys__caps');
      for (const k of row.keys) caps.appendChild(el('kbd', 'hr-vi-cap', { text: k }));
      r.appendChild(caps);
      keysCard.appendChild(r);
    }
    const foot = el('div', 'hr-vi-keys__foot');
    const edit = el('button', 'hr-vi-link', { type: 'button', text: text.rebind });
    edit.onclick = () => openSettings();
    foot.appendChild(edit);
    keysCard.appendChild(foot);
  }
  keysPill.onclick = () => { if (typing) return; keysCollapsed = false; renderKeys(); };
  listen(doc, 'focusin', (e) => { const t = isTextTarget(e.target) && !root.contains(e.target); if (t !== typing) { typing = t; renderKeys(); } });
  listen(doc, 'focusout', () => { setTimeout(() => { const t = isTextTarget(doc.activeElement); if (t !== typing) { typing = t; renderKeys(); } }, 0); });

  function renderTouch() {
    touchLayer.hidden = !(hasTouch && core.scheme === 'touch');
  }

  // ---- settings layer
  let settingsOpen = false, layer = null, conflict = null, confirmReset = false, returnFocus = null, wasEnabled = true;
  function openSettings() {
    if (settingsOpen || destroyed) return;
    settingsOpen = true; returnFocus = doc.activeElement; wasEnabled = core.enabled;
    setEnabled(false);
    layer = el('div', 'hr-vi-layer');
    layer.addEventListener('pointerdown', (e) => { if (e.target === layer) closeSettings(); });
    root.appendChild(layer);
    renderSettings();
    layer.querySelector('button')?.focus();
    emitLocal('settings', { open: true });
    renderKeys();
  }
  function closeSettings() {
    if (!settingsOpen) return;
    pad?.reset();
    settingsOpen = false; listening = null; conflict = null; confirmReset = false;
    layer?.remove(); layer = null;
    core.setEnabled(wasEnabled);
    emitLocal('settings', { open: false });
    renderKeys();
    if (returnFocus && typeof returnFocus.focus === 'function' && doc.contains(returnFocus)) returnFocus.focus();
  }
  function seg(label, value, options, onPick) {
    const wrap = el('div');
    wrap.appendChild(el('p', 'hr-vi-section', { id: `hr-vi-${label}`, text: text[label] }));
    const group = el('div', 'hr-vi-seg', { role: 'radiogroup', 'aria-labelledby': `hr-vi-${label}` });
    for (const [v, key] of options) {
      const b = el('button', '', { type: 'button', role: 'radio', 'aria-checked': String(v === value), text: text[key] });
      b.onclick = () => { onPick(v); renderSettings(); };
      group.appendChild(b);
    }
    wrap.appendChild(group);
    return wrap;
  }
  function keycap(target, code, def, defaults) {
    const fixed = def.rebindable === false;
    const isListening = listening && listening.action === target.action && listening.dir === target.dir && listening.slot === target.slot;
    const cls = ['hr-vi-keycap'];
    if (fixed) cls.push('hr-vi-keycap--fixed');
    else if (isListening) cls.push('hr-vi-keycap--listening');
    else if (!code) cls.push('hr-vi-keycap--empty');
    if (!fixed && !isListening && code !== defaults) cls.push('hr-vi-keycap--changed');
    const b = el('button', cls.join(' '), { type: 'button' });
    if (isListening) { b.appendChild(el('span', '', { text: text.listening })); b.appendChild(el('small', '', { text: text.escCancel })); }
    else b.textContent = code ? keyLabel(code) : text.unset;
    if (fixed) { b.disabled = true; b.setAttribute('aria-label', `${keyLabel(code)} · ${text.locked}`); }
    else b.onclick = () => { listening = target; conflict = null; confirmReset = false; renderSettings(); layer.querySelector('.hr-vi-keycap--listening')?.focus(); };
    return b;
  }
  function renderSettings() {
    if (!layer) return;
    const prefs = core.prefs();
    const bindings = core.bindings(), defaults = core.defaults();
    const panel = el('div', 'hr-vi-panel', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'hr-vi-title' });
    const head = el('div', 'hr-vi-panel__head');
    head.appendChild(el('h2', '', { id: 'hr-vi-title', text: text.title, style: 'margin:0;font-size:inherit' }));
    const x = el('button', 'hr-vi-x', { type: 'button', 'aria-label': text.close, text: '✕' });
    x.onclick = closeSettings;
    head.appendChild(x);
    panel.appendChild(head);
    const body = el('div', 'hr-vi-panel__body');
    if (!autoOnly) body.appendChild(seg('scheme', core.locked || 'auto', [['auto', 'auto'], ['touch', 'touch'], ['kbm', 'kbm']], (v) => core.lockScheme(v === 'auto' ? null : v)));
    const showTouch = !autoOnly && core.scheme === 'touch' && hasTouch;
    if (core.scheme === 'gamepad') {
      const table = el('table', 'hr-vi-table');
      const head = el('tr');
      for (const title of [text.action, text.gamepad]) head.appendChild(el('th', '', { scope:'col', text:title }));
      table.appendChild(head);
      for (const name of Object.keys(pad.bindings())) {
        const row = el('tr');
        row.appendChild(el('td', '', { text:defs[name].label }));
        const cell = el('td');
        const waiting = listening?.pad === name;
        const key = el('button', 'hr-vi-keycap' + (waiting ? ' hr-vi-keycap--listening' : ''),
          { type:'button', text:waiting ? text.listening : pad.hint(name).icon });
        key.disabled = defs[name].rebindable === false;
        key.onclick = () => {
          listening = waiting ? null : { pad:name };
          confirmReset = false;
          renderSettings();
          layer.querySelector('.hr-vi-keycap--listening')?.focus();
        };
        cell.appendChild(key);
        row.appendChild(cell);
        table.appendChild(row);
      }
      body.appendChild(table);
    } else if (showTouch) {
      if (stickAction) body.appendChild(seg('stick', prefs.joystickMode, [['floating', 'floating'], ['fixed', 'fixed']], (v) => { core.setPrefs({ joystickMode: v }); applyLayout(); }));
      body.appendChild(seg('hand', prefs.handedness, [['left-stick', 'leftStick'], ['right-stick', 'rightStick']], (v) => { core.setPrefs({ handedness: v }); applyLayout(); }));
    } else {
      const table = el('table', 'hr-vi-table');
      const hr = el('tr');
      for (const h of ['action', 'primary', 'alt']) hr.appendChild(el('th', '', { scope: 'col', text: text[h] }));
      const thead = el('thead'); thead.appendChild(hr); table.appendChild(thead);
      const tbody = el('tbody');
      for (const [name, def] of Object.entries(defs)) {
        if (def.type !== 'button' && def.type !== 'axis2d') continue;
        const rows = def.type === 'axis2d' ? ['up', 'down', 'left', 'right'] : [null];
        for (const dir of rows) {
          const tr = el('tr');
          tr.appendChild(el('td', '', { text: dir ? `${def.label} · ${text[dir]}` : def.label }));
          for (const slot of [0, 1]) {
            const td = el('td');
            const code = dir ? bindings[name][dir][slot] : bindings[name][slot] ?? null;
            const dflt = dir ? defaults[name][dir][slot] : defaults[name][slot] ?? null;
            if (def.rebindable === false && !code) { tr.appendChild(td); continue; }
            td.appendChild(keycap({ action: name, dir, slot }, code, def, dflt));
            tr.appendChild(td);
          }
          tbody.appendChild(tr);
          if (conflict && conflict.target.action === name && conflict.target.dir === dir) {
            const cr = el('tr'); const cd = el('td', '', { colspan: '3' });
            const box = el('div', 'hr-vi-conflict', { role: 'alert' });
            const owner = defs[conflict.with[0].action];
            box.appendChild(el('span', 'hr-vi-conflict__text', { text: text.conflict.replace('{action}', owner?.label || conflict.with[0].action) }));
            const swap = el('button', 'hr-vi-pill-btn hr-vi-pill-btn--primary', { type: 'button', text: text.swap });
            swap.onclick = () => { core.rebind(conflict.target, conflict.code, 'swap'); conflict = null; renderSettings(); };
            // An empty alternate has no key to give back. In automatic mode
            // only offer override when every owner keeps a working key.
            const previous = dir ? bindings[name][dir] : bindings[name];
            if (!autoOnly || previous[conflict.target.slot]) box.appendChild(swap);
            if (conflict.with.every((o) => core.canOverride(o))) {
              const over = el('button', 'hr-vi-pill-btn', { type: 'button', text: text.override });
              over.onclick = () => { core.rebind(conflict.target, conflict.code, 'override'); conflict = null; renderSettings(); };
              box.appendChild(over);
            }
            const cancel = el('button', 'hr-vi-pill-btn', { type: 'button', text: text.cancel });
            cancel.onclick = () => { conflict = null; renderSettings(); };
            box.appendChild(cancel);
            cd.appendChild(box); cr.appendChild(cd); tbody.appendChild(cr);
          }
        }
      }
      table.appendChild(tbody);
      body.appendChild(table);
    }
    panel.appendChild(body);
    const foot = el('div', `hr-vi-panel__foot${showTouch ? ' hr-vi-panel__foot--end' : ''}`);
    if (!showTouch) {
      if (confirmReset) {
        foot.appendChild(el('span', '', { text: text.resetAsk }));
        const actionsWrap = el('span', '', { style: 'display:flex;gap:8px' });
        const no = el('button', 'hr-vi-pill-btn', { type: 'button', text: text.cancel });
        no.onclick = () => { confirmReset = false; renderSettings(); };
        const yes = el('button', 'hr-vi-pill-btn hr-vi-pill-btn--primary', { type: 'button', text: text.resetDo });
        yes.onclick = () => { core.resetBindings(); confirmReset = false; renderSettings(); };
        actionsWrap.append(no, yes);
        foot.appendChild(actionsWrap);
      } else {
        const reset = el('button', 'hr-vi-text-btn', { type: 'button', text: text.reset });
        reset.onclick = () => { confirmReset = true; listening = null; renderSettings(); };
        foot.appendChild(reset);
      }
    }
    if (!confirmReset) {
      const done = el('button', 'hr-vi-pill-btn hr-vi-pill-btn--primary', { type: 'button', text: text.done });
      done.onclick = closeSettings;
      foot.appendChild(done);
    }
    panel.appendChild(foot);
    // Keep Tab inside the dialog.
    panel.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || listening) return;
      const items = [...panel.querySelectorAll('button:not([disabled])')];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    const focusedIndex = layer.firstChild ? [...layer.querySelectorAll('button')].indexOf(doc.activeElement) : -1;
    layer.replaceChildren(panel);
    if (confirmReset && core.scheme === 'gamepad') foot.querySelector('button')?.focus();
    else if (autoOnly && conflict && !listening) panel.querySelector('.hr-vi-conflict button')?.focus();
    else if (focusedIndex >= 0 && !listening) (panel.querySelectorAll('button')[focusedIndex] || panel.querySelector('button'))?.focus();
  }
  function onListenKey(e) {
    e.preventDefault(); e.stopPropagation();
    if (e.code === 'Escape') { listening = null; renderSettings(); return; }
    if (e.repeat || !e.code) return;
    const target = listening;
    listening = null;
    const r = core.rebind(target, e.code);
    if (r.status === 'conflict') conflict = { target, code: e.code, with: r.with };
    renderSettings();
  }

  // Only games with a mapping poll. Keep the active dialog above the game,
  // even when the browser still grants Gamepad API access in a hidden frame.
  let activeFamily, lastFrame, blocked = false;
  const pad = options.gamepad && createPad(core, options.gamepad, ({ edges, family, map, dir }) => {
    if (family !== activeFamily) {
      activeFamily = family;
      renderKeys();
      if (settingsOpen) renderSettings();
      emitLocal('gamepad:change', { family });
    }
    const back = family === 'nintendo' ? 0 : 1;
    if (settingsOpen) {
      if (listening?.pad) {
        if (edges) {
          const index = Math.floor(Math.log2(edges));
          pad.bind(listening.pad, index);
          listening = null;
          renderSettings();
        }
      } else if (edges & (1 << back)) {
        if (confirmReset) { confirmReset = false; renderSettings(); }
        else closeSettings();
      } else if (edges & (1 << (1 - back))) {
        if (layer.contains(doc.activeElement)) doc.activeElement.click();
      } else if (dir) {
        const scope = confirmReset ? layer.querySelector('.hr-vi-panel__foot') : layer;
        const items = [...scope.querySelectorAll('button:not(:disabled)')];
        const at = items.indexOf(doc.activeElement);
        const delta = dir === 'up' || dir === 'left' ? -1 : 1;
        const item = items[(at + delta + items.length) % items.length];
        item?.focus({ preventScroll:true });
        item?.scrollIntoView({ block:'nearest' });
      }
      return true;
    }
    const field = doc.activeElement;
    if (isTextTarget(field)) {
      if (container.contains(field) && (edges & (1 << (map[options.gamepad.back] ?? back)))) {
        field.blur();
        pad.reset();
      }
      return true;
    }
    if (dir) emitLocal('navigate', { dir });
    return false;
  });
  if (pad) {
    const unavailable = () => {
      if (doc.hidden || !doc.hasFocus() || !container.isConnected || (!settingsOpen && !core.enabled)) return true;
      if (options.gamepad.accept && !options.gamepad.accept()) return true;
      const focus = doc.activeElement;
      if (focus && focus !== doc.body && focus !== doc.documentElement && !container.contains(focus)) return true;
      return [...doc.querySelectorAll('dialog[open],[aria-modal="true"]')].some(node =>
        (!container.contains(node) && !node.contains(container) || node.matches('[data-chat="alert-box"]')) && node.getClientRects().length);
    };
    let frame;
    function poll(time) {
      if (destroyed) return;
      frame = win.requestAnimationFrame(poll);
      const gap = time - lastFrame > 1000;
      lastFrame = time;
      if (unavailable()) {
        if (!blocked) pad.reset();
        blocked = true;
        return;
      }
      if (gap || blocked) pad.reset();
      blocked = false;
      let pads;
      try { pads = win.navigator.getGamepads?.(); } catch { /* denied by the embedding page */ }
      pad.update(pads ?? [], time);
    }
    listen(win, 'pagehide', release);
    listen(doc, 'focusin', e => { if (isTextTarget(e.target)) pad.reset(); });
    frame = win.requestAnimationFrame(poll);
    cleanups.push(() => win.cancelAnimationFrame(frame));
  }

  // ---- input monitor
  let monitor = null;
  function showMonitor(on) {
    if (on && !monitor) { monitor = el('div', 'hr-vi-monitor', { 'aria-hidden': 'true' }); root.appendChild(monitor); updateMonitor(); }
    if (!on && monitor) { monitor.remove(); monitor = null; }
  }
  function updateMonitor() {
    if (!monitor) return;
    const s = core.snapshot();
    const axes = Object.entries(s.axes).map(([k, v]) => `${k}(${v.x.toFixed(2)},${v.y.toFixed(2)})`);
    const buttons = Object.entries(s.buttons).filter(([, v]) => v).map(([k]) => k);
    monitor.textContent = [s.scheme, ...axes, buttons.length ? buttons.join('+') : '-', lastEvent || ''].join(' · ');
  }
  const debugListeners = new Set();
  function debug() {
    updateMonitor();
    if (!debugListeners.size) return;
    const snap = { ...core.snapshot(), lastEvent };
    for (const cb of debugListeners) { try { cb(snap); } catch { /* listener bug */ } }
  }
  for (const event of ['action', 'axis', 'scheme:change', 'bindings:change']) {
    cleanups.push(core.on(event, () => {
      lastEvent = event;
      if (event === 'scheme:change') {
        if (pad) { listening = null; conflict = null; confirmReset = false; }
        cancelDrag(); renderTouch(); renderKeys(); if (settingsOpen) renderSettings(); }
      if (event === 'bindings:change') renderKeys();
      debug();
    }));
  }

  applyLayout();
  renderTouch();
  renderKeys();

  function on(event, cb) {
    if (['swipe', 'settings', 'navigate', 'gamepad:change'].includes(event)) {
      if (!localListeners.has(event)) localListeners.set(event, new Set());
      localListeners.get(event).add(cb);
      return () => localListeners.get(event)?.delete(cb);
    }
    return core.on(event, cb);
  }

  function destroy() {
    if (destroyed) return;
    cancelDrag();
    closeSettings();
    destroyed = true;
    core.setEnabled(false);
    for (const off of cleanups.splice(0)) { try { off(); } catch { /* already gone */ } }
    debugListeners.clear(); localListeners.clear();
    root.remove();
  }

  return Object.freeze({
    get scheme() { return core.scheme; },
    axis: core.axis,
    pressed: core.pressed,
    pointer: (name) => (defs[name]?.type === 'pointer2d' ? { ...pointerState } : { x: 0, y: 0, nx: 0, ny: 0, down: false }),
    on,
    subscribeDebug(cb) { debugListeners.add(cb); return () => debugListeners.delete(cb); },
    openSettings, closeSettings,
    resetBindings() { pad?.reset(); core.resetBindings(); },
    padHint: name => pad?.hint(name) ?? null,
    padBindings: () => pad?.bindings() ?? {},
    rebindPad: (name, index) => pad?.bind(name, index) ?? false,
    customized: () => !!pad?.customized() || JSON.stringify(core.bindings()) !== JSON.stringify(core.defaults()),
    bindings: core.bindings,
    setEnabled,
    showMonitor,
    destroy,
  });
}
