// Playable Flash-level local preview demo for official/chat-state-sync.
// Demonstrates single-owner guard (code vs model), atomic & idempotent applyOps
// (with rpg-sheet-kit adapter), rewind, fork (chainHash inheritance), regenerate,
// conversation switch, and 64 KiB single-key sdk.save persistence.

const DEMO_CSS_ID = 'hr-chat-state-sync-demo-css';
const DEMO_CSS = `
.css-demo{box-sizing:border-box;min-height:100%;max-width:960px;margin:0 auto;padding:12px;display:flex;flex-direction:column;gap:10px;background:var(--chat-bg,#17181a);color:var(--chat-text,#f2f3f5);font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}
.css-demo *{box-sizing:border-box}
.css-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;border:1px solid var(--chat-border,#32353d);background:var(--chat-surface,#1e2026)}
.css-head__title{margin:0;font-size:15px;font-weight:700}
.css-head__sub{margin:2px 0 0;font-size:12px;color:var(--chat-text-muted,#a6adb9)}
.css-badges{display:flex;flex-wrap:wrap;gap:6px}
.css-pill{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:11.5px;font-weight:600;border:1px solid var(--chat-border,#32353d);background:var(--chat-bg,#17181a);color:var(--chat-text,#f2f3f5)}
.css-pill--ok{border-color:#2e9e6d;color:#4fd198}
.css-pill--warn{border-color:#d49334;color:#f3b558}
.css-pill--accent{border-color:var(--chat-accent,#ff6d97);color:var(--chat-accent,#ff6d97)}
[data-theme="light"] .css-pill--ok{color:#16754c}
[data-theme="light"] .css-pill--warn{color:#9a5d08}
.css-runs{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:8px 10px;border-radius:10px;border:1px solid var(--chat-border,#32353d);background:var(--chat-surface,#1e2026)}
.css-runs__label{font-size:12px;font-weight:600;color:var(--chat-text-muted,#a6adb9);margin-right:2px}
.css-btn{min-height:36px;padding:0 11px;border-radius:8px;border:1px solid var(--chat-border,#32353d);background:var(--chat-bg,#17181a);color:var(--chat-text,#f2f3f5);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.css-btn:hover:not(:disabled){border-color:var(--chat-accent,#ff6d97)}
.css-btn:disabled{opacity:0.45;cursor:not-allowed}
.css-btn--active{border-color:var(--chat-accent,#ff6d97);background:rgba(255,109,151,0.14)}
.css-btn--primary{border-color:#b82555;background:#b82555;color:#fff}
.css-grid{display:grid;grid-template-columns:1fr;gap:10px}
@media(min-width:760px){.css-grid{grid-template-columns:1.15fr 0.85fr}}
.css-card{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:12px;border:1px solid var(--chat-border,#32353d);background:var(--chat-surface,#1e2026);min-width:0}
.css-card__head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.css-card__title{margin:0;font-size:13.5px;font-weight:700}
.css-controls{display:flex;flex-wrap:wrap;gap:6px}
.css-chat{display:flex;flex-direction:column;gap:6px;max-height:300px;overflow:auto;padding-right:2px}
.css-msg{padding:8px 10px;border-radius:9px;border:1px solid var(--chat-border,#32353d);background:var(--chat-bg,#17181a);font-size:12.5px;line-height:1.45;white-space:pre-wrap;word-break:break-word}
.css-msg--user{border-left:3px solid #5898ff}
.css-msg--ai{border-left:3px solid #34b37e}
.css-msg__meta{font-size:11px;font-weight:700;color:var(--chat-text-muted,#a6adb9);margin-bottom:3px}
.css-section{padding:9px 10px;border-radius:9px;border:1px solid var(--chat-border,#32353d);background:var(--chat-bg,#17181a);display:flex;flex-direction:column;gap:6px}
.css-section__title{font-size:12px;font-weight:700;display:flex;justify-content:space-between;align-items:center}
.css-stat{display:flex;flex-direction:column;gap:3px}
.css-stat__row{display:flex;justify-content:space-between;font-size:12.5px}
.css-bar{height:7px;border-radius:999px;background:var(--chat-border,#32353d);overflow:hidden}
.css-bar__fill{height:100%;border-radius:999px;transition:width 160ms ease}
.css-bar__fill--hp{background:#34b37e}
.css-bar__fill--san{background:#e5a03b}
.css-chips{display:flex;flex-wrap:wrap;gap:5px}
.css-chip{padding:2px 8px;border-radius:999px;font-size:11.5px;border:1px solid var(--chat-border,#32353d);background:var(--chat-surface,#1e2026)}
.css-kv{display:grid;grid-template-columns:auto 1fr;gap:4px 10px;font-size:12.5px}
.css-kv dt{color:var(--chat-text-muted,#a6adb9)}
.css-kv dd{margin:0;font-weight:600}
.css-log{display:flex;flex-direction:column;gap:4px;max-height:130px;overflow:auto;font-size:12px;color:var(--chat-text-muted,#a6adb9)}
.css-log__row{padding:3px 6px;border-radius:6px;background:var(--chat-bg,#17181a)}
`;

