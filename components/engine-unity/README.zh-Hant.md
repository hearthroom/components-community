# Unity 6 遊戲引擎

實驗版。讓 Unity 6 網頁遊戲在卡片裡執行，用 C# 呼叫 AI 和存讀檔。

**什麼時候用** — 適合單執行緒的 Web 匯出。純 JS 遊戲可用網頁遊戲載入器。請自行確認 Unity 授權。

![Unity 6 遊戲引擎](media/cover.webp)

*Unity 6 遊戲引擎 · WebGL 2*

Unity 6000.7.1f1 匯出四個檔案共 16.35 MiB。本機舞台以 Chrome 159 關閉快取，各測一次，從開啟到首次回覆 C# 狀態請求，桌機 1600×900 用了 3.15 秒，觸控模擬 390×844 用了 2.81 秒。AI 與存檔服務採模擬，尚未測試實機手機。

## 安裝

**目前還不能上傳 `.data`，請先完成第 1、2 步。開放上傳後再從第 3 步繼續。**

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. 匯出專案**

從組件目錄複製起步專案，在安裝 Web Build Support 的 Unity 6000.7.1f1 開啟副本。切換至 Web，選 **Five Stars → Build Web** 產生場景與匯出檔。

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**2. 在本機試玩**

執行指令後開啟下方網址，點亮一顆星並存檔，請 AI 點亮下一顆，再讀檔回到一顆星。這個頁面模擬 AI，存檔只留在這個分頁。

```sh
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/
```

**3. 放進新卡片**

另開終端機回到組件目錄，用同一版本的原始碼建立全新卡片。只複製四個匯出檔，編輯器專案留在卡片外。

```sh
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp templates/rules.json my-game/rules.json &&
cp templates/main.mjs templates/definition.mjs my-game/assets/game/ &&
mkdir -p my-game/assets/stars &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data my-game/assets/stars/ &&
hearthroom media manifest my-game &&
node -e "const a=require('./my-game/assets/manifest.json').assets; for(const ext of ['loader.js','framework.js','wasm','data']) if(!a['stars/Stars.'+ext]) throw Error('Missing Stars.'+ext)"
```

**4. 預覽卡片**

四個檔案缺任何一個就停下來，檢查通過仍可能漏掉 `.data`。預覽時試玩一輪，確認能存讀檔、退出和重開。

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. 推送試玩卡**

預覽正常後再推送私密試玩卡。開啟回傳連結，存檔再重開，確認星數。

```sh
hearthroom card push my-game
```

## 最小範例

自己的遊戲可將 `ai.sukisuki.hearthroom` 複製到 `Packages`，並在第一個場景載入前開啟橋接。

沿用附帶的啟動檔，或把安裝的入口對應到 engine/unity。規則、AI 步驟與存檔由 game-core 管理，從回呼讀取更新後的狀態。

```js
const { createUnityAdapter } = await import(game.assets.url('engine/unity'));
const adapter = createUnityAdapter({ sdk, files: {
  loader: 'stars/Stars.loader.js', framework: 'stars/Stars.framework.js',
  wasm: 'stars/Stars.wasm', data: 'stars/Stars.data'
} });
sdk.stage.open('full');
if (!(await game.save.restore())) await game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

```cs
var bridge = Hearthroom.Web.HearthroomBridge.Open();
bridge.Ask("aiCollect", reply => {
    if (reply.ok) { /* update the scene from reply.state */ }
});
```

## API

| JavaScript | C# |
| --- | --- |
| `adapter.mount(target, game)` | `HearthroomBridge.Open()` |
| `game.dispatch(command, args)` | `bridge.Dispatch(command, args, done)` |
| `game.turn.run([{step}])` | `bridge.Ask(step, done)` |
| `game.save.checkpoint()` / `restore()` | `bridge.Save(done)` / `Load(done)` |
| `adapter.resize()` / `pause()` / `resume()` / `unmount()` | `bridge.Changed += OnChange` |
| `options.onProgress(0…1)` / `options.timeoutMs` | `Reply.ok` / `code` / `state` / `rows` |

範例只用按鈕，啟用 `options.tapOnly: true` 讓瀏覽器把點按轉成滑鼠操作。這次測試中 Unity 的原生觸控回呼出現 `SuspendError`。若需要拖曳或多點觸控，請保留預設值 `false`，並在目標裝置驗證。

## FAQ

**為什麼畫布是空的？**

選 WebGL 2，關閉多執行緒、壓縮與資料快取。四個檔案取自同一次建置，每檔最多 100 MiB。不支援額外的 StreamingAssets、.br、.gz 或 .unityweb。 [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**手機怎麼測？**

用 iOS Safari 15+、Android Chrome 58+ 真機測試。初始記憶體依平常實測用量設定，縮小貼圖和解壓後的資料，避免依賴 iframe 內的 IndexedDB。 [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**為什麼出現 bridge_unavailable？**

請用附帶的網頁或卡片執行 Web 版本。編輯器的播放模式無法連到網頁。
