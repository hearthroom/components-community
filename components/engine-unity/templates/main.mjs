const messages = {
  en: ['Loading game', 'The game couldn’t load.', 'Not enough memory. Close other tabs or apps, then try again.', 'Retry'],
  'zh-Hant': ['正在載入遊戲', '遊戲載入失敗。', '記憶體不足。請關閉其他分頁或應用程式後再試。', '重試'],
  'zh-Hans': ['正在加载游戏', '游戏加载失败。', '内存不足。请关闭其他标签页或应用后再试。', '重试'],
  ja: ['ゲームを読み込んでいます', 'ゲームを読み込めませんでした。', 'メモリが不足しています。他のタブやアプリを閉じてから、もう一度お試しください。', '再試行'],
  ko: ['게임 불러오는 중', '게임을 불러오지 못했어요.', '메모리가 부족해요. 다른 탭이나 앱을 닫고 다시 시도해 주세요.', '다시 시도'],
};

function loadingView(target, locale) {
  const doc = target?.ownerDocument;
  if (!doc) return;
  const lang = String(locale || doc.documentElement?.lang || 'en');
  const key = /^zh/i.test(lang) ? (/Hans|CN|SG/i.test(lang) ? 'zh-Hans' : 'zh-Hant') : lang.split('-')[0];
  const [loading, failed, memory, retry] = messages[key] || messages.en;
  const panel = doc.createElement('div');
  const text = doc.createElement('p');
  const meter = doc.createElement('progress');
  Object.assign(panel.style, { position:'absolute', inset:'0', zIndex:'1', display:'flex',
    flexDirection:'column', alignItems:'center', justifyContent:'center', padding:'1rem',
    background:'#0a1429', color:'#fff5dc', font:'1rem/1.5 system-ui', textAlign:'center' });
  text.style.maxWidth = '25em';
  text.setAttribute('role', 'status');
  text.textContent = loading;
  meter.max = 100;
  meter.setAttribute('aria-label', loading);
  Object.assign(meter.style, { width:'min(18rem, 90%)', accentColor:'#ffd182' });
  panel.append(text, meter);
  target.append(panel);
  return {
    progress(value) {
      meter.value = Math.floor(value * 100);
      text.textContent = loading + ' ' + meter.value + '%';
    },
    error(code, again) {
      meter.remove();
      text.textContent = code === 'out_of_memory' ? memory : failed;
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = retry;
      Object.assign(button.style, { font:'inherit', border:'0', background:'#ffd182', color:'#0d1930',
        minHeight:'44px', padding:'0.5rem 2rem', cursor:'pointer' });
      button.addEventListener('click', again, { once:true });
      panel.append(button);
      button.focus?.({preventScroll:true});
    },
    remove() { panel.remove(); },
  };
}

export async function start({ manifest, sdk, root = globalThis.document }) {
  const url = key => {
    const value = manifest.assets[key]?.url;
    if (!value) throw new Error('asset_missing');
    return new URL(value, globalThis.location?.origin).href;
  };
  const entry = name => Object.keys(manifest.assets).find(key =>
    key.startsWith('components/' + name + '@') && key.endsWith('/dist/index.mjs'));
  let view, adapter, game, roomGame, standalone;
  const failures = new Map();
  async function load(key) {
    const src = url(key);
    const attempts = failures.get(src) || 0;
    try {
      // A failed module can be remembered by the browser. A new fragment
      // retries that module without changing the HTTP request or its signature.
      return await import(attempts ? src.split('#')[0] + '#retry-' + attempts : src);
    } catch (error) {
      failures.set(src, attempts + 1);
      throw error;
    }
  }
  async function prepare(ticket) {
    const [{createGame}, {createUnityAdapter}, example] = await Promise.all([
      load(entry('official/game-core')), load(entry('community/engine-unity')), load('game/definition.mjs'),
    ]);
    if (generation !== ticket) return;
    const { default:definition, controls } = example;
    const createRoomTurns = example.roomGame && sdk.capabilities?.().rooms
      ? (await load(entry('community/multiplayer-turns'))).createRoomTurns
      : undefined;
    if (generation !== ticket) return;
    roomGame = example.roomGame;
    standalone = example.standalone === true;
    game = createGame(definition, sdk, { assetManifest: manifest });
    adapter = createUnityAdapter({ sdk, returnEntry: false, options: {
      bridge: !standalone, tapOnly: !standalone && !controls, controls, roomGame, createRoomTurns,
      companyName: standalone ? 'Local' : 'Five Stars',
      productName: standalone ? 'Preview' : 'Five Stars', productVersion: '0.5.0',
      onProgress: value => view?.progress(value),
    }, files: standalone ? {
      loader: 'web/Game.loader.js', data: 'web/Game.data',
      framework: 'web/Game.framework.js', wasm: 'web/Game.wasm',
    } : {
      loader: 'stars/Stars.loader.js', data: 'stars/Stars.data',
      framework: 'stars/Stars.framework.js', wasm: 'stars/Stars.wasm',
    } });
  }
  let generation = 0;
  let disposed = false;
  let initialized;
  function clearView() {
    view?.remove();
    view = undefined;
  }
  function leave() {
    clearView();
    generation++;
  }
  sdk.on?.('stage:close', leave);
  sdk.on?.('dispose', () => {
    disposed = true;
    leave();
    root?.removeEventListener('click', reopen);
  });
  async function play() {
    if (disposed) return;
    const ticket = ++generation;
    sdk.stage.open('full');
    clearView();
    const target = sdk.stage.el();
    view = loadingView(target, sdk.user?.get?.()?.locale);
    try {
      if (!adapter) await prepare(ticket);
      if (generation !== ticket) return;
      if (!roomGame && !standalone) initialized ??= game.save.restore().then(found => {
        if (!found && !disposed) return game.save.startNew();
      }).catch(error => { initialized = null; throw error; });
      await initialized;
      if (generation !== ticket) return;
      await adapter.mount(target, game);
      if (generation === ticket) clearView();
    } catch (error) {
      if (generation !== ticket) return;
      if (view) {
        view.error(error?.code, () => generation === ticket && play());
        return;
      }
      sdk.stage.close?.();
      leave();
      throw error;
    }
  }
  // The greeting can mount after this script or be re-rendered after a turn.
  function reopen(event) {
    if (event.target?.closest?.('#five-stars-open, #beacon-run-open, #duel-open, #unity-open') && !sdk.stage.visible?.()) return play();
  }
  root?.addEventListener('click', reopen);
  await play();
  return adapter;
}