const STORY_TURNS = [
  {
    user: '我拉開櫃台底層抽屜仔細搜尋。',
    ai: '生鏽鐵釘劃破指尖，但你摸到一把冰涼的銅鑰匙。\n[status]\n體力：99/20\n心情：緊張\n地點：櫃台後方\n[/status]',
    ops: [
      { op: 'stat.adjust', id: 'hp', delta: -4 },
      { op: 'push', path: 'clues', value: '銅鑰匙', unique: true },
      { op: 'quest.advance', questId: 'cellar' },
    ],
    opKey: 'turn-2-drawer',
    note: 'AI 試圖把「體力」改成 99/20，已由單一所有者守則攔截；程式原子扣 4 體力並收進「銅鑰匙」。',
  },
  {
    user: '我用銅鑰匙打開地窖木門走下去。',
    ai: '階梯深處傳來低語，空氣像結霜一樣冰冷。\n[status]\n理智：99/99\n心情：驚懼\n地點：地窖階梯\n[/status]',
    ops: [
      { op: 'stat.adjust', id: 'san', delta: -10 },
      { op: 'push', path: 'clues', value: '血字日記', unique: true },
      { op: 'quest.advance', questId: 'cellar' },
    ],
    opKey: 'turn-3-cellar',
    note: 'AI 試圖把「理智」灌滿 99，已攔截；程式扣 10 理智並收進「血字日記」。',
  },
  {
    user: '我舉起油燈照向地窖最深處的祭壇。',
    ai: '油燈照出一本封蠟帳簿，角落還藏著一瓶安神劑。\n[status]\n心情：沉著\n地點：地窖深處\n[/status]',
    ops: [
      { op: 'stat.adjust', id: 'hp', delta: -2 },
      { op: 'push', path: 'clues', value: '封蠟帳簿', unique: true },
    ],
    opKey: 'turn-4-altar',
    note: '推進至第 4 幕，快照自動記錄於目前訊息錨點。',
  },
];

const REGEN_VARIANTS = [
  '【重生版】你改以火柴輕撥抽屜，避開了鐵釘，心情鬆了一口氣。\n[status]\n心情：慶幸\n地點：櫃台側邊\n[/status]',
  '【重生版】地窖裡其實一片寂靜，只聽見雨滴敲打天窗的聲音。\n[status]\n心情：謹慎\n地點：靜謐地窖\n[/status]',
  '【重生版】油燈照亮了滿牆舊鐘，祭壇早已被人搬空。\n[status]\n心情：疑惑\n地點：空蕩密室\n[/status]',
];

