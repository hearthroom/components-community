// official/game-barrier: the two player barriers and the "back to game" entry that
// every game card shows the same way.
//   A  - the site cannot run this card (a required capability is missing): a full
//        stage panel with no buttons; the host's back button is the way out.
//   B1 - a main-chat step was refused and confirmed unsent: a dialog with "try again"
//        (the card re-quotes and confirms the cost itself) and "back to game".
//   B2 - a main-chat step whose outcome cannot be confirmed: same dialog, no retry,
//        and it never says nothing was charged.
// Context steps never raise a barrier; the card keeps its own status line for them.
// Colours come from the sandbox shell's --chat-* variables so a card's own palette
// overrides reach the barrier too. The copy is the signed five-language wording.
//   R  - this chat has no game save after a rewind, fork or chat switch: a dialog that
//        rebuilds progress from the chat history only when pressed, or starts a new game.
//   Strip - a forked chat with earlier progress in its history but no save here: the game
//        starts as new, and a quiet strip above the composer offers the same restore.

const TEXT = {
  "zh-Hant": { errorCode: "錯誤代碼 {code}", close: "回到對話", title: "這一步沒有完成", notCharged: "沒有扣積分。", unsure: "是否扣積分以對話紀錄為準。", hint: "開著 Agent 模式的話，先關掉再試。", step1: "打開模型選單", step2: "在底部關閉 Agent", retry: "再試一次", resume: "回到遊戲", resumeFailed: "沒能回到遊戲，請再試一次。", siteTitle: "目前無法遊玩", siteBody: "這段對話現在不能使用遊戲裡的 AI，所以這張卡暫時玩不了。", missingTitle: "找不到這段對話的遊戲存檔", missingBody: "這段對話的紀錄可以用來重新算出進度，也可以開新的一局。還原不會扣積分。", restore: "從對話紀錄還原", restoring: "正在還原…", restoreFailed: "這段對話的紀錄裡沒有可還原的遊戲進度。", newGame: "開新的一局", restoreHint: "這段對話有先前的進度", unverified: "暫時無法確認遊戲進度，請重新整理網\u2060頁，或回到對話後再進入這張卡片。", reading: "正在讀取這段對話的遊戲進度…", unreadTitle: "暫時讀不到這段對話的進度", unreadBody: "網路恢復時會自動再讀一次。", unreadNew: "也可以先開新的一局，這段對話原有的存檔不會被改動。讀到進度之前，新的一局不能用 AI，關掉頁面也不會保留。", readAgain: "重試", readingAgain: "正在讀取…" },
  "zh-Hans": { errorCode: "错误代码 {code}", close: "回到对话", title: "这一步没有完成", notCharged: "没有扣积分。", unsure: "是否扣积分以对话记录为准。", hint: "开着 Agent 模式的话，先关掉再试。", step1: "打开模型菜单", step2: "在底部关闭 Agent", retry: "再试一次", resume: "回到游戏", resumeFailed: "没能回到游戏，请再试一次。", siteTitle: "目前无法游玩", siteBody: "这段对话现在不能使用游戏里的 AI，所以这张卡暂时玩不了。", missingTitle: "找不到这段对话的游戏存档", missingBody: "这段对话的记录可以用来重新算出进度，也可以开新的一局。还原不会扣积分。", restore: "从对话记录还原", restoring: "正在还原…", restoreFailed: "这段对话的记录里没有可还原的游戏进度。", newGame: "开新的一局", restoreHint: "这段对话有先前的进度", unverified: "暂时无法确认游戏进度，请刷新网\u2060页，或回到对话后再进入这张卡片。", reading: "正在读取这段对话的游戏进度…", unreadTitle: "暂时读不到这段对话的进度", unreadBody: "网络恢复时会自动再读一次。", unreadNew: "也可以先开新的一局，这段对话原有的存档不会被改动。读到进度之前，新的一局不能用 AI，关掉页面也不会保留。", readAgain: "重试", readingAgain: "正在读取…" },
  "en": { errorCode: "Error code {code}", close: "Back to chat", title: "This step didn't finish", notCharged: "Nothing was charged.", unsure: "Check the chat history to see whether it was charged.", hint: "If Agent mode is on, turn it off and try again.", step1: "Open the model menu", step2: "Turn off Agent at bottom", retry: "Try again", resume: "Back to game", resumeFailed: "Couldn't get back to the game. Try again.", siteTitle: "Can't play right now", siteBody: "This chat can't run the game's AI right now, so this card can't be played.", missingTitle: "No game save found for this chat", missingBody: "The chat history can rebuild your progress, or you can start a new run. Restoring doesn't cost credits.", restore: "Restore from chat history", restoring: "Restoring…", restoreFailed: "This chat's history has no game progress to restore.", newGame: "Start a new run", restoreHint: "Earlier progress found", unverified: "Can't confirm the game progress right now. Reload the page, or go back to the chat and reopen this card.", reading: "Loading this chat’s game progress…", unreadTitle: "Can’t load this chat’s progress", unreadBody: "It tries again automatically when you’re back online.", unreadNew: "You can also start a new run; existing saves stay as they are. Until progress loads, it has no AI and is lost if you close the page.", readAgain: "Retry", readingAgain: "Loading…" },
  "ja": { errorCode: "エラーコード {code}", close: "会話に戻る", title: "完了できませんでした", notCharged: "ポイントは減っていません。", unsure: "消費の有無は会話履歴で確認できます。", hint: "Agentモードがオンなら、オフにしてからもう一度。", step1: "モデル選択を開く", step2: "下部のAgentをオフ", retry: "もう一度", resume: "ゲームに戻る", resumeFailed: "ゲームに戻れませんでした。もう一度お試しください。", siteTitle: "今は遊べません", siteBody: "この会話では現在ゲーム内の AI を使えないため、このカードは遊べません。", missingTitle: "この会話のゲームのセーブデータが見つかりません", missingBody: "会話履歴から進行状況を復元することも、新しいゲームをはじめることもできます。復元でポイントは減りません。", restore: "会話履歴から復元", restoring: "復元しています…", restoreFailed: "この会話の履歴に、復元できるゲームの進行状況がありません。", newGame: "新しいゲームをはじめる", restoreHint: "以前の進行状況があります", unverified: "現在、ゲームの進行状況を確認できません。ページを再読み込みするか、会話に戻ってからこのカードを開き直してください。", reading: "この会話のゲームの進行状況を読み込み中…", unreadTitle: "この会話の進行状況をまだ読み込めません", unreadBody: "接続が戻ると自動でもう一度読み込みます。", unreadNew: "新しいゲームも始められます。既存のセーブは変わりません。読み込めるまで AI は使えず、閉じると新しいゲームは残りません。", readAgain: "再試行", readingAgain: "読み込み中…" },
  "ko": { errorCode: "오류 코드 {code}", close: "대화로 돌아가기", title: "끝내지 못했어요", notCharged: "포인트는 차감되지 않았어요.", unsure: "차감 여부는 대화 기록을 확인하세요.", hint: "Agent 모드가 켜져 있으면 끄고 다시 시도하세요.", step1: "모델 메뉴 열기", step2: "아래 Agent 끄기", retry: "다시 시도", resume: "게임으로", resumeFailed: "게임으로 돌아가지 못했어요. 다시 시도해 주세요.", siteTitle: "지금은 못 해요", siteBody: "이 대화에서는 지금 게임 속 AI를 쓸 수 없어서 이 카드를 플레이할 수 없어요.", missingTitle: "이 대화의 게임 저장 데이터를 찾지 못했어요", missingBody: "대화 기록으로 진행 상황을 다시 계산하거나 새 판을 시작할 수 있어요. 복원해도 포인트는 차감되지 않아요.", restore: "대화 기록에서 복원", restoring: "복원하는 중…", restoreFailed: "이 대화 기록에는 복원할 수 있는 게임 진행 상황이 없어요.", newGame: "새 판 시작", restoreHint: "이전 진행 상황이 있어요", unverified: "지금은 게임 진행 상황을 확인할 수\u00a0없어요. 페이지를 새로고침하거나 대화로 돌아간 뒤 이 카드를 다시 여세요.", reading: "이 대화의 게임 진행 상황을 불러오는 중…", unreadTitle: "이 대화의 진행 상황을 못 불러왔어요", unreadBody: "다시 연결되면 자동으로 한 번 더 불러와요.", unreadNew: "새 판을 시작할 수도 있어요. 기존 저장은 그대로예요. 불러오기 전에는 새 판에서 AI를 쓸 수 없고, 페이지를 닫으면 남지 않아요.", readAgain: "다시 시도", readingAgain: "불러오는 중…" },
};

