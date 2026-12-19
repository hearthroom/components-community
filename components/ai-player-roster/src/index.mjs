// official/ai-player-roster: the lobby a card shows before an AI match. Seats, bots,
// spectating, a model per AI seat and a play style per AI seat. The headless rules live
// in ./core.mjs; this file turns its state into a view model and draws that.
import { createRosterCore, groupModels } from './core.mjs';

export { createRosterCore, groupModels };

// Placeholder copy (ui.md §6) pending the copywriter; keys are stable, wording is not.
export const ROSTER_TEXT = {
  'zh-Hant': {
    title: '座位', spectate: '純觀戰（AI 對戰）', add: '加入 AI 玩家', you: '你',
    follow: '跟隨', followAbove: '跟隨上方模型', pickModel: '選擇模型', pickPersona: '選擇風格',
    minPlayers: '至少需要 {n} 位玩家', unsupported: '這個模型不能玩這一步，請換一個',
    loadFailed: '模型清單載入失敗', noModels: '目前沒有可選的模型', retry: '重試', remove: '移除', close: '關閉',
    bot: 'AI {n}', modelOf: '{name} 的模型', personaOf: '{name} 的風格', unknownModel: '目前的模型', modelLoading: '讀取中', lanes: '{n} 條線路',
  },
  'zh-Hans': {
    title: '座位', spectate: '纯观战（AI 对战）', add: '加入 AI 玩家', you: '你',
    follow: '跟随', followAbove: '跟随上方模型', pickModel: '选择模型', pickPersona: '选择风格',
    minPlayers: '至少需要 {n} 位玩家', unsupported: '这个模型不能玩这一步，请换一个',
    loadFailed: '模型列表加载失败', noModels: '目前没有可选的模型', retry: '重试', remove: '移除', close: '关闭',
    bot: 'AI {n}', modelOf: '{name} 的模型', personaOf: '{name} 的风格', unknownModel: '当前的模型', modelLoading: '读取中', lanes: '{n} 条线路',
  },
  en: {
    title: 'Seats', spectate: 'Watch only (AI vs AI)', add: 'Add AI player', you: 'You',
    follow: 'Follow', followAbove: 'Follow the model above', pickModel: 'Choose model', pickPersona: 'Choose style',
    minPlayers: 'At least {n} players needed', unsupported: "This model can't play this step. Pick another.",
    loadFailed: "Couldn't load models", noModels: 'No models available right now', retry: 'Retry', remove: 'Remove', close: 'Close',
    bot: 'AI {n}', modelOf: "{name}'s model", personaOf: "{name}'s style", unknownModel: 'Current model', modelLoading: 'Loading', lanes: '{n} lanes',
  },
  ja: {
    title: '席', spectate: '観戦のみ（AI 同士）', add: 'AI プレイヤーを追加', you: 'あなた',
    follow: '連動', followAbove: '上のモデルに合わせる', pickModel: 'モデルを選択', pickPersona: 'スタイルを選択',
    minPlayers: '{n} 人以上必要です', unsupported: 'このモデルではこの手番を進められません。別のモデルを選んでください',
    loadFailed: 'モデル一覧を読み込めませんでした', noModels: '現在選べるモデルはありません', retry: '再試行', remove: '外す', close: '閉じる',
    bot: 'AI {n}', modelOf: '{name} のモデル', personaOf: '{name} のスタイル', unknownModel: '現在のモデル', modelLoading: '読み込み中', lanes: '{n} 回線',
  },
  ko: {
    title: '좌석', spectate: '관전만 (AI 대결)', add: 'AI 플레이어 추가', you: '나',
    follow: '따라가기', followAbove: '위 모델 따라가기', pickModel: '모델 선택', pickPersona: '스타일 선택',
    minPlayers: '최소 {n}명이 필요해요', unsupported: '이 모델로는 이 단계를 진행할 수 없어요. 다른 모델을 선택해 주세요',
    loadFailed: '모델 목록을 불러오지 못했어요', noModels: '지금 선택할 수 있는 모델이 없어요', retry: '다시 시도', remove: '빼기', close: '닫기',
    bot: 'AI {n}', modelOf: '{name}의 모델', personaOf: '{name}의 스타일', unknownModel: '현재 모델', modelLoading: '불러오는 중', lanes: '회선 {n}개',
  },
};