function createDemoSheet() {
  const init = () => ({
    schemaVersion: 1,
    hp: 20,
    san: 64,
    tonics: 2,
    questStep: 0,
  });
  let s = init();
  return {
    adjustStat(id, delta) {
      if (id === 'hp') {
        s.hp = Math.max(0, Math.min(20, s.hp + delta));
        return { ok: true, current: s.hp };
      }
      if (id === 'san') {
        s.san = Math.max(0, Math.min(99, s.san + delta));
        return { ok: true, current: s.san };
      }
      return { ok: false, reason: 'not_found' };
    },
    inventory: {
      consume(id, qty = 1) {
        if (id !== 'tonic' || s.tonics < qty) return { ok: false, reason: 'insufficient' };
        s.tonics -= qty;
        return { ok: true, remaining: s.tonics };
      },
    },
    quests: {
      advanceStep() {
        s.questStep = Math.min(3, s.questStep + 1);
        return { ok: true, step: s.questStep };
      },
    },
    getSnapshot: () => ({ ...s }),
    loadSnapshot(snap) {
      if (snap && typeof snap === 'object') {
        s = {
          schemaVersion: 1,
          hp: Number.isFinite(snap.hp) ? snap.hp : 20,
          san: Number.isFinite(snap.san) ? snap.san : 64,
          tonics: Number.isFinite(snap.tonics) ? snap.tonics : 2,
          questStep: Number.isFinite(snap.questStep) ? snap.questStep : 0,
        };
      }
    },
    getPublicSummary: () => ({
      hp: s.hp,
      san: s.san,
      tonics: s.tonics,
      questStage: ['準備入店', '取得鑰匙', '深入地窖', '查明真相'][s.questStep] || '準備入店',
    }),
  };
}