import { errorCode, keyOfRow } from '../../game-turn-ux/src/errors.mjs';

// Same mapping as the sandbox shell: zh with hans/cn/sg is Simplified, other zh is
// Traditional, then the base language, then English.
export function barrierLocale(locale) {
  const key = String(locale || '');
  if (TEXT[key]) return key;
  const base = key.split(/[-_]/)[0].toLowerCase();
  if (base === 'zh') return /hans|cn|sg/i.test(key) ? 'zh-Hans' : 'zh-Hant';
  return TEXT[base] ? base : 'en';
}

export const BARRIER_TEXT = TEXT;

const CSS = `
.hr-game-barrier{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--chat-modal-text)}
.hr-game-barrier--site{background:var(--chat-modal-bg);outline:none}
/* Another chat's game must not be seen while this one is read: a solid cover. */
.hr-game-barrier--reading{background:var(--chat-modal-bg);outline:none}
.hr-game-barrier--reading .hr-game-barrier__box{align-items:center;padding:4px;text-align:center}
.hr-game-barrier--reading .hr-game-barrier__icon svg{animation:hr-game-resume-spin .9s linear infinite}
@media (prefers-reduced-motion:reduce){.hr-game-barrier--reading .hr-game-barrier__icon svg{animation:none}}
.hr-game-barrier--step{background:color-mix(in srgb,var(--chat-modal-bg) 72%,transparent)}
.hr-game-barrier .hr-game-barrier__box{display:flex;flex-direction:column;gap:12px;box-sizing:border-box;width:min(360px,100%);max-height:100%;overflow:auto}
.hr-game-barrier--site .hr-game-barrier__box{align-items:center;padding:4px;text-align:center}
.hr-game-barrier--step .hr-game-barrier__box{padding:20px;border:1px solid var(--chat-border);border-radius:16px;background:var(--chat-modal-bg,var(--chat-modal-surface));box-shadow:0 12px 32px rgba(0,0,0,.28)}
.hr-game-barrier__icon{display:flex;align-items:center;justify-content:center;width:56px;height:56px;border-radius:50%;background:color-mix(in srgb,var(--chat-modal-muted) 18%,transparent);color:var(--chat-modal-muted)}
.hr-game-barrier__icon svg{width:28px;height:28px}
.hr-game-barrier .hr-game-barrier__box .hr-game-barrier__title{margin:0;font-family:inherit;font-size:18px;font-weight:600;line-height:1.35;letter-spacing:normal}
.hr-game-barrier .hr-game-barrier__box .hr-game-barrier__text{margin:0;font-family:inherit;letter-spacing:normal;color:var(--chat-modal-text);text-wrap:balance}
.hr-game-barrier__hint{margin:0;font-size:14px;font-weight:600;text-wrap:balance}
.hr-game-barrier .hr-game-barrier__box .hr-game-barrier__code{margin:0;font-size:12px;line-height:1.4;color:var(--chat-modal-muted);font-variant-numeric:tabular-nums;user-select:text;-webkit-user-select:text}
.hr-game-barrier__steps{margin:-4px 0 0;padding:0 0 0 1.4em;font-size:14px}
.hr-game-barrier__steps li{padding:2px 0}
.hr-game-barrier__actions{display:flex;flex-direction:column;gap:8px;margin-top:4px}
.hr-game-barrier .hr-game-barrier__btn{box-sizing:border-box;width:100%;min-height:44px;padding:0 16px;border-radius:999px;font:inherit;font-weight:600;cursor:pointer}
/* The shell has no on-accent variable and white on the light accent is under 3:1, so the
   primary label is the one fixed colour here (6.7-7.0:1 on both default accents). */
.hr-game-barrier .hr-game-barrier__btn--primary{border:0;background:var(--chat-modal-accent);color:#17171c}
.hr-game-barrier .hr-game-barrier__btn--secondary{border:1px solid var(--chat-modal-btn-border,var(--chat-border));background:var(--chat-modal-btn-bg,transparent);color:var(--chat-modal-text)}
.hr-game-barrier .hr-game-barrier__btn:disabled{opacity:.6;cursor:default}
.hr-game-barrier .hr-game-barrier__btn--secondary:disabled{color:var(--chat-modal-muted)}
.hr-game-barrier .hr-game-barrier__btn:focus-visible{outline:2px solid var(--chat-modal-accent);outline-offset:2px}
.hr-game-barrier:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-game-barrier:lang(ko){word-break:keep-all}
.hr-game-resume{flex:none;padding:8px 12px;border-top:1px solid var(--chat-border);background:var(--chat-bg);color:var(--chat-text)}
.hr-game-resume__fail{display:flex;align-items:center;gap:6px;margin:0 0 6px;font-size:13px;color:var(--chat-text)}
/* The shell has no warning colour; the dot only marks the line, the text and
   role=alert carry the meaning. Replace it once the shell adds a variable. */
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
@keyframes hr-game-resume-spin{to{transform:rotate(360deg)}}
/* Close button: the card's own class sets its shape (size, border, background), so these stay at zero specificity,
   in the shared component layer: a component that styles the button (the game HUD) or any unlayered card rule wins. */
@layer hr-comp{
:where(.hr-game-close){position:relative;display:inline-flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;min-width:36px;min-height:36px;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;cursor:pointer}
:where(.hr-game-close) svg{flex:none;width:20px;height:20px}
:where(.hr-game-close)::before{content:'';position:absolute;left:50%;top:50%;width:max(100%,44px);height:max(100%,44px);transform:translate(-50%,-50%)}
:where(.hr-game-close):focus-visible{outline:2px solid var(--chat-accent,currentColor);outline-offset:2px}
}
/* Two classes: card-wide button rules (.card button) must not reshape the panel's button. */
:has(> .hr-game-barrier) .hr-game-close:not(.hr-game-barrier__close){visibility:hidden}
.hr-game-barrier .hr-game-barrier__close{position:absolute;top:12px;left:12px;width:36px;height:36px;min-width:0;min-height:0;margin:0;padding:0;border:1px solid color-mix(in srgb,currentColor 35%,transparent);border-radius:10px;background:none;color:inherit;box-shadow:none}
.hr-game-resume--hint{position:absolute;z-index:15;left:0;right:0;top:var(--hr-game-strip-top,0px);display:flex;flex-wrap:nowrap;align-items:center;gap:10px;border-top:0;border-bottom:1px solid var(--chat-border)}
.hr-game-resume__hint{flex:1 1 0;min-width:0;margin:0;color:var(--chat-text);text-wrap:balance;overflow-wrap:anywhere}
.hr-game-resume--hint .hr-game-resume__btn{flex:none;width:auto;padding:0 14px;white-space:nowrap}
.hr-game-resume__note{flex:1 1 100%;margin:0;font-size:13px;color:var(--chat-modal-muted,var(--chat-text))}`;