/** Maps a host locale to one of the five copy tables, as game-barrier does. */
export function rosterLocale(locale) {
  const key = String(locale || '');
  if (ROSTER_TEXT[key]) return key;
  const base = key.split(/[-_]/)[0].toLowerCase();
  if (base === 'zh') return /hans|cn|sg/i.test(key) ? 'zh-Hans' : 'zh-Hant';
  return ROSTER_TEXT[base] ? base : 'en';
}

/** The copy for one locale with the card's overrides applied (unknown keys are ignored). */
export function rosterCopy(locale, overrides) {
  const base = ROSTER_TEXT[rosterLocale(locale)];
  const out = { ...base };
  if (overrides && typeof overrides === 'object') {
    for (const [k, v] of Object.entries(overrides)) if (k in base && typeof v === 'string') out[k] = v;
  }
  return out;
}

const fill = (text, values) => text.replace(/\{(\w+)\}/g, (m, k) => (k in values ? String(values[k]) : m));

/**
 * Turns core state into what the lobby draws. Only the persona label and hint, the
 * seat names and public model fields reach it; promptVars never do.
 */
export function rosterView(state, { copy, personas, minPlayers, maxPlayers, slotIds, botSeats }) {
  const personaById = new Map((personas || []).map((p) => [p.id, p]));
  const seats = state.seats;
  const active = seats.filter((s) => s.kind !== 'empty').length;
  const bots = seats.filter((s) => s.kind === 'bot').length;
  const humanSeat = slotIds?.[0] ?? null;
  const floor = state.spectating ? Math.max(minPlayers, 2) : minPlayers;
  const rows = seats.map((s, i) => {
    const number = i + 1;
    if (s.kind === 'human') return { kind: 'human', seatId: s.seatId, number, name: copy.you };
    if (s.kind === 'empty') return { kind: 'empty', seatId: s.seatId, number, canHoldBot: !botSeats || botSeats.has(s.seatId) };
    const persona = personaById.get(s.personaId);
    const following = s.modelKnown !== false && s.modelId === null;
    const removable = active - 1 >= minPlayers && (!state.spectating || bots - 1 >= floor) && !(state.spectating && s.seatId === humanSeat);
    return {
      kind: 'bot', seatId: s.seatId, number, name: s.name,
      modelName: s.modelKnown === false ? copy.modelLoading : s.modelName || copy.unknownModel, modelLane: s.modelLane || '', following,
      personaLabel: persona ? String(persona.label) : '', personaHint: persona && typeof persona.hint === 'string' ? persona.hint : '',
      error: s.error ? copy.unsupported : '',
      removable,
    };
  });
  const canAdd = active < maxPlayers;
  return {
    title: copy.title, count: `${active}/${maxPlayers}`, spectating: state.spectating,
    // Each empty seat that can hold a bot is an add row, while there is room.
    rows: rows.filter((r) => r.kind !== 'empty' || (canAdd && r.canHoldBot)),
    atMinimum: active <= minPlayers || (state.spectating && bots <= floor),
    minimumNote: fill(copy.minPlayers, { n: minPlayers }),
  };
}

/**
 * Rows for the model menu: the follow row first, then series groups. Inside a group, the lanes
 * of one model sit under that model as one entry, in the platform's order. No prices.
 */
export function modelMenuView(list, { copy, selected, followName }) {
  const groups = (list.groups || []).map((g) => {
    const entries = new Map();
    for (const m of g.models) {
      if (!entries.has(m.name)) entries.set(m.name, { name: m.name, lanes: [] });
      entries.get(m.name).lanes.push({ id: m.id, lane: m.lane || '', selected: m.id === selected, disabled: !!m.disabled });
    }
    return {
      series: g.series,
      entries: [...entries.values()].map((e) => ({ ...e, selected: e.lanes.some((l) => l.selected), disabled: e.lanes.every((l) => l.disabled) })),
    };
  });
  return { follow: { label: copy.followAbove, current: followName || copy.unknownModel, selected: selected === null }, groups };
}