// Local timeline harness backed by the real host sdk.save / sdk.cache so authors
// and QA can test Advance, Regenerate, Rewind, Fork, and Switch in 1 click offline.
function createDemoSdkBridge(hostSdk) {
  const cardSave = new Map();
  const listeners = new Map();
  const historyListeners = new Set();
  const opening = {
    id: 'm-1',
    order: '1',
    role: 'ai',
    kind: 'opening',
    state: 'complete',
    complete: true,
    contentVersion: '1',
    replyTo: null,
    content: '雨夜的古董店掛著銅鈴。掌櫃抬眼望向你。\n[status]\n心情：平靜\n地點：古董店大廳\n[/status]',
  };
  const runs = new Map([
    ['main-run', { label: '主線', revision: 1, nextSeq: 2, turnCursor: 0, items: [{ ...opening }] }],
  ]);
  let currentConv = 'main-run';
  let forkCount = 0;
  let freshCount = 0;

  // Hydrate initial card-level bucket from host sdk.save if present
  try {
    const existing = hostSdk?.save?.get?.('chat_state_sync');
    if (existing) cardSave.set('chat_state_sync', existing);
  } catch { /* ignore */ }

  function emit(name, payload) {
    for (const fn of [...(listeners.get(name) || [])]) fn(payload);
  }
  function emitHistory(ev) {
    for (const fn of [...historyListeners]) fn(ev);
  }

  const bridgedSdk = {
    capabilities: () => ({ contexts: false, saves: true, archive: true }),
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => { listeners.get(event)?.delete(fn); };
    },
    state: {
      get: () => ({}),
      of: () => null,
    },
    save: {
      get(key) {
        return cardSave.has(key) ? JSON.parse(JSON.stringify(cardSave.get(key))) : null;
      },
      async set(key, value) {
        const copy = JSON.parse(JSON.stringify(value));
        cardSave.set(key, copy);
        if (hostSdk?.save?.set) {
          try { await hostSdk.save.set(key, copy); } catch { /* host preview rate/quota isolated */ }
        }
      },
    },
    cache: hostSdk?.cache || null,
    history: {
      capabilities: () => ({ available: true }),
      async list(opts = {}) {
        const run = runs.get(currentConv);
        if (opts.revision != null && String(opts.revision) !== String(run.revision)) {
          const e = new Error('HISTORY_STALE');
          e.code = 'HISTORY_STALE';
          throw e;
        }
        return {
          conversationKey: currentConv,
          revision: String(run.revision),
          items: JSON.parse(JSON.stringify(run.items)),
          complete: true,
          cursor: null,
        };
      },
      onChange(fn) {
        historyListeners.add(fn);
        return () => { historyListeners.delete(fn); };
      },
    },
  };

  function getRun() { return runs.get(currentConv); }

  function advanceTurn() {
    const run = getRun();
    if (run.turnCursor >= STORY_TURNS.length) return null;
    const step = STORY_TURNS[run.turnCursor];
    run.turnCursor += 1;
    const prevRev = String(run.revision);
    const userId = `${currentConv}-m-${run.nextSeq++}`;
    const aiId = `${currentConv}-m-${run.nextSeq++}`;
    const lastOrd = run.items.length > 0 ? Number(run.items[run.items.length - 1].order) : 0;
    run.items.push(
      { id: userId, order: String(lastOrd + 1), role: 'user', kind: 'message', state: 'complete', complete: true, contentVersion: '1', replyTo: null, content: step.user },
      { id: aiId, order: String(lastOrd + 2), role: 'ai', kind: 'message', state: 'complete', complete: true, contentVersion: '1', replyTo: userId, content: step.ai },
    );
    run.revision += 1;
    emitHistory({ conversationKey: currentConv, previousRevision: prevRev, revision: String(run.revision), kind: 'append', changes: [{ op: 'add', id: aiId, replyTo: userId }], part: 0, final: true });
    return step;
  }

  function regenerateLast() {
    const run = getRun();
    if (run.items.length <= 1) return false;
    const last = run.items[run.items.length - 1];
    if (last.role !== 'ai') return false;
    const prevRev = String(run.revision);
    const vIdx = Math.max(0, Math.min(REGEN_VARIANTS.length - 1, run.turnCursor - 1));
    last.content = REGEN_VARIANTS[vIdx];
    last.contentVersion = String(Number(last.contentVersion) + 1);
    run.revision += 1;
    emitHistory({ conversationKey: currentConv, previousRevision: prevRev, revision: String(run.revision), kind: 'replace', changes: [{ op: 'update', id: last.id, replyTo: last.replyTo }], part: 0, final: true });
    return true;
  }

  function rewindOneTurn() {
    const run = getRun();
    if (run.items.length <= 1) return false;
    const prevRev = String(run.revision);
    const removed = run.items.splice(Math.max(1, run.items.length - 2));
    run.turnCursor = Math.max(0, run.turnCursor - 1);
    run.revision += 1;
    emitHistory({ conversationKey: currentConv, previousRevision: prevRev, revision: String(run.revision), kind: 'truncate', changes: removed.map((r) => ({ op: 'remove', id: r.id, replyTo: null })), part: 0, final: true });
    return true;
  }

  function switchRun(nextKey) {
    if (!runs.has(nextKey) || nextKey === currentConv) return false;
    const prev = currentConv;
    emitHistory({ conversationKey: prev, previousRevision: null, revision: null, kind: 'reset', changes: [], part: 0, final: true });
    currentConv = nextKey;
    emit('conversation:switch', { conversationId: nextKey });
    emitHistory({ conversationKey: nextKey, previousRevision: null, revision: String(runs.get(nextKey).revision), kind: 'reset', changes: [], part: 0, final: true });
    return true;
  }

  function forkCurrent() {
    const src = getRun();
    forkCount += 1;
    const key = `fork-${forkCount}`;
    const copied = src.items.map((item, idx) => ({
      ...JSON.parse(JSON.stringify(item)),
      id: `${key}-copy-${idx + 1}`,
      contentVersion: '1',
    }));
    runs.set(key, {
      label: `分支 #${forkCount}`,
      revision: 1,
      nextSeq: copied.length + 1,
      turnCursor: src.turnCursor,
      items: copied,
    });
    switchRun(key);
    return key;
  }

  function startFreshRun() {
    freshCount += 1;
    const key = `fresh-${freshCount}`;
    runs.set(key, {
      label: `新局 #${freshCount}`,
      revision: 1,
      nextSeq: 2,
      turnCursor: 0,
      items: [{ ...opening, id: `${key}-m-1` }],
    });
    switchRun(key);
    return key;
  }

  return {
    bridgedSdk,
    getRun,
    getCurrentKey: () => currentConv,
    listRuns: () => [...runs.entries()].map(([k, v]) => ({ key: k, label: v.label, turns: v.items.length })),
    advanceTurn,
    regenerateLast,
    rewindOneTurn,
    forkCurrent,
    startFreshRun,
    switchRun,
  };
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const TRANSITION_LABELS = {
  init: '初始化',
  advance: '推進',
  rewind: '回溯',
  fork: '分支繼承',
  regenerate: '重生還原',
  switch: '換局還原',
  noop: '同步一致',
};