const PAD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M7 8h10a4 4 0 0 1 4 4.5l-.6 3.2a2.4 2.4 0 0 1-4.2 1.1L14.6 15H9.4l-1.6 1.8a2.4 2.4 0 0 1-4.2-1.1L3 12.5A4 4 0 0 1 7 8z"/><path d="M8 10.5v3M6.5 12h3"/><path d="M15.5 11.5h.01M17.5 13h.01"/></svg>';
const SPIN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.6"/></svg>';
const BACK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 5.5L8 12l6.5 6.5"/></svg>';
const SITE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>';

let seq = 0;
// A chat whose records do not come is asked for again this often; the panel comes after these, then
// it goes on slowly. A chat that answers within COVER_AFTER_MS never shows the cover.
const READ_DELAYS_MS = [500, 1500, 3000];
const READ_SLOW_MS = 10_000;
const COVER_AFTER_MS = 250;
// One read may take this long before the player is told and can ask again; it goes on meanwhile.
const READ_LONG_MS = 8_000;
// After this long without an answer the player may start a new game instead of waiting on.
const NEW_GAME_AFTER_MS = 20_000;

function node(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text != null) n.textContent = text;
  return n;
}

function injectCss() {
  if (document.getElementById('hr-game-barrier-css')) return;
  const style = document.createElement('style');
  style.id = 'hr-game-barrier-css';
  style.textContent = CSS;
  document.head.append(style);
}

/**
 * @param {object} o
 * @param {object} o.sdk       the sandbox sdk
 * @param {object} o.game      the game-core instance
 * @param {HTMLElement} o.root the card's stage root; panels are drawn inside it and it is
 *                             put back into the stage when the player returns
 * @param {() => Promise<void>|void} o.mount   mounts the engine again after a return
 * @param {() => void} o.unmount               unmounts the engine
 * @param {() => Promise<void>} [o.onRetry]    re-quotes the unsent step, confirms the cost
 *                                             with the player and runs it
 * @param {() => boolean|void} [o.onNewGame] starts a new game (return false when the
 *                                     core refuses, i.e. game.save.startNew() is false); with it the barrier answers
 *                                     save:missing after the first mount with case R
 * @param {() => boolean} [o.canRestore] the card's own guard: false keeps R away (R also
 *                                       stays away while game.locked is set)
 * @param {(height: number) => void} [o.onStripChange] the fork strip appeared (its height)
 *                                     or went away (0); resize your engine after
 *                                     moving content by --hr-game-strip-h
 * @param {string[]} [o.needs] capabilities without which the card cannot be played
 * @param {object} [o.text]    overrides for the barrier copy
 * @param {string} [o.errorPrefix] the short code's prefix on each panel (default HR, as game-turn-ux)
 * @param {number} [o.historyWaitMs] the longest whenPlayable() waits for the first load's
 *                                    history answer before it counts as unknown
 * @param {number} [o.pollMs]  how often the needed capabilities are read again: the host
 *                             can switch contexts on or off while the page is open
 */