const CSS = `@layer hr-comp{
.hr-ro{container-type:inline-size;box-sizing:border-box;color:var(--chat-text,#fff);font:inherit}
.hr-ro *,.hr-ro *::before{box-sizing:border-box}
.hr-ro:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-ro:lang(ko){word-break:keep-all}
.hr-ro__list{display:flex;flex-direction:column;gap:8px;max-width:680px;margin:0 auto}
.hr-ro__head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 4px}
.hr-ro__title{margin:0;font-size:16px;font-weight:600}
.hr-ro__count{font-size:14px;font-variant-numeric:tabular-nums}
.hr-ro__switch{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:44px;padding:0 12px;border:1px solid var(--chat-border,#333);border-radius:12px;background:var(--chat-surface,#1e1f24);color:inherit;font:inherit;text-align:start;cursor:pointer}
.hr-ro__track{flex:none;position:relative;width:40px;height:24px;border-radius:999px;background:color-mix(in srgb,var(--chat-text,#fff) 22%,transparent);transition:background .15s}
.hr-ro__track::after{content:'';position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:var(--chat-bg,#17181a);transition:transform .15s}
.hr-ro__switch[aria-checked="true"] .hr-ro__track{background:var(--chat-accent,#ff6d97)}
.hr-ro__switch[aria-checked="true"] .hr-ro__track::after{transform:translateX(16px)}
.hr-ro__seat{display:grid;grid-template-columns:32px minmax(0,1fr) auto 44px;grid-template-areas:"num name persona remove" "model model model model";align-items:center;gap:8px;padding:10px 8px 10px 12px;border:1px solid var(--chat-border,#333);border-radius:12px;background:var(--chat-surface,#1e1f24)}
.hr-ro__seat--human{grid-template-columns:32px minmax(0,1fr);grid-template-areas:"num name";min-height:56px}
.hr-ro__num{grid-area:num;display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:50%;background:color-mix(in srgb,var(--chat-text,#fff) 12%,transparent);font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.hr-ro__name{grid-area:name;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.hr-ro__chip{display:flex;align-items:center;gap:6px;min-width:0;height:40px;padding:0 10px;border:1px solid var(--chat-border,#333);border-radius:999px;background:var(--chat-bg,#17181a);color:var(--chat-text,#fff);font:inherit;font-size:14px;cursor:pointer;position:relative}
.hr-ro__chip::before{content:'';position:absolute;inset:-2px 0}
.hr-ro__chip svg{flex:none;width:16px;height:16px}
.hr-ro__chip-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-ro__chip--model{grid-area:model}
.hr-ro__chip--persona{grid-area:persona;max-width:40cqi}
.hr-ro__chip--error{border-color:var(--chat-danger,#e5484d);border-width:2px}
.hr-ro__tag{flex:none;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--chat-accent,#ff6d97) 18%,transparent);color:var(--chat-text,#fff);font-size:12px;line-height:1.4}
.hr-ro__caret{flex:none;margin-inline-start:auto;width:16px;height:16px}
.hr-ro__reason{grid-column:1/-1;display:flex;gap:6px;align-items:flex-start;margin:0;font-size:13px;color:var(--chat-text,#fff);overflow-wrap:anywhere}
.hr-ro__reason::before{content:'';flex:none;width:8px;height:8px;margin-top:6px;border-radius:50%;background:var(--chat-danger,#e5484d)}
.hr-ro__remove{grid-area:remove;display:flex;align-items:center;justify-content:center;width:44px;height:44px;border:0;border-radius:50%;background:transparent;color:var(--chat-text,#fff);cursor:pointer}
.hr-ro__remove svg{width:18px;height:18px}
.hr-ro__remove[aria-disabled="true"]{opacity:.38;cursor:default}
.hr-ro__add{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:64px;border:1.5px dashed color-mix(in srgb,var(--chat-text,#fff) 40%,transparent);border-radius:12px;background:transparent;color:var(--chat-text,#fff);font:inherit;font-weight:600;cursor:pointer}
.hr-ro__note{margin:0;font-size:13px;color:var(--chat-text,#fff)}
@container (min-width:600px){
.hr-ro__seat{grid-template-columns:32px minmax(0,1fr) minmax(0,2fr) auto 44px;grid-template-areas:"num name model persona remove";min-height:56px;padding:6px 6px 6px 12px}
.hr-ro__chip--persona{max-width:180px}
.hr-ro__add{min-height:56px}
}
.hr-ro button:focus-visible,.hr-ro-menu button:focus-visible{outline:2px solid var(--chat-accent,#ff6d97);outline-offset:2px}
.hr-ro-menu{position:fixed;inset:0;z-index:4000;display:flex;align-items:flex-end;justify-content:center;container-type:inline-size;background:color-mix(in srgb,#000 48%,transparent);color:var(--chat-modal-text,var(--chat-text,#fff));font:inherit}
.hr-ro-menu:lang(ja){line-break:strict;word-break:auto-phrase}
.hr-ro-menu:lang(ko){word-break:keep-all}
.hr-ro-menu__box{display:flex;flex-direction:column;width:100%;max-height:78%;border-radius:24px 24px 0 0;background:var(--chat-modal-bg,#17181a);box-shadow:0 -8px 32px rgba(0,0,0,.28);padding-bottom:env(safe-area-inset-bottom)}
.hr-ro-menu__head{display:flex;align-items:center;gap:8px;padding:12px 8px 8px 20px}
.hr-ro-menu__title{flex:1;min-width:0;margin:0;font-size:16px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-ro-menu__close{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border:0;border-radius:50%;background:transparent;color:inherit;cursor:pointer}
.hr-ro-menu__close svg{width:20px;height:20px}
.hr-ro-menu__body{overflow:auto;padding:0 8px 12px;overscroll-behavior:contain}
.hr-ro-menu__group{position:sticky;top:0;z-index:1;margin:0;padding:8px 12px 4px;background:var(--chat-modal-bg,#17181a);font-size:13px;font-weight:600}
.hr-ro-menu__row{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;padding:6px 12px;border:0;border-radius:10px;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer}
.hr-ro-menu__row:hover{background:var(--chat-modal-surface,#2c2e32)}
.hr-ro-menu__row[aria-disabled="true"]{cursor:default}
.hr-ro-menu__row[aria-disabled="true"] .hr-ro-menu__name{opacity:.5}
.hr-ro-menu__text{display:flex;flex-direction:column;min-width:0;flex:1}
.hr-ro-menu__name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hr-ro-menu__sub{font-size:13px;overflow-wrap:anywhere;color:var(--chat-modal-text,var(--chat-text,#fff));opacity:.82}
.hr-ro-menu__model{display:flex;align-items:center;gap:10px;width:100%;min-height:48px;padding:6px 12px;border:0;border-radius:10px;background:transparent;color:inherit;font:inherit;text-align:start;cursor:pointer}
.hr-ro-menu__model:hover{background:var(--chat-modal-surface,#2c2e32)}
.hr-ro-menu__model[aria-disabled="true"]{cursor:default}
.hr-ro-menu__model[aria-disabled="true"] .hr-ro-menu__name{opacity:.5}
.hr-ro-menu__count{flex:none;font-size:13px;opacity:.82}
.hr-ro-menu__model .hr-ro__caret{margin:0;transition:transform .15s}
.hr-ro-menu__model[aria-expanded="true"] .hr-ro__caret{transform:rotate(180deg)}
.hr-ro-menu__lanes{padding-inline-start:16px}
.hr-ro-menu__lane{flex:none;padding:1px 6px;border:1px solid var(--chat-border,#333);border-radius:999px;font-size:12px}
.hr-ro-menu__check{flex:none;width:18px;height:18px;color:var(--chat-modal-accent,var(--chat-accent,#ff6d97))}
.hr-ro-menu__skel{height:48px;margin:0 4px;border-radius:10px;background:linear-gradient(90deg,var(--chat-modal-surface,#2c2e32) 0,color-mix(in srgb,var(--chat-modal-surface,#2c2e32) 60%,var(--chat-modal-bg,#17181a)) 50%,var(--chat-modal-surface,#2c2e32) 100%);background-size:200% 100%;animation:hr-ro-skel 1.2s linear infinite}
.hr-ro-menu__skel+.hr-ro-menu__skel{margin-top:4px}
.hr-ro-menu__fail{display:flex;flex-direction:column;gap:12px;align-items:stretch;padding:12px}
.hr-ro-menu__fail p{margin:0}
.hr-ro-menu__empty{margin:0;padding:12px;font-size:14px;color:var(--chat-modal-text,var(--chat-text,#fff));opacity:.82}
.hr-ro-menu__btn{min-height:44px;padding:0 18px;border:1px solid color-mix(in srgb,var(--chat-accent,#ff6d97) 55%,transparent);border-radius:999px;background:color-mix(in srgb,var(--chat-accent,#ff6d97) 14%,var(--chat-bg,#17181a));color:var(--chat-text,#fff);font:inherit;font-weight:600;cursor:pointer}
@container (min-width:600px){
.hr-ro-menu{align-items:center}
.hr-ro-menu__box{width:420px;max-height:78%;border-radius:16px}
}
@keyframes hr-ro-skel{to{background-position:-200% 0}}
@media (prefers-reduced-motion:reduce){.hr-ro-menu__skel{animation:none}.hr-ro__track,.hr-ro__track::after,.hr-ro-menu__model .hr-ro__caret{transition:none}}
}`;

