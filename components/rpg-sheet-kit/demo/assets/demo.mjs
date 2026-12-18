// Playable Flash-level local preview demo for official/rpg-sheet-kit.
// Demonstrates inventory stacking/equip/use -> sdk.input draft, band & fuzzy
// non-spoiler relation meters + crossing-meter, and quest steps/countdown + day-track.

const DEMO_CSS_ID = 'hr-rpg-sheet-demo-css';
const DEMO_CSS = `
.demo-shell{box-sizing:border-box;min-height:100%;max-width:860px;margin:0 auto;padding:12px;display:flex;flex-direction:column;gap:10px;background:var(--chat-bg,#17181a);color:var(--chat-text,#fff);font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}
.demo-shell *{box-sizing:border-box}
.demo-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:12px;border:1px solid var(--chat-border,#333);background:var(--chat-surface,#1e1f24)}
.demo-bar__title{margin:0;font-size:15px;font-weight:700}
.demo-bar__sub{margin:2px 0 0;font-size:12px;color:var(--chat-text-muted,#c5c5c5)}
.demo-controls{display:flex;flex-wrap:wrap;gap:6px}
.demo-btn{min-height:36px;padding:0 11px;border-radius:8px;border:1px solid var(--chat-border,#333);background:var(--chat-bg,#17181a);color:var(--chat-text,#fff);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}
.demo-btn:hover{border-color:var(--chat-accent,#ff6d97)}
.demo-composer{display:flex;flex-direction:column;gap:5px;padding:10px 12px;border-radius:12px;border:1px solid var(--chat-border,#333);background:var(--chat-surface,#1e1f24)}
.demo-composer__label{font-size:12px;font-weight:600;color:var(--chat-text-muted,#c5c5c5)}
.demo-composer__input{width:100%;min-height:42px;padding:8px 10px;border-radius:8px;border:1px solid var(--chat-border,#333);background:var(--chat-bg,#17181a);color:var(--chat-text,#fff);font:inherit;font-size:13.5px}
.demo-log{margin:0;font-size:12px;color:var(--chat-text-muted,#c5c5c5)}
`;