export function createBarrier({ sdk, game, root, mount, unmount, onRetry, onNewGame, canRestore, onStripChange, needs = ['contexts'], text, errorPrefix = 'HR', pollMs = 2000, historyWaitMs = 3000 } = {}) {
  const lang = barrierLocale(sdk?.user?.get?.()?.locale);
  const t = { ...TEXT[lang], ...(text || {}) };
  const offs = [];
  let disposed = false;
  let blocked = false;
  let ready = false;
  let notSent = false;
  let notSentRow = null;
  let panel = null;
  let resume = null;
  let playable = null;
  let release = () => {};

  injectCss();
  if (!root.hasAttribute('tabindex')) root.tabIndex = -1;

  function clearPanel() {
    if (panel) { panel.remove(); panel = null; }
  }

  // The same short code game-turn-ux shows, so a player can quote either one in a report.
  const codeLine = (key) => node('p', 'hr-game-barrier__code', t.errorCode.replace('{code}', errorCode(key, errorPrefix)));

  function block(capability) {
    if (blocked || disposed) return;
    blocked = true;
    poll();
    playable = new Promise((resolve) => { release = resolve; });
    clearPanel();
    hideResume();
    hideHint();
    // Lost while playing: put the engine and its sound away under the panel.
    if (ready) { try { unmount(); } catch { /* nothing mounted */ } }
    panel = node('div', 'hr-game-barrier hr-game-barrier--site');
    panel.lang = lang;
    panel.setAttribute('role', 'alert');
    panel.tabIndex = -1;
    const box = node('div', 'hr-game-barrier__box');
    const icon = node('div', 'hr-game-barrier__icon');
    icon.innerHTML = SITE_ICON;
    const back = backButton();
    const missingKey = (capability ?? needs.find((name) => !(game.capabilities || {})[name])) === 'saves' ? 'saves_missing' : 'contexts_missing';
    box.append(icon, node('h2', 'hr-game-barrier__title', t.siteTitle), node('p', 'hr-game-barrier__text', t.siteBody), codeLine(missingKey), back);
    panel.append(box);
    root.append(withClose(panel));
    back.focus({ preventScroll: true });
  }

  // The capability came back (the host switched it on): drop the panel, let a waiting
  // card continue, and bring a game that was already running back on screen.
  function unblock() {
    if (!blocked || disposed) return;
    blocked = false;
    clearPanel();
    release();
    redrawReading();
    if (ready) {
      if (sdk.stage.visible()) Promise.resolve().then(mount).then(() => { redrawReading(); if (wantRestore && !blocked && !disposed) showRestore(); }).catch((error) => { console.warn('[game-barrier] remount failed', error); showResume(true); });
      else showResume(false);
    }
  }

  const missing = () => { const caps = game.capabilities || {}; return needs.some((name) => !caps[name]); };

  function closeStep() {
    if (panel && !blocked) clearPanel();
    if (!blocked) root.focus?.({ preventScroll: true });
  }

  // notCharged: the step was confirmed unsent. canRetry also needs the card's onRetry.
  // row: the main-chat row behind it, for the code (unknown outcome when absent).
  function showStep(notCharged, row) {
    const canRetry = notCharged && typeof onRetry === 'function';
    if (blocked || disposed) return;
    clearPanel();
    const id = 'hr-game-barrier-' + (++seq);
    panel = node('div', 'hr-game-barrier hr-game-barrier--step');
    panel.lang = lang;
    panel.dataset.barrier = notCharged ? 'b1' : 'b2';
    const box = node('div', 'hr-game-barrier__box');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', id + '-title');
    box.setAttribute('aria-describedby', id + '-body');
    const title = node('h2', 'hr-game-barrier__title', t.title);
    title.id = id + '-title';
    const body = node('p', 'hr-game-barrier__text', notCharged ? t.notCharged : t.unsure);
    body.id = id + '-body';
    const steps = node('ol', 'hr-game-barrier__steps');
    steps.append(node('li', '', t.step1), node('li', '', t.step2));
    const actions = node('div', 'hr-game-barrier__actions');
    const back = node('button', 'hr-game-barrier__btn ' + (canRetry ? 'hr-game-barrier__btn--secondary' : 'hr-game-barrier__btn--primary'), t.resume);
    back.type = 'button';
    back.addEventListener('click', closeStep);
    if (canRetry) {
      const again = node('button', 'hr-game-barrier__btn hr-game-barrier__btn--primary', t.retry);
      again.type = 'button';
      again.addEventListener('click', retry);
      actions.append(again);
    }
    actions.append(back);
    const key = row ? keyOfRow(row) : 'result_unknown';
    box.append(title, body, node('p', 'hr-game-barrier__hint', t.hint), steps, codeLine(key === 'other' ? (notCharged ? 'main_not_sent' : 'result_unknown') : key), actions);
    panel.append(box);
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeStep(); } });
    root.append(panel);
    actions.firstElementChild.focus({ preventScroll: true });
  }

  // R: reading the chat history happens only on the press (it is the player's choice,
  // never automatic). A failed restore emits save:missing again; restoring ignores it.
  // wantRestore keeps R across the site panel (A); chat ties a running restore to the
  // chat it started in, so its result never lands on the next chat's screen.
  let restoring = false;
  // The restore the player pressed could not read the records: not the same as finding nothing in them.
  let cutShort = false;
  let wantRestore = false;
  let restoreFailed = false;
  let chat = 0;
  function showRestore() {
    if (disposed || typeof onNewGame !== 'function' || game.locked) return;
    if (typeof canRestore === 'function' && !canRestore()) return;
    wantRestore = true;
    // R wins over the strip: one restore entry at a time.
    firstAnswer = undefined;
    hideHint();
    if (blocked) return;
    clearPanel();
    const id = 'hr-game-barrier-' + (++seq);
    panel = node('div', 'hr-game-barrier hr-game-barrier--step');
    panel.lang = lang;
    panel.dataset.barrier = 'restore';
    const box = node('div', 'hr-game-barrier__box');
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', id + '-title');
    box.setAttribute('aria-describedby', id + '-body');
    const title = node('h2', 'hr-game-barrier__title', t.missingTitle);
    title.id = id + '-title';
    const body = node('p', 'hr-game-barrier__text', t.missingBody);
    body.id = id + '-body';
    const actions = node('div', 'hr-game-barrier__actions');
    const again = node('button', 'hr-game-barrier__btn hr-game-barrier__btn--primary', t.restore);
    again.type = 'button';
    const fresh = node('button', 'hr-game-barrier__btn hr-game-barrier__btn--secondary', t.newGame);
    fresh.type = 'button';
    fresh.addEventListener('click', () => {
      wantRestore = false;
      clearPanel();
      root.focus?.({ preventScroll: true });
      if (onNewGame() === false) refused();
    });
    again.addEventListener('click', async () => {
      const mine = chat;
      restoring = true;
      cutShort = false;
      again.disabled = fresh.disabled = true;
      again.setAttribute('aria-busy', 'true');
      again.textContent = t.restoring;
      let ok = false;
      try { ok = await game.save.restore(undefined, { manual: true }); } catch { ok = false; } finally { if (mine === chat) restoring = false; }
      if (disposed || mine !== chat || !panel || !box.isConnected) return;
      if (game.locked) { dropRestore(); return; }
      if (ok) { wantRestore = false; clearPanel(); root.focus?.({ preventScroll: true }); return; }
      // Said so, and asked again; once the chat can be read this panel is back with its choices.
      if (cutShort) { wantRestore = false; clearPanel(); readLater(true); return; }
      nothingToRestore();
    });
    function nothingToRestore() {
      restoreFailed = true;
      body.textContent = t.restoreFailed;
      again.remove();
      fresh.disabled = false;
      fresh.className = 'hr-game-barrier__btn hr-game-barrier__btn--primary';
      fresh.focus({ preventScroll: true });
    }
    // Restore is offered once the core says it would work (game-core 1.9.12), or cannot say.
    async function askRestorable() {
      if (typeof game.save.restorable !== 'function') return;
      const mine = chat;
      again.disabled = true;
      again.setAttribute('aria-busy', 'true');
      again.textContent = t.readingAgain;
      let timer;
      const waited = new Promise((resolve) => { timer = setTimeout(resolve, historyWaitMs, null); });
      const found = await Promise.race([Promise.resolve().then(() => game.save.restorable()).catch(() => null), waited]);
      clearTimeout(timer);
      if (disposed || mine !== chat || !box.isConnected) return;
      again.removeAttribute('aria-busy');
      if (found === false) { nothingToRestore(); return; }
      again.disabled = false;
      again.textContent = t.restore;
      if (document.activeElement === document.body) again.focus({ preventScroll: true });
    }
    actions.append(again, fresh);
    box.append(title, body, actions);
    panel.append(box);
    root.append(withClose(panel));
    again.focus({ preventScroll: true });
    askRestorable();
  }

  async function retry() {
    closeStep();
    try {
      await onRetry();
    } catch (error) {
      // The retry may have reached the chat before it failed, so nothing is promised.
      console.warn('[game-barrier] retry failed', error);
      notSent = false;
      showStep(false);
    }
  }

  function hideResume() {
    if (resume) { resume.remove(); resume = null; }
  }

  // The strip shares the return entry's place above the composer; the return entry wins.
  let hint = null;
  let hintTimer = null;
  let moves = 0;
  // The core refused a new game. Before any failed restore, R lets the player try the
  // chat history; after one, a fresh page is the only way on: say so, no buttons (a
  // sandbox frame cannot reload the page around it), no loop back to R (PM).
  // R and the reload line belong to the chat; switches, landed restores and locks clear them.
  const ownPanel = () => panel?.dataset.barrier === 'restore' || panel?.dataset.barrier === 'stuck';
  function refused() {
    if (!restoreFailed) { showRestore(); return; }
    wantRestore = false;
    hideHint();
    clearPanel();
    panel = node('div', 'hr-game-barrier hr-game-barrier--step');
    panel.lang = lang;
    panel.dataset.barrier = 'stuck';
    panel.setAttribute('role', 'alert');
    panel.tabIndex = -1;
    const box = node('div', 'hr-game-barrier__box');
    const back = backButton();
    box.append(node('p', 'hr-game-barrier__text', t.unverified), codeLine('progress_unverified'), back);
    panel.append(box);
    root.append(withClose(panel));
    back.focus({ preventScroll: true });
  }
  // A progress lock means only a fresh page can continue: no restore, no new game.
  function dropRestore() {
    wantRestore = false;
    hideHint();
    if (ownPanel()) { clearPanel(); root.focus?.({ preventScroll: true }); }
  }
  // The strip lies over the top of the card; a card that would rather move its content
  // reads --hr-game-strip-h (or onStripChange) and makes room.
  function stripHeight(h) {
    if (h) { root.style.setProperty('--hr-game-strip-h', h + 'px'); root.dataset.gameStrip = 'shown'; }
    else { root.style.removeProperty('--hr-game-strip-h'); delete root.dataset.gameStrip; }
    try { onStripChange?.(h); } catch (error) { console.warn('[game-barrier] onStripChange failed', error); }
  }
  function hideHint() {
    clearTimeout(hintTimer);
    if (hint) { hint.remove(); hint = null; stripHeight(0); }
  }
  function showHint() {
    if (blocked || disposed || resume || game.locked || wantRestore) return;
    if (typeof canRestore === 'function' && !canRestore()) return;
    hideHint();
    const strip = node('div', 'hr-game-resume hr-game-resume--hint');
    strip.lang = lang;
    strip.dataset.barrier = 'restore-hint';
    const text = node('p', 'hr-game-resume__hint', t.restoreHint);
    const button = node('button', 'hr-game-resume__btn', t.restore);
    button.type = 'button';
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      const mine = chat;
      restoring = true;
      cutShort = false;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = t.restoring;
      let ok = false;
      try { ok = await game.save.restore(undefined, { manual: true }); } catch { ok = false; } finally { if (mine === chat) restoring = false; }
      if (hint !== strip || mine !== chat) return;
      if (ok || game.locked) { hideHint(); return; }
      if (cutShort) {
        text.textContent = t.unreadTitle;
        button.textContent = t.restore;
        button.removeAttribute('aria-busy');
        button.disabled = false;
        return;
      }
      restoreFailed = true;
      const fail = node('p', 'hr-game-resume__note', t.restoreFailed);
      fail.setAttribute('aria-live', 'polite');
      strip.replaceChildren(fail);
      hintTimer = setTimeout(() => { if (hint === strip) hideHint(); }, 4000);
    });
    strip.append(text, button);
    hint = strip;
    // Inside the card: the open stage covers the composer. The card's own header keeps
    // its place through --hr-game-strip-top.
    root.append(strip);
    // The busy label must not change the button's width, or the hint re-wraps and the
    // strip jumps; take the wider of the two labels up front.
    const idle = button.getBoundingClientRect().width;
    button.textContent = t.restoring;
    const busy = button.getBoundingClientRect().width;
    button.textContent = t.restore;
    if (idle && busy) button.style.minWidth = Math.ceil(Math.max(idle, busy)) + 'px';
    stripHeight(Math.ceil(strip.getBoundingClientRect().height));
  }

  function showResume(failed) {
    if (blocked || disposed) return;
    hideResume();
    hideHint();
    resume = node('div', 'hr-game-resume');
    resume.lang = lang;
    if (failed) {
      const fail = node('p', 'hr-game-resume__fail', t.resumeFailed);
      fail.setAttribute('role', 'alert');
      resume.append(fail);
    }
    const button = node('button', 'hr-game-resume__btn');
    button.type = 'button';
    button.innerHTML = PAD_ICON;
    button.append(t.resume);
    button.addEventListener('click', reopen);
    resume.append(button);
    const composer = document.querySelector('[data-chat="composer"]');
    if (composer && composer.parentNode) composer.before(resume);
    else (document.querySelector('[data-chat="root"]') || document.body).append(resume);
    button.focus({ preventScroll: true });
  }

  // Back can land at any await below, so every mount checks the stage is still open.
  async function reopen() {
    const button = resume && resume.querySelector('button');
    if (!button || button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.firstElementChild.outerHTML = SPIN_ICON;
    try {
      sdk.stage.open('full');
      const box = sdk.stage.el();
      if (!box) throw new Error('stage unavailable');
      if (root.parentNode !== box) { box.textContent = ''; box.append(root); }
      await mount();
      if (!sdk.stage.visible()) { unmount(); showResume(false); return; }
    } catch (error) {
      console.warn('[game-barrier] resume failed', error);
      try { unmount(); } catch { /* nothing mounted */ }
      sdk.stage.close();
      showResume(true);
      return;
    }
    hideResume();
    // A panel that stayed up while the stage was closed keeps the focus on its way out.
    const target = panel?.querySelector('.hr-game-barrier__back, .hr-game-barrier__btn--primary') || root;
    target.focus?.({ preventScroll: true });
  }

  const listen = (type, fn) => { const off = game.on(type, (e) => { if (!disposed) fn(e); }); if (typeof off === 'function') offs.push(off); };
  listen('capability:missing', (e) => { if (needs.includes(e.capability)) block(e.capability); });
  listen('turn:step', (row) => { if (row.channel === 'main' && row.delivery === 'not_sent') { notSent = true; notSentRow = row; } });
  // The unsent row arrives while the turn is still closing; retrying is only safe after it.
  listen('turn:done', () => { if (notSent) { notSent = false; showStep(true, notSentRow); notSentRow = null; } });
  // newer_progress means another page went further; each card tells the player to reload.
  listen('turn:needs-attention', (row) => {
    if (row.error === 'newer_progress' || row.error === 'progress_unverified') { notSent = false; stopReading(); dropRestore(); return; }
    if (row.channel === 'main') { notSent = false; showStep(false, row); }
  });
  // Reading the chat the player turned to. Until its save is there, or surely is not, the game on the
  // screen is another chat's: it is covered. A line that fails is asked again by itself; only after a
  // few seconds does the player get a panel, and even then a line that comes back is enough.
  let reading = null; // { n, timer, cover, long, choice, first, done }
  function drawReading(unread) {
    if (blocked || disposed || !reading) return;
    if (reading.shown === (unread ? 'unread' : 'reading') && panel) return;
    reading.shown = unread ? 'unread' : 'reading';
    clearPanel();
    hideHint();
    const id = 'hr-game-barrier-' + (++seq);
    panel = node('div', 'hr-game-barrier hr-game-barrier--reading');
    panel.lang = lang;
    panel.dataset.barrier = reading.shown;
    panel.tabIndex = -1;
    const box = node('div', 'hr-game-barrier__box');
    if (!unread) {
      panel.setAttribute('role', 'status');
      const icon = node('div', 'hr-game-barrier__icon');
      icon.innerHTML = SPIN_ICON;
      box.append(icon, node('p', 'hr-game-barrier__text', t.reading));
      panel.append(box);
      root.append(withClose(panel));
      return;
    }
    panel.setAttribute('role', 'alertdialog');
    panel.setAttribute('aria-labelledby', id + '-title');
    panel.setAttribute('aria-describedby', id + '-body');
    const title = node('h2', 'hr-game-barrier__title', t.unreadTitle);
    title.id = id + '-title';
    const body = node('p', 'hr-game-barrier__text', t.unreadBody);
    body.id = id + '-body';
    const actions = node('div', 'hr-game-barrier__actions');
    actions.style.width = '100%';
    const again = node('button', 'hr-game-barrier__btn hr-game-barrier__btn--primary', t.readAgain);
    again.type = 'button';
    again.addEventListener('click', () => { void readNow(true); });
    const back = backButton();
    back.classList.replace('hr-game-barrier__btn--primary', 'hr-game-barrier__btn--secondary');
    actions.append(again, back);
    box.append(title, body, actions);
    panel.append(box);
    root.append(withClose(panel));
    reading.again = again;
    reading.fresh = false;
    if (reading.choose) offerNew();
    again.focus({ preventScroll: true });
  }
  // The site panel (A) or a remount took the panel away while the chat is still being read.
  function redrawReading() {
    if (!reading || blocked || disposed || panel?.isConnected) return;
    const unread = reading.shown === 'unread' || reading.choose;
    reading.shown = '';
    drawReading(unread);
  }
  // It cannot be read for long: the player may start a new game, kept in a slot of its own. Where it
  // would not leave the saves alone (no free slot; or no slots at all and a save here), it is not offered.
  function offerNew() {
    const mine = reading;
    if (!mine || disposed) return;
    mine.choose = true;
    if (blocked) return;
    if (mine.shown !== 'unread') { drawReading(true); return; }
    if (mine.fresh || !panel || typeof onNewGame !== 'function' || typeof game.save.stopWaiting !== 'function') return;
    if (!(game.slots ? game.slots.usage?.()?.freeSlots > 0 : game.save.stopWaiting({ check: true }))) return;
    if (typeof canRestore === 'function' && !canRestore()) return;
    mine.fresh = true;
    const button = node('button', 'hr-game-barrier__btn hr-game-barrier__btn--secondary', t.newGame);
    button.type = 'button';
    const choose = () => {
      if (reading !== mine) return;
      // The core is reading this chat once more, which ends by itself: the press holds until then.
      if (game.save.stopWaiting() === false) {
        button.setAttribute('aria-busy', 'true');
        button.textContent = t.readingAgain;
        clearTimeout(mine.chosen);
        mine.chosen = setTimeout(choose, 200);
        return;
      }
      // On the first load the card starts its own game once whenPlayable() is done.
      const own = mine.first && !ready && !wantRestore;
      stopReading();
      if (!own && onNewGame() === false) refused();
    };
    button.addEventListener('click', choose);
    mine.again.after(button);
    const more = node('p', 'hr-game-barrier__text', t.unreadNew);
    more.id = panel.getAttribute('aria-describedby') + '-new';
    mine.again.parentNode.before(more);
    panel.setAttribute('aria-describedby', `${panel.getAttribute('aria-describedby')} ${more.id}`);
  }
  function startReading({ late = 0, first = false } = {}) {
    if (reading || disposed) return;
    const mine = reading = { n: 0, timer: null, cover: null, first, shown: '', again: null, asking: 0, choose: false, fresh: false, done: () => {} };
    // A read that answers at once shows nothing.
    mine.cover = setTimeout(() => { if (reading === mine && !mine.shown) drawReading(false); }, late);
    // The core reads the chat itself after a switch and always answers in the end. A slow answer is
    // waited for: a new question would throw it away.
    mine.long = setTimeout(() => { if (reading === mine) drawReading(true); }, READ_LONG_MS);
    mine.choice = setTimeout(() => { if (reading === mine) offerNew(); }, NEW_GAME_AFTER_MS);
    if (first) probing = new Promise((resolve) => { mine.done = () => { probing = null; resolve(); }; });
  }
  function stopReading() {
    if (!reading) return;
    const { timer, cover, long, choice, chosen, shown, done } = reading;
    for (const each of [timer, cover, long, choice, chosen]) clearTimeout(each);
    reading = null;
    if (shown && panel?.dataset.barrier === shown) { clearPanel(); root.focus?.({ preventScroll: true }); }
    done();
  }
  // The records did not come: ask again after a while.
  function readLater(told = false) {
    if (!reading) startReading({ first: !ready });
    if (told && reading) reading.n = READ_DELAYS_MS.length;
    if (disposed || !reading) return;
    if (game.locked) { stopReading(); return; }
    const { n } = reading;
    if (n >= READ_DELAYS_MS.length) drawReading(true);
    clearTimeout(reading.timer);
    reading.timer = setTimeout(() => { void readNow(); }, READ_DELAYS_MS[n] ?? READ_SLOW_MS);
    reading.n++;
  }
  async function readNow(pressed = false) {
    const mine = reading;
    if (!mine || disposed || (mine.asking && !pressed)) return;
    if (game.locked) { stopReading(); return; }
    clearTimeout(mine.timer);
    // The player's press asks again even while a question is out; only the newest one counts.
    const ask = mine.asking = ++questions;
    const { n } = mine;
    const say = (busy) => {
      if (!mine.again) return;
      if (busy) mine.again.setAttribute('aria-busy', 'true'); else mine.again.removeAttribute('aria-busy');
      mine.again.textContent = busy ? t.readingAgain : t.readAgain;
    };
    if (pressed) mine.waiting = false;
    // The button answers the player's press; a read that goes on by itself leaves it as it is.
    if (pressed) say(true);
    // What it finds arrives as state:change or save:missing, like the read of the chat switch itself.
    const [ok] = await Promise.all([Promise.resolve(game.save.restore(undefined, { byItself: true })).catch(() => false), pressed ? new Promise((resolve) => { setTimeout(resolve, 400); }) : null]);
    if (mine.asking !== ask) return;
    mine.asking = 0;
    say(false);
    if (reading !== mine) return;
    if (game.locked) { stopReading(); return; }
    if (ok) { if (mine.first) recovered = true; stopReading(); return; }
    // Refused, or cut short by another read: nothing was said. Otherwise it is under way already.
    if (!mine.waiting && mine.n === n) readLater();
  }
  let questions = 0;
  // The game of a first load came back while the card waited: the card must not start its own.
  let recovered = false;
  const lineBack = () => { if (reading && reading.n) void readNow(); };
  for (const [target, type] of [[globalThis, 'online'], [globalThis.document, 'visibilitychange']]) {
    const listener = () => { if (type === 'online' || document.visibilityState === 'visible') lineBack(); };
    target?.addEventListener?.(type, listener);
    offs.push(() => target?.removeEventListener?.(type, listener));
  }

  // save:missing, as the core reports it:
  //   unread            - the chat's records did not come (game-core 1.9.10): nothing is known yet,
  //                       so it is asked again.
  //   localSlotMismatch - a save is here but no longer matches this place in the chat
  //                       (a rewind, or a reopen after one): R, also on the first load.
  //   no save here      - ask the core, read-only, whether the chat history has earlier
  //                       progress (a fork). Yes: start new and offer the strip. No:
  //                       just start new. Unknown: R lets the player choose. On the
  //                       first load the card starts its own game; only the strip is added.
  listen('save:missing', (e) => {
    if (restoring) { cutShort = e?.unread === true; return; }
    if (e?.unread) { readLater(); return; }
    if (e?.localSlotMismatch) { stopReading(); showRestore(); return; }
    const probe = game.save?.historyAvailable;
    if (typeof probe !== 'function' || typeof onNewGame !== 'function') { stopReading(); if (ready) showRestore(); return; }
    probeHistory(!ready);
  });
  // On the first load the card starts its own game, and startNew() voids an answer
  // still on its way; whenPlayable() waits for the answer so the card starts after it.
  // The strip itself waits for mounted(): the start reads as a restore and would close it.
  let probing = null;
  let firstAnswer;
  // Only the newest question counts: an answer that comes late must not start another game over the one
  // being played by then.
  let asks = 0;
  function probeHistory(first) {
    const mine = chat;
    const ask = ++asks;
    const overtaken = () => mine !== chat || ask !== asks || (!first && moves !== before);
    const before = moves;
    let asked;
    // Records that did not come are asked for again, not taken for a chat without a save.
    const earlier = first || typeof game.save.earlier !== 'function' ? null : game.save.earlier;
    if (earlier && reading) reading.waiting = true;
    try {
      asked = earlier ? Promise.resolve(earlier()).then((found) => {
        if (overtaken() || disposed) return 'later';
        if (reading) reading.waiting = false;
        if (found === 'unread') { readLater(); return 'later'; }
        return found === 'some' ? true : found === 'none' ? false : null;
      }) : game.save.historyAvailable();
    } catch { asked = null; }
    // The first load waits at most historyWaitMs: then the answer counts as unknown (the
    // strip, and the card starts); a later answer only updates the strip (PM).
    let decided = false;
    let timer = null;
    const apply = (found) => {
      if (disposed || overtaken() || restoring || game.locked) return;
      if (found === 'later') return;
      stopReading();
      if (typeof canRestore === 'function' && !canRestore()) return;
      // Under the site panel nothing starts by itself; the player chooses once playable.
      if (blocked) { if (!first) wantRestore = true; return; }
      if (first) {
        // Unknown also gets the strip (PM); never once the player has started playing.
        if (found === false || moves !== before) return;
        if (ready) showHint(); else firstAnswer = { found, before };
        return;
      }
      // onNewGame() returning false means the core refused the start (it keeps older
      // progress); a game that cannot be played turns into R.
      if (found === true) { if (onNewGame() === false) refused(); else showHint(); }
      else if (found === false) { if (onNewGame() === false) refused(); }
      else showRestore();
    };
    const answer = Promise.resolve(asked).catch(() => null).then((found) => {
      clearTimeout(timer);
      if (!decided) { decided = true; apply(found); return; }
      // Late, after the wait ran out: no history after all takes the strip back. The
      // card's own start voids a read still on its way (unknown), so ask once more.
      if (mine !== chat || disposed) return;
      if (found === false) { firstAnswer = undefined; hideHint(); return; }
      // Once the player has moved, the strip is gone and stays gone: nothing to ask.
      if (found === null && first && moves === before) {
        let again;
        try { again = game.save.historyAvailable(); } catch { again = null; }
        Promise.resolve(again).catch(() => null).then((next) => {
          if (next === false && mine === chat && !disposed && moves === before) { firstAnswer = undefined; hideHint(); }
        });
      }
    });
    if (!first) return;
    const waited = new Promise((resolve) => {
      timer = setTimeout(() => { if (!decided) { decided = true; apply(null); } resolve(); }, historyWaitMs);
    });
    const settled = Promise.race([answer, waited]).then(() => { if (probing === settled) probing = null; });
    probing = settled;
  }
  // Any restore that lands (the player went back to a chat that has a save) makes R
  // stale; its "new game" would overwrite that progress.
  listen('state:change', (e) => {
    if (e?.reason === 'restore' && !restoring) {
      if (reading?.first) recovered = true;
      asks++;
      stopReading();
      wantRestore = false;
      if (ownPanel()) { clearPanel(); root.focus?.({ preventScroll: true }); }
    }
    if (e?.reason === 'command' && e?.source === 'player') moves++;
    // The strip is for the start of a game: the player's first command or any restore ends it.
    if (hint && !restoring && (e?.reason === 'restore' || (e?.reason === 'command' && e?.source === 'player'))) hideHint();
  });
  // R and the strip belong to the chat they were shown in. The core reads the next
  // chat's save after this and says save:missing again if that chat has none.
  sdk.on?.('conversation:switch', () => {
    if (disposed) return;
    chat++;
    restoring = false;
    wantRestore = false;
    restoreFailed = false;
    probing = null;
    firstAnswer = undefined;
    hideHint();
    if (ownPanel()) { clearPanel(); root.focus?.({ preventScroll: true }); }
    stopReading();
    if (ready && !game.locked && typeof game.save?.earlier === 'function') startReading({ late: COVER_AFTER_MS });
  });
  sdk.on?.('stage:close', () => { if (ready && !disposed) showResume(false); });

  // A card closing its own stage gets no stage:close from the shell (that event means the
  // platform closed it), so the close button does what that event would have done: the
  // card's cleanup, then the engine put away and the return entry shown.
  function closeStage(onClose) {
    if (disposed || !sdk.stage.visible()) return;
    try { onClose?.(); } catch (error) { console.warn('[game-barrier] onClose failed', error); }
    sdk.stage.close();
    // Before the first mount, mounted() sees the closed stage and does the rest. Under A
    // the engine is already put away, and unblock() shows the entry when A lifts.
    if (!ready || blocked) return;
    try { unmount(); } catch { /* nothing mounted */ }
    showResume(false);
  }
  // The card's cleanup, kept from its own close button so a panel's button runs it too.
  let cardClose;
  function makeClose(className, onClose) {
    const button = node('button', 'hr-game-close' + (className ? ' ' + className : ''));
    button.type = 'button';
    button.lang = lang;
    button.setAttribute('aria-label', t.close);
    button.title = t.close;
    button.innerHTML = BACK_ICON;
    button.addEventListener('click', () => closeStage(onClose ?? cardClose));
    return button;
  }
  function closeButton({ className, onClose } = {}) {
    if (onClose) cardClose = onClose;
    return makeClose(className, onClose);
  }
  // A, R and the stuck notice cover the card's header and are not closed by a button of
  // their own, so each carries the way back to the chat. B has its own back button.
  // A and the stuck notice have nothing else to press: the way back is also a button
  // under the text, where focus lands. As the only button it is the primary one.
  function backButton() {
    const button = node('button', 'hr-game-barrier__btn hr-game-barrier__btn--primary hr-game-barrier__back', t.close);
    button.type = 'button';
    button.addEventListener('click', () => closeStage(cardClose));
    return button;
  }
  function withClose(el) {
    el.prepend(makeClose('hr-game-barrier__close'));
    return el;
  }
  sdk.on?.('dispose', () => dispose());

  // Re-reading starts once there is something to act on: a running engine to put away,
  // or a panel to lift. Not during boot, so an engine's preload has no extra timer.
  let timer = null;
  function poll() {
    if (timer || disposed || !needs.length) return;
    timer = setInterval(() => { if (missing()) block(); else unblock(); }, pollMs);
  }

  if (missing()) block();

  function dispose() {
    if (disposed) return;
    disposed = true;
    clearInterval(timer);
    stopReading();
    for (const off of offs) off();
    hideResume();
    hideHint();
    clearPanel();
  }

  return {
    get blocked() { return blocked; },
    // Resolves once the card can be played: at once, or when the host turns the
    // needed capability on. Load the engine after it.
    // Also waits for the first load's history answer, so a game started after it does
    // not void the answer.
    async whenPlayable() {
      if (blocked) await playable;
      while (probing) await probing;
    },
    // Call once the engine is mounted the first time; back during boot closes the
    // stage before that, so the engine is put away and the return entry shown.
    mounted() {
      if (disposed || blocked) return;
      ready = true;
      recovered = false;
      // The card's own start is behind it: from here on a new game is one the player asks for.
      game.save?.opened?.();
      poll();
      if (firstAnswer) {
        const { before } = firstAnswer;
        firstAnswer = undefined;
        if (moves === before && !game.locked) showHint();
      }
      if (!sdk.stage.visible()) { unmount(); showResume(false); }
    },
    // Shows R now, for a card that knows a save should exist before its first mount.
    // Not over a save that came while the card was opening.
    offerRestore() { if (!recovered) showRestore(); },
    // True while R is up or waiting under the site panel: on the first load, do not
    // start your own game then; R lets the player choose.
    get restoreOffered() { return wantRestore || recovered; },
    // Shows the quiet strip, for a forked chat whose history has earlier progress.
    offerHistoryRestore() { showHint(); },
    // A button that takes the player from the full stage back to the chat. Put it in the
    // card's own header; className gives it the shape of the header's other buttons.
    // onClose runs first: do what your stage:close handler does (save, stop timers).
    closeButton,
    dispose,
  };
}