export async function mountDemo(hostSdk, assetUrl) {
  if (!document.getElementById(DEMO_CSS_ID)) {
    const style = document.createElement('style');
    style.id = DEMO_CSS_ID;
    style.textContent = DEMO_CSS;
    document.head.appendChild(style);
  }

  if (hostSdk?.stage?.open) hostSdk.stage.open('full');
  const stageEl = hostSdk?.stage?.el?.() || document.getElementById('stage') || document.body;
  stageEl.replaceChildren();

  const { createChatStateSync, createRpgSheetAdapter } = await import(assetUrl('chat-state-sync'));
  const bridge = createDemoSdkBridge(hostSdk);
  const sheet = createDemoSheet();
  const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });

  const logs = [];
  function pushLog(text) {
    logs.unshift(text);
    if (logs.length > 12) logs.pop();
  }

  const sync = createChatStateSync({
    sdk: bridge.bridgedSdk,
    adapter,
    debounceMs: 0,
    schema: {
      sheet: { owner: 'code', initial: () => sheet.getSnapshot() },
      hp: { owner: 'code', initial: 20, min: 0, max: 20, aliases: ['體力'] },
      san: { owner: 'code', initial: 64, min: 0, max: 99, aliases: ['理智'] },
      clues: { owner: 'code', initial: [] },
      mood: { owner: 'model', initial: '平靜', aliases: ['心情'] },
      location: { owner: 'model', initial: '古董店大廳', aliases: ['地點'] },
    },
    onWarn(info) {
      if (info.code === 'OWNERSHIP_VIOLATION') {
        const blocked = (info.violations || []).map((v) => v.key).join('、');
        pushLog(`防火牆攔截：模型無權修改程式欄位（${blocked}）`);
      } else {
        pushLog(`提醒：${info.code}`);
      }
    },
  });

  const root = el('div', 'css-demo');
  stageEl.appendChild(root);

  const head = el('header', 'css-head');
  const headLeft = el('div');
  headLeft.append(
    el('h1', 'css-head__title', '雨夜古董店 · 對話與規則狀態同步'),
    el('p', 'css-head__sub', 'official/chat-state-sync · 程式管血量道具、模型管氣氛；回溯／分支／重生／換局自動對齊'),
  );
  const badges = el('div', 'css-badges');
  head.append(headLeft, badges);

  const runsBar = el('nav', 'css-runs');
  const grid = el('div', 'css-grid');

  // Left: Chat stream & timeline actions
  const chatCard = el('section', 'css-card');
  const chatHead = el('div', 'css-card__head');
  chatHead.append(el('h2', 'css-card__title', '聊天時間線（含 [status] 區塊）'));
  const chatActions = el('div', 'css-controls');
  chatCard.append(chatHead, chatActions);
  const chatList = el('div', 'css-chat');
  chatCard.append(chatList);

  // Right: Synced ledger (code vs model)
  const ledgerCard = el('section', 'css-card');
  ledgerCard.append(el('h2', 'css-card__title', '雙軌同步帳本'));
  const codeSection = el('div', 'css-section');
  const modelSection = el('div', 'css-section');
  const logSection = el('div', 'css-section');
  ledgerCard.append(codeSection, modelSection, logSection);

  grid.append(chatCard, ledgerCard);
  root.append(head, runsBar, grid);

  function render() {
    const state = sync.getState();
    const pub = sync.getPublicState();
    const meta = sync.getMeta();
    const run = bridge.getRun();

    // Header badges
    badges.replaceChildren();
    badges.append(
      el('span', 'css-pill css-pill--ok', `狀態：${meta.status === 'ready' ? '已同步' : meta.status}`),
      el('span', 'css-pill css-pill--accent', `最近轉換：${TRANSITION_LABELS[meta.transition] || meta.transition}`),
      el('span', 'css-pill', `快照桶：${meta.bucketBytes} / ${meta.maxBytes} B（${meta.checkpointCount} 點）`),
    );
    if (meta.violationsCount > 0) {
      badges.append(el('span', 'css-pill css-pill--warn', `已攔截模型越權 ${meta.violationsCount} 次`));
    }

    // Runs switcher bar
    runsBar.replaceChildren();
    runsBar.append(el('span', 'css-runs__label', '存檔／分支：'));
    for (const r of bridge.listRuns()) {
      const b = el('button', `css-btn${r.key === bridge.getCurrentKey() ? ' css-btn--active' : ''}`, `${r.label} (${r.turns}則)`);
      b.type = 'button';
      b.dataset.action = 'switch';
      b.dataset.runKey = r.key;
      b.addEventListener('click', async () => {
        if (bridge.switchRun(r.key)) {
          await sync.syncNow();
          pushLog(`切換至「${r.label}」，已從快照桶還原該局帳本。`);
          render();
        }
      });
      runsBar.append(b);
    }

    // Timeline buttons
    chatActions.replaceChildren();
    const btnAdvance = el('button', 'css-btn css-btn--primary', run.turnCursor < STORY_TURNS.length ? '推進劇情（模型偷改血量）' : '已到示範結局');
    btnAdvance.type = 'button';
    btnAdvance.dataset.action = 'advance';
    btnAdvance.disabled = run.turnCursor >= STORY_TURNS.length;
    btnAdvance.addEventListener('click', async () => {
      const step = bridge.advanceTurn();
      if (!step) return;
      await sync.syncNow();
      sync.applyOps(step.ops, { idempotencyKey: step.opKey });
      await sync.flush();
      pushLog(step.note);
      render();
    });

    const btnRegen = el('button', 'css-btn', '重生本輪 (Regenerate)');
    btnRegen.type = 'button';
    btnRegen.dataset.action = 'regenerate';
    btnRegen.disabled = run.items.length <= 1;
    btnRegen.addEventListener('click', async () => {
      if (!bridge.regenerateLast()) return;
      await sync.syncNow();
      await sync.flush();
      pushLog('本輪已重生：程式血量與線索已乾淨撤回上一輪快照，心情／地點改吃新回覆。');
      render();
    });

    const btnRewind = el('button', 'css-btn', '回溯上一輪 (Rewind)');
    btnRewind.type = 'button';
    btnRewind.dataset.action = 'rewind';
    btnRewind.disabled = run.items.length <= 1;
    btnRewind.addEventListener('click', async () => {
      if (!bridge.rewindOneTurn()) return;
      await sync.syncNow();
      await sync.flush();
      pushLog('已回溯上一輪：血量、理智、線索與氛圍同步還原。');
      render();
    });

    const btnFork = el('button', 'css-btn', '開分支 (Fork)');
    btnFork.type = 'button';
    btnFork.dataset.action = 'fork';
    btnFork.addEventListener('click', async () => {
      const key = bridge.forkCurrent();
      await sync.syncNow();
      await sync.flush();
      pushLog(`建立新分支（${key}）：透過 chainHash 自動繼承母線帳本，後續改動互不干擾。`);
      render();
    });

    const btnFresh = el('button', 'css-btn', '開新局 (New)');
    btnFresh.type = 'button';
    btnFresh.dataset.action = 'fresh';
    btnFresh.addEventListener('click', async () => {
      const key = bridge.startFreshRun();
      await sync.syncNow();
      await sync.flush();
      pushLog(`開啟全新存檔（${key}）：帳本回到初始值，舊局原封不動。`);
      render();
    });

    chatActions.append(btnAdvance, btnRegen, btnRewind, btnFork, btnFresh);

    // Messages
    chatList.replaceChildren();
    for (const msg of run.items) {
      const box = el('article', `css-msg css-msg--${msg.role}`);
      const roleLabel = msg.role === 'user' ? '玩家' : 'AI 守密人';
      box.append(
        el('div', 'css-msg__meta', `#${msg.order} · ${roleLabel} · v${msg.contentVersion}`),
        el('div', '', msg.content),
      );
      chatList.append(box);
    }
    chatList.scrollTop = chatList.scrollHeight;
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => { chatList.scrollTop = chatList.scrollHeight; });
    }

    // Code-owned ledger
    codeSection.replaceChildren();
    const codeTitle = el('div', 'css-section__title');
    codeTitle.append(
      el('span', '', '程式擁有（owner: "code" · 模型改不動）'),
      el('span', 'css-pill css-pill--ok', pub.sheet.questStage),
    );
    codeSection.append(codeTitle);

    const hpWrap = el('div', 'css-stat');
    const hpRow = el('div', 'css-stat__row');
    hpRow.append(el('span', '', '體力 HP'), el('strong', '', `${pub.sheet.hp} / 20`));
    const hpBar = el('div', 'css-bar');
    const hpFill = el('div', 'css-bar__fill css-bar__fill--hp');
    hpFill.style.width = `${Math.round((pub.sheet.hp / 20) * 100)}%`;
    hpBar.append(hpFill);
    hpWrap.append(hpRow, hpBar);

    const sanWrap = el('div', 'css-stat');
    const sanRow = el('div', 'css-stat__row');
    sanRow.append(el('span', '', '理智 SAN'), el('strong', '', `${pub.sheet.san} / 99`));
    const sanBar = el('div', 'css-bar');
    const sanFill = el('div', 'css-bar__fill css-bar__fill--san');
    sanFill.style.width = `${Math.round((pub.sheet.san / 99) * 100)}%`;
    sanBar.append(sanFill);
    sanWrap.append(sanRow, sanBar);

    const cluesWrap = el('div', 'css-chips');
    const clues = Array.isArray(state.clues) ? state.clues : [];
    if (clues.length === 0) {
      cluesWrap.append(el('span', 'css-chip', '線索：尚無'));
    } else {
      for (const c of clues) cluesWrap.append(el('span', 'css-chip', `🔑 ${c}`));
    }
    cluesWrap.append(el('span', 'css-chip', `🧪 鎮靜劑 ×${pub.sheet.tonics}`));

    const codeOps = el('div', 'css-controls');
    const btnTonic = el('button', 'css-btn', '服鎮靜劑 (applyOps 防重入)');
    btnTonic.type = 'button';
    btnTonic.dataset.action = 'tonic';
    btnTonic.disabled = pub.sheet.tonics <= 0;
    btnTonic.addEventListener('click', async () => {
      const idemKey = `tonic-anchor-${meta.anchorOrder}`;
      const res = sync.applyOps([
        { op: 'item.consume', id: 'tonic', qty: 1 },
        { op: 'stat.adjust', id: 'san', delta: 6 },
      ], { idempotencyKey: idemKey });
      await sync.flush();
      if (res.skippedDuplicate) {
        pushLog(`防重入生效（${idemKey}）：本輪已服過藥，略過重複扣道具與補理智。`);
      } else if (res.ok) {
        pushLog(`applyOps 原子成功：鎮靜劑 -1、理智 +6（key: ${idemKey}）。`);
      }
      render();
    });
    codeOps.append(btnTonic);
    codeSection.append(hpWrap, sanWrap, cluesWrap, codeOps);

    // Model-owned state
    modelSection.replaceChildren();
    const modelTitle = el('div', 'css-section__title');
    modelTitle.append(el('span', '', '模型擁有（owner: "model" · 跟隨 [status]）'));
    const kv = el('dl', 'css-kv');
    kv.append(
      el('dt', '', '心情'),
      el('dd', '', String(state.mood ?? '')),
      el('dt', '', '地點'),
      el('dd', '', String(state.location ?? '')),
    );
    modelSection.append(modelTitle, kv);

    // Activity log
    logSection.replaceChildren();
    const logTitle = el('div', 'css-section__title');
    logTitle.append(el('span', '', '同步事件紀錄'));
    const logList = el('div', 'css-log');
    for (const line of logs) {
      logList.append(el('div', 'css-log__row', line));
    }
    logSection.append(logTitle, logList);
  }

  sync.onChange(() => render());
  await sync.start();
  await sync.flush();
  pushLog('已啟動同步層：點「推進劇情」觀察模型越權攔截，再試重生／回溯／開分支。');
  render();

  return { sync, bridge, destroy: () => sync.dispose() };
}