function initialState() {
  return {
    stats: [
      { id: 'hp', label: '體力', value: 18, min: 0, max: 20, tone: 'positive' },
      { id: 'san', label: '理智', value: 64, min: 0, max: 99, tone: 'warn' },
      { id: 'silver', label: '銀幣', value: 12, min: 0, max: null, unit: '枚', tone: 'accent' },
    ],
    inventory: {
      items: [
        {
          id: 'copper-key',
          name: '銅鑰匙',
          qty: 1,
          category: '線索',
          icon: '🔑',
          description: '在櫃台抽屜底層找到的舊銅鑰匙，刻著「地窖」二字。',
          actionDraft: '我拿出{name}試探地下室門鎖。',
        },
        {
          id: 'tonic',
          name: '安神鎮靜劑',
          qty: 2,
          category: '消耗品',
          icon: '🧪',
          consumable: true,
          description: '苦澀的草藥水，能短暫壓下心悸。',
          actionDraft: '我服下一瓶{name}穩住心神。',
        },
        {
          id: 'coat',
          name: '防雨長大衣',
          qty: 1,
          category: '裝備',
          icon: '🧥',
          slot: 'armor',
          modifiers: { 防護: 2, 理智上限: 5 },
          description: '厚實的油布大衣，能擋住雨夜寒意。',
          actionDraft: '我拉緊{name}的衣領，走進雨裡。',
        },
        {
          id: 'silver-dagger',
          name: '銀柄短匕',
          qty: 1,
          category: '裝備',
          icon: '🗡',
          slot: 'weapon',
          modifiers: { 交鋒: 4 },
          description: '刀身刻滿細密防禦紋，對付異物格外順手。',
          actionDraft: '我按住腰間的{name}以防突變。',
        },
      ],
      equipped: { armor: 'coat' },
    },
    relations: {
      axes: [
        {
          id: 'trust',
          label: '信任（隱藏區間）',
          min: 0,
          max: 100,
          display: 'band',
          bands: [
            { min: 0, max: 39, label: '戒備', tone: 'danger' },
            { min: 40, max: 69, label: '觀望', tone: 'mid' },
            { min: 70, max: 100, label: '交心', tone: 'high' },
          ],
        },
        {
          id: 'favor',
          label: '好感（模糊估計）',
          min: 0,
          max: 100,
          display: 'fuzzy',
          fuzzRadius: 10,
        },
        {
          id: 'debt',
          label: '公開人情',
          min: 0,
          max: 100,
          display: 'exact',
          bands: [
            { min: 0, max: 33, label: '尚淺', tone: 'low' },
            { min: 34, max: 66, label: '互助', tone: 'mid' },
            { min: 67, max: 100, label: '過命', tone: 'high' },
          ],
        },
      ],
      characters: [
        {
          id: 'lin',
          name: '林掌櫃',
          role: '古董店老闆',
          tone: 'warn',
          note: '神情鎮定，但提到地窖時手指微微收緊。',
          values: { trust: 58, favor: 63, debt: 40 },
        },
        {
          id: 'su',
          name: '蘇記者',
          role: '同行調查員',
          tone: 'positive',
          note: '手裡有十年前舊案剪報，願意交換線索。',
          values: { trust: 76, favor: 78, debt: 72 },
        },
      ],
      meters: [
        {
          id: 'tension',
          title: '雨夜局勢（分區比例條）',
          segments: [
            { id: 'calm', label: '平靜', value: 45, tone: 'positive' },
            { id: 'rumor', label: '疑雲', value: 35, tone: 'warn' },
            { id: 'danger', label: '異變', value: 20, tone: 'danger' },
          ],
        },
      ],
    },
    quests: {
      timeline: {
        title: '雨夜調查四段日程',
        currentIndex: 1,
        nodes: [
          { id: 't1', label: '戌時・入店' },
          { id: 't2', label: '亥時・搜證' },
          { id: 't3', label: '子時・對質' },
          { id: 't4', label: '寅時・破曉' },
        ],
      },
      quests: [
        {
          id: 'cellar',
          title: '查明古董店地下室',
          summary: '趁掌櫃去後院添煤油時打開地窖，確認帳簿真偽。',
          priority: 'main',
          giver: '蘇記者',
          steps: [
            { id: 's1', label: '找到櫃台底層的銅鑰匙', status: 'past' },
            { id: 's2', label: '打開地下室門鎖', status: 'now' },
            { id: 's3', label: '抄錄十年前的交易帳頁', status: 'future' },
          ],
          countdown: { remaining: 3, total: 5, unit: '回合', onExpire: 'fail' },
          rewardNote: '關鍵帳頁線索',
        },
        {
          id: 'lantern',
          title: '在暴雨淹街前借到煤油燈',
          priority: 'urgent',
          giver: '林掌櫃',
          steps: [
            { id: 'l1', label: '用銀幣或人情換取煤油燈', status: 'now' },
          ],
          countdown: { remaining: 2, total: 3, unit: '回合', onExpire: 'expire' },
        },
      ],
    },
  };
}

