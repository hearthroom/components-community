// The "Back to game" entry the engine adapters show by default. Back closes the stage and the engine
// puts its canvas away; in a card without a game-barrier nothing else leads into the game again.
//
// It looks and reads exactly like game-barrier's entry (a test compares the two), but game-barrier does
// not import it: the engines bundle this file, so a card gets the entry by updating its engine alone.
// For the same reason a barrier is recognised by the style tag every published game-barrier leaves in
// the page, not by a new handshake that older ones would not answer.

export const RETURN_TEXT = {
  'zh-Hant': { resume: '回到遊戲', resumeFailed: '沒能回到遊戲，請再試一次。' },
  'zh-Hans': { resume: '回到游戏', resumeFailed: '没能回到游戏，请再试一次。' },
  en: { resume: 'Back to game', resumeFailed: "Couldn't get back to the game. Try again." },
  ja: { resume: 'ゲームに戻る', resumeFailed: 'ゲームに戻れませんでした。もう一度お試しください。' },
  ko: { resume: '게임으로', resumeFailed: '게임으로 돌아가지 못했어요. 다시 시도해 주세요.' },
};

export function returnLocale(locale) {
  const key = String(locale || '');
  if (RETURN_TEXT[key]) return key;
  const base = key.split(/[-_]/)[0].toLowerCase();
  if (base === 'zh') return /hans|cn|sg/i.test(key) ? 'zh-Hans' : 'zh-Hant';
  return RETURN_TEXT[base] ? base : 'en';
}

// Not game-barrier's id: with that one taken, a barrier made later would skip its own styles.
const CSS_ID = 'hr-engine-return-css';
const BARRIER_CSS_ID = 'hr-game-barrier-css';
export const RETURN_CSS = `
.hr-game-resume{flex:none;padding:8px 12px;border-top:1px solid var(--chat-border);background:var(--chat-bg);color:var(--chat-text)}
.hr-game-resume__fail{display:flex;align-items:center;gap:6px;margin:0 0 6px;font-size:13px;color:var(--chat-text)}
.hr-game-resume__fail::before{content:'';flex:none;width:8px;height:8px;border-radius:50%;background:var(--chat-danger,#e5484d)}
.hr-game-resume__btn{display:flex;align-items:center;justify-content:center;gap:8px;box-sizing:border-box;width:100%;min-height:44px;padding:0 18px;border-radius:999px;border:1px solid color-mix(in srgb,var(--chat-accent) 55%,transparent);background:color-mix(in srgb,var(--chat-accent) 14%,var(--chat-bg));color:var(--chat-text);font:inherit;cursor:pointer}
.hr-game-resume__btn:disabled{cursor:default}
.hr-game-resume__btn:focus-visible{outline:2px solid var(--chat-accent);outline-offset:2px}
.hr-game-resume__btn svg{flex:none;width:20px;height:20px}
.hr-game-resume__btn[aria-busy="true"] svg{animation:hr-game-resume-spin .9s linear infinite}
.hr-game-resume:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-game-resume:lang(ko){word-break:keep-all}
@media (min-width:700px){.hr-game-resume__btn{width:auto}}
@media (prefers-reduced-motion:reduce){.hr-game-resume__btn[aria-busy="true"] svg{animation:none}}
@keyframes hr-game-resume-spin{to{transform:rotate(360deg)}}`;

export const PAD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 3.2a2.4 2.4 0 0 1-4.2 1.1L14.6 15H9.4l-1.6 1.8a2.4 2.4 0 0 1-4.2-1.1L3 12.5A4 4 0 0 1 7 8z"/><path d="M8 10.5v3M6.5 12h3"/><path d="M15.5 11.5h.01M17.5 13h.01"/></svg>';
export const SPIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.6"/></svg>';

/**
 * @param {object} o
 * @param {object} [o.sdk]
 * @param {boolean} [o.enabled] false: the card has its own way back
 * @param {(target: HTMLElement, ...args: any[]) => Promise<void>} o.mount  the engine's own mount
 * @param {() => void} o.unmount    the engine's own teardown
 * @param {() => boolean} o.mounted whether an engine is up, loading included
 */