const ICONS = {
  chip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 1v4M15 1v4M9 19v4M15 19v4M1 9h4M1 15h4M19 9h4M19 15h4"/></svg>',
  persona: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/></svg>',
  caret: '<svg class="hr-ro__caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check: '<svg class="hr-ro-menu__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
};

function injectCss(doc) {
  if (doc.getElementById('hr-comp-ai-player-roster-css')) return;
  const style = doc.createElement('style');
  style.id = 'hr-comp-ai-player-roster-css';
  style.textContent = CSS;
  doc.head.appendChild(style);
}

/**
 * @param {object} config RosterConfig (components-spec §2.3) plus optional locale and copy.
 */
export function createRoster(config) {
  const { sdk = null, locale, copy: overrides, personas, minPlayers, maxPlayers, slots, onChange, container: defaultContainer = null } = config || {};
  const lang = rosterLocale(locale ?? sdk?.user?.get?.()?.locale);
  const copy = rosterCopy(lang, overrides);
  const slotList = Array.isArray(slots) ? slots : [];
  const slotIds = slotList.filter((s, i) => s?.allowHuman ?? i === 0).map((s) => s.seatId);
  const botSeats = new Set(slotList.filter((s) => s?.contextId).map((s) => s.seatId));
  let root = null, doc = null, menu = null, disposed = false;
  const core = createRosterCore({
    ...config,
    humanName: copy.you,
    botName: (n) => fill(copy.bot, { n }),
    onChange: (state) => { render(); if (typeof onChange === 'function') onChange(state); },
  });

  function el(tag, cls, attrs = {}, targetDoc = doc) {
    const node = targetDoc.createElement(tag);
    if (cls) node.className = cls;
    for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) node.setAttribute(k, String(v));
    return node;
  }
  const text = (node, value) => { node.textContent = value; return node; };

  function resolveDom(container) {
    const anchor = container || root || defaultContainer || null;
    const targetDoc = anchor?.ownerDocument || doc || globalThis.document || null;
    if (!targetDoc || !targetDoc.head || !targetDoc.body) return null;
    const host = anchor?.closest?.('[data-chat="author-stage"]')
      || anchor?.closest?.('[data-chat="root"]')
      || targetDoc.querySelector?.('[data-chat="author-stage"]')
      || targetDoc.querySelector?.('[data-chat="root"]')
      || targetDoc.body;
    const menuLang = anchor?.closest?.('[lang]')?.getAttribute?.('lang') || lang;
    return { targetDoc, host, menuLang };
  }

  function render() {
    if (!root) return;
    const v = rosterView(core.getState(), { copy, personas, minPlayers, maxPlayers, slotIds, botSeats });
    const list = el('div', 'hr-ro__list');
    const head = el('div', 'hr-ro__head');
    head.append(text(el('h2', 'hr-ro__title'), v.title), text(el('span', 'hr-ro__count', { 'aria-label': `${v.title} ${v.count}` }), v.count));
    list.append(head);
    if (config.allowSpectate !== false) {
      const sw = el('button', 'hr-ro__switch', { type: 'button', role: 'switch', 'aria-checked': v.spectating });
      sw.append(text(el('span'), copy.spectate), el('span', 'hr-ro__track', { 'aria-hidden': 'true' }));
      sw.addEventListener('click', () => core.setSpectating(!v.spectating));
      list.append(sw);
    }
    for (const r of v.rows) {
      if (r.kind === 'empty') {
        const add = el('button', 'hr-ro__add', { type: 'button' });
        add.innerHTML = ICONS.plus;
        add.append(text(el('span'), copy.add));
        add.addEventListener('click', () => core.addBot(r.seatId));
        list.append(add);
        continue;
      }
      const row = el('div', 'hr-ro__seat' + (r.kind === 'human' ? ' hr-ro__seat--human' : ''), { 'data-seat': r.seatId });
      row.append(text(el('span', 'hr-ro__num', { 'aria-hidden': 'true' }), String(r.number)), text(el('span', 'hr-ro__name'), r.name));
      if (r.kind === 'bot') {
        const model = el('button', 'hr-ro__chip hr-ro__chip--model' + (r.error ? ' hr-ro__chip--error' : ''),
          { type: 'button', 'aria-haspopup': 'dialog', 'aria-label': `${fill(copy.modelOf, { name: r.name })}: ${r.modelName}${r.modelLane ? ` ${r.modelLane}` : ''}${r.following ? ` (${copy.follow})` : ''}` });
        model.innerHTML = ICONS.chip;
        model.append(text(el('span', 'hr-ro__chip-text'), r.modelName));
        if (r.modelLane) model.append(text(el('span', 'hr-ro__tag'), r.modelLane));
        if (r.following) model.append(text(el('span', 'hr-ro__tag', { 'aria-hidden': 'true' }), copy.follow));
        model.insertAdjacentHTML('beforeend', ICONS.caret);
        model.addEventListener('click', () => { pickModel(r.seatId, { opener: model }); });
        const persona = el('button', 'hr-ro__chip hr-ro__chip--persona', { type: 'button', 'aria-haspopup': 'dialog', 'aria-label': `${fill(copy.personaOf, { name: r.name })}: ${r.personaLabel}` });
        persona.innerHTML = ICONS.persona;
        persona.append(text(el('span', 'hr-ro__chip-text'), r.personaLabel));
        persona.addEventListener('click', () => openPersonaMenu(r, persona));
        const remove = el('button', 'hr-ro__remove', { type: 'button', 'aria-label': `${copy.remove} ${r.name}`, 'aria-disabled': r.removable ? null : 'true' });
        remove.innerHTML = ICONS.close;
        remove.addEventListener('click', () => { if (r.removable) core.removeBot(r.seatId); });
        row.append(persona, remove, model);
        if (r.error) row.append(text(el('p', 'hr-ro__reason', { role: 'status' }), r.error));
      }
      list.append(row);
    }
    if (v.atMinimum) list.append(text(el('p', 'hr-ro__note'), v.minimumNote));
    // Keep focus on the same control across a re-render.
    const active = doc.activeElement, key = active && root.contains(active) ? focusKey(active) : null;
    root.replaceChildren(list);
    if (key) root.querySelector(key)?.focus();
  }
  function focusKey(node) {
    const seat = node.closest('[data-seat]')?.getAttribute('data-seat');
    const cls = [...node.classList].find((c) => c.startsWith('hr-ro__chip--') || c === 'hr-ro__remove' || c === 'hr-ro__switch');
    if (!cls) return null;
    return seat ? `[data-seat="${seat}"] .${cls}` : `.${cls}`;
  }

  // One menu at a time: bottom sheet under 600px, centred dialog above. Esc and backdrop close.
  function openMenu(title, opener, fillBody, { container, onCancel } = {}) {
    const dom = resolveDom(container);
    if (!dom) return false;
    closeMenu();
    const { targetDoc, host, menuLang } = dom;
    injectCss(targetDoc);
    const make = (tag, cls, attrs) => el(tag, cls, attrs, targetDoc);
    const layer = make('div', 'hr-ro-menu', { lang: menuLang });
    const box = make('div', 'hr-ro-menu__box', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const head = make('div', 'hr-ro-menu__head');
    const close = make('button', 'hr-ro-menu__close', { type: 'button', 'aria-label': copy.close });
    close.innerHTML = ICONS.close;
    close.addEventListener('click', () => closeMenu());
    head.append(text(make('h3', 'hr-ro-menu__title'), title), close);
    const body = make('div', 'hr-ro-menu__body');
    box.append(head, body);
    layer.append(box);
    layer.addEventListener('click', (e) => { if (e.target === layer) closeMenu(); });
    layer.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); return; }
      if (e.key !== 'Tab') return;
      const items = [...box.querySelectorAll('button:not([disabled])')];
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && targetDoc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && targetDoc.activeElement === last) { e.preventDefault(); first.focus(); }
    });
    host.append(layer);
    menu = { layer, opener, onCancel };
    fillBody(body, make);
    (body.querySelector('[aria-checked="true"]') || close).focus();
    return true;
  }
  function closeMenu({ cancelled = true } = {}) {
    if (!menu) return;
    const { layer, opener, onCancel } = menu;
    menu = null;
    layer.remove();
    if (opener?.isConnected) opener.focus();
    if (cancelled && typeof onCancel === 'function') onCancel();
  }

  function row(body, { name, sub, lane, selected, disabled, onPick }, make = el) {
    const b = make('button', 'hr-ro-menu__row', { type: 'button', role: 'menuitemradio', 'aria-checked': !!selected, 'aria-disabled': disabled ? 'true' : null });
    const t = make('span', 'hr-ro-menu__text');
    t.append(text(make('span', 'hr-ro-menu__name'), name));
    if (sub) t.append(text(make('span', 'hr-ro-menu__sub'), sub));
    b.append(t);
    if (lane) b.append(text(make('span', 'hr-ro-menu__lane'), lane));
    if (selected) b.insertAdjacentHTML('beforeend', ICONS.check);
    b.addEventListener('click', () => { if (!disabled) onPick(); });
    body.append(b);
  }

  /**
   * Lets the player choose one AI seat's model and changes only that seat's context: the host's
   * own model picker where the stage has one, else the component's series-grouped menu. Call it
   * from the player's click. Works with or without mount(). Resolves once picked or cancelled;
   * thinkingDepth (and thinkingDepthLabel, the host's name for it) is set when the host's
   * picker chose a reasoning depth.
   */
  function pickModel(seatId, options = {}) {
    if (disposed) return Promise.resolve({ ok: false, error: 'INVALID_ARGS' });
    const seatState = core.getState().seats.find((s) => s.seatId === seatId);
    if (!seatState || seatState.kind !== 'bot' || !seatState.contextId) {
      return Promise.resolve({ ok: false, error: 'INVALID_ARGS' });
    }
    const contextId = seatState.contextId;
    // The host's own picker (grouped models, lanes, reasoning depth) when the stage has one. It
    // must be called inside the player's click, so nothing is awaited before it.
    if (hostPicker()) {
      let call;
      try { call = Promise.resolve(sdk.context.pickModel(contextId, {})); } catch (e) { call = Promise.reject(e); }
      return call.then((r) => {
        if (!r || typeof r !== 'object') return { ok: false, cancelled: true, seatId, contextId };
        core.adoptSeatModel(seatId, r);
        const id = typeof r.model === 'string' && r.model ? r.model : null;
        return { ok: true, cancelled: false, seatId, contextId, modelId: id,
          modelName: id ? (typeof r.name === 'string' && r.name) || id : null,
          lane: id && typeof r.lane === 'string' && r.lane ? r.lane : null,
          thinkingDepth: typeof r.thinkingDepth === 'string' && r.thinkingDepth ? r.thinkingDepth : null,
          thinkingDepthLabel: typeof r.thinkingDepth === 'string' && r.thinkingDepth ? (typeof r.thinkingDepthLabel === 'string' && r.thinkingDepthLabel) || r.thinkingDepth : null };
      }, (e) => {
        const error = e?.code || 'UNKNOWN';
        if (error === 'NOT_SUPPORTED') return menuPick(seatId, seatState, contextId, options);
        // Another picker is already open: this tap does nothing.
        if (error === 'BUSY') return { ok: false, cancelled: true, seatId, contextId };
        return { ok: false, cancelled: false, seatId, contextId, error };
      });
    }
    return menuPick(seatId, seatState, contextId, options);
  }
  function hostPicker() {
    if (typeof sdk?.context?.pickModel !== 'function') return false;
    try { return sdk.capabilities?.()?.modelPicker === true; } catch { return false; }
  }

  /** The component's own model list, for stages without the host's picker. */
  function menuPick(seatId, seatState, contextId, options) {
    const dom = resolveDom(options?.container);
    if (!dom) return Promise.resolve({ ok: false, error: 'NO_DOM' });
    const title = typeof options?.title === 'string' && options.title ? options.title : `${seatState.name} · ${copy.pickModel}`;
    const opener = options?.opener ?? dom.targetDoc.activeElement ?? null;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      const opened = openMenu(title, opener, (body, make) => {
        const load = async () => {
          body.replaceChildren(...Array.from({ length: 6 }, () => make('div', 'hr-ro-menu__skel', { 'aria-hidden': 'true' })));
          body.setAttribute('aria-busy', 'true');
          const list = await core.listModels(seatId);
          if (!menu || !body.isConnected) return;
          body.removeAttribute('aria-busy');
          body.replaceChildren();
          if (!list.ok) {
            const failBox = make('div', 'hr-ro-menu__fail', { role: 'status' });
            const retry = text(make('button', 'hr-ro-menu__btn', { type: 'button' }), copy.retry);
            retry.addEventListener('click', load);
            failBox.append(text(make('p'), copy.loadFailed), retry);
            body.append(failBox);
            retry.focus();
            return;
          }
          const followName = (() => { try { return sdk?.model?.get?.()?.name || null; } catch { return null; } })();
          const currentSelected = list.selected !== undefined ? list.selected : (seatState.modelId ?? null);
          const v = modelMenuView(list, { copy, selected: currentSelected, followName });
          const pick = async (id, meta) => {
            closeMenu({ cancelled: false });
            const res = await core.setSeatModel(seatId, id);
            if (!res.ok) {
              finish({ ok: false, cancelled: false, seatId, contextId, error: res.error });
              return;
            }
            const updated = core.getState().seats.find((s) => s.seatId === seatId);
            finish({
              ok: true,
              cancelled: false,
              seatId,
              contextId,
              modelId: updated?.modelId ?? id,
              modelName: updated?.modelName ?? meta?.name ?? null,
              lane: id ? (meta?.lane || null) : null,
            });
          };
          row(body, { name: v.follow.label, sub: v.follow.current, selected: v.follow.selected, onPick: () => { void pick(null, null); } }, make);
          if (!v.groups.length) {
            body.append(text(make('p', 'hr-ro-menu__empty', { role: 'status' }), copy.noModels));
          } else {
            for (const g of v.groups) {
              if (g.series) body.append(text(make('p', 'hr-ro-menu__group', { role: 'presentation' }), g.series));
              for (const e of g.entries) {
                if (e.lanes.length === 1) {
                  const l = e.lanes[0];
                  row(body, { name: e.name, lane: l.lane, selected: l.selected, disabled: l.disabled, onPick: () => { void pick(l.id, { name: e.name, lane: l.lane }); } }, make);
                  continue;
                }
                // A model with several lanes: one row that opens its lanes; the chosen one starts open.
                const head = make('button', 'hr-ro-menu__model', { type: 'button', 'aria-expanded': e.selected, 'aria-disabled': e.disabled ? 'true' : null });
                const t = make('span', 'hr-ro-menu__text');
                t.append(text(make('span', 'hr-ro-menu__name'), e.name));
                head.append(t, text(make('span', 'hr-ro-menu__count'), fill(copy.lanes, { n: e.lanes.length })));
                head.insertAdjacentHTML('beforeend', ICONS.caret);
                const lanes = make('div', 'hr-ro-menu__lanes', { role: 'group', 'aria-label': e.name });
                lanes.hidden = !e.selected;
                for (const l of e.lanes) {
                  row(lanes, { name: l.lane || e.name, selected: l.selected, disabled: l.disabled, onPick: () => { void pick(l.id, { name: e.name, lane: l.lane }); } }, make);
                }
                head.addEventListener('click', () => {
                  if (e.disabled) return;
                  lanes.hidden = !lanes.hidden;
                  head.setAttribute('aria-expanded', String(!lanes.hidden));
                });
                body.append(head, lanes);
              }
            }
          }
          (body.querySelector('[aria-checked="true"]') || body.querySelector('button'))?.focus();
        };
        load();
      }, {
        container: options?.container,
        onCancel: () => finish({ ok: false, cancelled: true, seatId, contextId }),
      });
      if (!opened) finish({ ok: false, error: 'NO_DOM' });
    });
  }

  function openPersonaMenu(seatRow, opener) {
    const current = core.getState().seats.find((s) => s.seatId === seatRow.seatId)?.personaId;
    openMenu(`${seatRow.name} · ${copy.pickPersona}`, opener, (body, make) => {
      for (const p of personas || []) {
        row(body, { name: String(p.label), sub: typeof p.hint === 'string' ? p.hint : '', selected: p.id === current,
          onPick: () => { closeMenu({ cancelled: false }); core.setSeatPersona(seatRow.seatId, p.id); } }, make);
      }
    });
  }

  return Object.freeze({
    async mount(el) {
      if (!el || !el.ownerDocument) throw new TypeError('ai-player-roster: mount needs an element');
      doc = el.ownerDocument;
      injectCss(doc);
      root = el;
      root.classList.add('hr-ro');
      render();
    },
    unmount() {
      disposed = true;
      closeMenu();
      if (root) { root.replaceChildren(); root.classList.remove('hr-ro'); }
      root = null;
      core.dispose();
    },
    getState: core.getState,
    addBot: core.addBot, removeBot: core.removeBot, setSpectating: core.setSpectating,
    setSeatModel: core.setSeatModel, setSeatPersona: core.setSeatPersona, markSeatError: core.markSeatError,
    syncFromHost: core.syncFromHost, seatVars: core.seatVars, listModels: core.listModels,
    randomizeSeatModels: core.randomizeSeatModels, clearSeatModels: core.clearSeatModels,
    pickModel,
  });
}