export async function mountDemo(sdk, assetUrl) {
  const { createRpgSheet, createRpgSheetPanel } = await import(assetUrl('rpg-sheet-kit'));
  if (!document.getElementById(DEMO_CSS_ID)) {
    const style = document.createElement('style');
    style.id = DEMO_CSS_ID;
    style.textContent = DEMO_CSS;
    document.head.appendChild(style);
  }

  sdk.stage.open('full');
  const stage = sdk.stage.el();
  const shell = document.createElement('div');
  shell.className = 'demo-shell';

  const topBar = document.createElement('div');
  topBar.className = 'demo-bar';
  const titleWrap = document.createElement('div');
  const h1 = document.createElement('h1');
  h1.className = 'demo-bar__title';
  h1.textContent = '雨夜古董店・RPG 帳本即時驗證';
  const sub = document.createElement('p');
  sub.className = 'demo-bar__sub';
  sub.textContent = '點道具或任務將草稿填入 sdk.input；上方按鈕可模擬劇情推進、倒數與存檔還原。';
  titleWrap.append(h1, sub);

  const controls = document.createElement('div');
  controls.className = 'demo-controls';
  topBar.append(titleWrap, controls);

  const sheetHost = document.createElement('div');

  const composer = document.createElement('div');
  composer.className = 'demo-composer';
  const cLabel = document.createElement('label');
  cLabel.className = 'demo-composer__label';
  cLabel.textContent = '玩家對話輸入框（同步顯示 sdk.input 草稿）';
  const cInput = document.createElement('input');
  cInput.className = 'demo-composer__input';
  cInput.type = 'text';
  cInput.placeholder = '點上方背包道具或任務「填入輸入框」，草稿會出現在這裡…';
  const logLine = document.createElement('p');
  logLine.className = 'demo-log';
  logLine.textContent = '就緒：可切換背包、關係、任務三個頁籤驗證互動。';
  composer.append(cLabel, cInput, logLine);

  shell.append(topBar, sheetHost, composer);
  stage.replaceChildren(shell);

  const sheet = createRpgSheet(initialState(), { locale: sdk?.user?.get?.()?.locale || 'zh-Hant' });
  const initialSnapshot = sheet.getSnapshot();
  let extraItemCount = 0;

  const initialTab = new URLSearchParams(location.search).get('tab') || 'inventory';
  const panel = createRpgSheetPanel({
    container: sheetHost,
    sheet,
    sdk,
    title: '調查員帳本',
    initialTab,
    slotLabels: { armor: '防具', weapon: '武器' },
    onDraft(draft, res, source) {
      const liveVal = sdk?.input?.get?.();
      cInput.value = typeof liveVal === 'string' && liveVal ? liveVal : draft;
      if (source?.type === 'consume') return;
      logLine.textContent = res.ok
        ? `已透過 sdk.input.set 填入草稿：${draft}`
        : `降級顯示草稿（${res.reason}）：${draft}`;
    },
    onUseItem(res) {
      if (res.item.id === 'tonic') {
        sheet.adjustStat('san', 6);
        logLine.textContent = `使用「${res.item.name}」，理智 +6（剩餘 ${res.remaining} 瓶），並已填入草稿。`;
      }
    },
    onEquipChange(res) {
      if (res.ok) {
        const mods = Object.entries(sheet.inventory.getModifiers()).map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${v}`).join('、');
        logLine.textContent = mods ? `裝備已更新，目前加成：${mods}` : '已卸下裝備，目前無裝備加成。';
      }
    },
  });

  function addBtn(label, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'demo-btn';
    b.textContent = label;
    b.addEventListener('click', onClick);
    controls.append(b);
  }

  addBtn('拾獲線索道具', () => {
    extraItemCount += 1;
    sheet.inventory.add({
      id: `clue-${extraItemCount}`,
      name: `沾雨殘頁 #${extraItemCount}`,
      qty: 1,
      category: '線索',
      icon: '📄',
      description: '字跡模糊的舊帳單，寫著午夜交貨地點。',
      actionDraft: '我把{name}攤在燈下仔細比對。',
    });
    logLine.textContent = `已新增「沾雨殘頁 #${extraItemCount}」到背包。`;
  });

  addBtn('拉近林掌櫃信任 +15', () => {
    const r = sheet.relations.adjust('lin', 'trust', 15);
    sheet.relations.adjust('lin', 'favor', 12);
    logLine.textContent = r.crossedBand
      ? `林掌櫃信任跨越區間：${r.previousBand} → ${r.currentBand}！`
      : `林掌櫃信任提升，目前區間維持「${r.currentBand}」。`;
  });

  addBtn('推進任務與下一回合', () => {
    const step = sheet.quests.advanceStep('cellar');
    const tick = sheet.quests.tickCountdown(1);
    sheet.quests.advanceTimeline(1);
    sheet.adjustStat('san', -3);
    const parts = [];
    if (step.ok) parts.push(step.questCompleted ? '主線「查明古董店地下室」已完成' : '主線推進至下一步');
    if (tick.expiredIds.length) parts.push(`已過期：${tick.expiredIds.join(', ')}`);
    if (tick.failedIds.length) parts.push(`倒數歸零失敗：${tick.failedIds.join(', ')}`);
    logLine.textContent = parts.length ? parts.join('；') : '已推進一回合並更新日程。';
  });

  addBtn('模擬 AI 提議變更（applyOps）', () => {
    const res = sheet.applyOps([
      { op: 'item.add', item: { id: 'rusty-knife', name: '鐵鏽小刀', qty: 1, category: '裝備', icon: '🔪', slot: 'weapon', modifiers: { 交鋒: 2 }, actionDraft: '我亮出{name}逼近一步。' } },
      { op: 'relation.adjust', characterId: 'lin', axisId: 'trust', delta: 12 },
      { op: 'item.consume', id: 'golden-key', qty: 1 },
    ], { maxRelationDelta: 15 });
    const rejectedNote = res.rejected.map((r) => `${r.op}:${r.reason}`).join('、');
    logLine.textContent = `applyOps 套用 ${res.applied.length} 項（新增鐵鏽小刀、林掌櫃信任提升），攔截 ${res.rejected.length} 項（${rejectedNote}）。`;
  });

  addBtn('還原開局快照', () => {
    sheet.loadSnapshot(initialSnapshot);
    cInput.value = '';
    logLine.textContent = '已用 loadSnapshot() 還原開局狀態。';
  });

  sdk.on?.('dispose', () => {
    panel.destroy();
    shell.remove();
  });
}