export function createReturnEntry({ sdk, enabled = true, mount, unmount, mounted }) {
  const stage = sdk && sdk.stage;
  const on = enabled !== false && !!stage && typeof sdk.on === 'function';
  let last = null;     // the mount to repeat: { target, args, mode, running }
  let bar = null;
  let turn = 0;        // every open, close and press; a wait that finds it changed is out of date
  let closed = false;  // the platform closed the stage and nobody has come back yet
  let pressed = false;
  let listening = false;

  function hide() {
    if (bar) bar.remove();
    bar = null;
    pressed = false;
  }

  function show(failed) {
    hide();
    if (!last || stage.visible() || document.getElementById(BARRIER_CSS_ID)) return;
    const box = stage.el();
    if (!box || !box.contains(last.target)) return; // the card has put something else on its stage
    if (!document.getElementById(CSS_ID)) {
      const style = document.createElement('style');
      style.id = CSS_ID;
      style.textContent = RETURN_CSS;
      document.head.append(style);
    }
    const user = sdk.user && sdk.user.get ? sdk.user.get() : null;
    const lang = returnLocale(user && user.locale);
    bar = document.createElement('div');
    bar.className = 'hr-game-resume';
    bar.lang = lang;
    if (failed) {
      const fail = document.createElement('p');
      fail.className = 'hr-game-resume__fail';
      fail.textContent = RETURN_TEXT[lang].resumeFailed;
      fail.setAttribute('role', 'alert');
      bar.append(fail);
    }
    const button = document.createElement('button');
    button.className = 'hr-game-resume__btn';
    button.type = 'button';
    button.innerHTML = PAD_ICON;
    button.append(RETURN_TEXT[lang].resume);
    button.addEventListener('click', press);
    bar.append(button);
    const composer = document.querySelector('[data-chat="composer"]');
    if (composer && composer.parentNode) composer.before(bar);
    else (document.querySelector('[data-chat="root"]') || document.body).append(bar);
    button.focus({ preventScroll: true });
  }

  function run(it) {
    it.running = mount(it.target, ...it.args);
    return it.running;
  }

  async function press() {
    if (pressed || !last) return;
    pressed = true;
    closed = false;
    const mine = ++turn, it = last;
    const button = bar.querySelector('button');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.firstElementChild.outerHTML = SPIN_ICON;
    try {
      stage.open(it.mode); // before the mount, which sizes its canvas from the open stage
      if (!stage.el().contains(it.target)) throw new Error('The stage no longer holds the game');
      await (mounted() ? it.running : run(it));
    } catch (error) {
      if (mine !== turn) return;
      console.warn('[engine] return failed', error);
      unmount();
      stage.close();
      show(true);
      return;
    }
    if (mine !== turn) return;
    if (!stage.visible()) { unmount(); show(false); return; } // the card closed it meanwhile
    hide();
    const canvas = it.target.querySelector('canvas');
    if (canvas) canvas.focus({ preventScroll: true });
  }

  function listen() {
    if (listening) return;
    listening = true;
    // Decided after every listener has had its turn: the card's own may put the engine away or mount
    // it again, and turning to another chat closes the stage just before it says so.
    sdk.on('stage:close', () => {
      if (!last || stage.visible()) return;
      const mine = ++turn;
      closed = true;
      queueMicrotask(() => { if (mine === turn) show(false); });
    });
    sdk.on('conversation:switch', () => {
      if (!closed && !bar) return;
      forget();
    });
    sdk.on('dispose', forget);
  }

  function forget() {
    turn++;
    last = null;
    hide();
  }

  return {
    /** The platform closed the stage while the engine was still loading. */
    get closed() { return closed; },
    /** The card mounts the engine. */
    async mount(target, ...args) {
      if (!on) return mount(target, ...args);
      hide();
      closed = false;
      const mine = ++turn, box = stage.el();
      const it = last = { target, args, mode: box && box.getAttribute && box.getAttribute('data-stage') === 'content' ? 'content' : 'full' };
      listen();
      try {
        await run(it);
      } catch (error) {
        if (mine === turn) forget(); // it never worked, so there is nothing to go back to
        throw error;
      }
    },
    /** The card puts the engine away itself: what comes next is the card's to show. */
    forget,
  };
}
