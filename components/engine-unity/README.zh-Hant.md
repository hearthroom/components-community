# Unity 6 遊戲引擎

實驗版。讓 Unity 6 網頁遊戲在卡片裡執行，用 C# 呼叫 AI 和存讀檔。

[把現有 Unity 專案搬到卡片預覽](IMPORT.zh-Hant.md)

**什麼時候用** — 適合單執行緒的 Web 匯出。純 JS 遊戲可用網頁遊戲載入器。請自行確認 Unity 授權。

![Unity 6 遊戲引擎](media/cover.webp)

*Unity 6 遊戲引擎 · WebGL 2*

本機舞台使用 Chrome 159、Unity 6000.7.1f1 和 WebGL 2。AI 和存檔服務採模擬，尚未測試實機手機。

## 安裝

**`.data` 檔案可以直接上傳。** 請使用 0.13.53 以上版本的 Hearthroom CLI，完成第 1–4 步並預覽卡片後，再照一般方式推送或上傳。

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. 匯出專案**

從組件目錄複製起步專案，在安裝 Web Build Support 的 Unity 6000.7.1f1 開啟副本。切換至 Web，選 **Five Stars → Build Web** 產生場景與匯出檔。

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**檔案大小與載入**　起步專案使用 Disk Size with LTO、IL2CPP Optimize Size 和 High 程式碼裁剪，建置可能較久，下載量較小。如果遊戲依名稱載入類別，請保留這些類別，並用網頁版實測。連同 Web 外掛一起重新匯出，離開時才能釋放畫面更新回呼與音訊。啟動時會顯示進度，失敗可重試。若顯示記憶體不足，請先關閉其他分頁或應用程式。再次開啟時仍可能需要下載四個檔案。 [Unity Web](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-optimization/c-sharp)

**2. 在本機試玩**

直接開啟網頁時有兩種單人玩法。首頁是 Five Stars，開啟 `/runner.html` 可玩橫版動作範例 Beacon Run。兩者都使用模擬 AI，存檔只保留在此分頁。

按 A、D 或左右方向鍵移動，空白鍵跳躍，X 攻擊，可以同時按住。觸控時左手按方向，右手按跳躍和攻擊。擊破紅色守衛後按 I 請 AI 點燈，跑到塔前過關。按 S 儲存位置與守衛進度，按 L 讀檔，也能直接點上排的 AI、SAVE、LOAD。

```sh
cp dist/index.mjs templates/action/definition.mjs templates/action/runner.html Starter/Build/Stars/ &&
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/runner.html
# http://127.0.0.1:8096/
```

**3. 放進新卡片**

下方 `example=templates/action` 選用 Beacon Run。要玩 Five Stars，改成 `example=templates`。啟動檔和匯出的四個檔案要用同一版。

```sh
example=templates/action
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp "$example/rules.json" my-game/rules.json &&
cp templates/main.mjs "$example/definition.mjs" my-game/assets/game/ &&
mkdir -p my-game/assets/stars &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data my-game/assets/stars/ &&
hearthroom media manifest my-game &&
node -e "const a=require('./my-game/assets/manifest.json').assets; for(const ext of ['loader.js','framework.js','wasm','data']) if(!a['stars/Stars.'+ext]) throw Error('Missing Stars.'+ext)"
```

**4. 預覽卡片**

四個檔案缺任何一個就停下來，確認四個索引都出現在素材清單。預覽時試玩一輪，確認能存讀檔、退出和重開。

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. 推送試玩卡**

預覽正常後再推送私密試玩卡。開啟回傳連結，存檔再重開，確認存檔進度。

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

### 從 C# 呼叫舞台

建立 `StageClient(HearthroomBridge.Open())` 並讀取 `stage.Available`。用 `Call(method, paramsJson, done, onDelta)` 呼叫公開舞台方法。支援停止的方法可用 `Cancel(id)` 發出意圖，最後結果由原回呼收到。離開場景時釋放訂閱與客戶端。既有 `RoomClient`、AI 步驟和存檔可沿用原入口。

[三席推理教學](../../docs/stage-engines/README.zh-Hant.md)使用同一份宣告，示範兩個引擎如何發言、投票和讀回存檔。

## API

| JavaScript | C# |
| --- | --- |
| `adapter.mount(target, game)` | `HearthroomBridge.Open()` |
| `game.dispatch(command, args)` | `bridge.Dispatch(command, args, done)` |
| `game.turn.run([{step}])` | `bridge.Ask(step, done)` |
| `game.save.checkpoint()` / `restore()` | `bridge.Save(done)` / `Load(done)` |
| `adapter.resize()` / `pause()` / `resume()` / `unmount()` | `bridge.Changed += OnChange` |
| `options.onProgress(0…1)` / `options.timeoutMs` | `Reply.ok` / `code` / `state` / `rows` |

### 用 Tide & Timber 和朋友對戰

兩人各自選一張符文，雙方都出招後才一起揭曉。潮水剋火焰，火焰剋樹林，樹林剋潮水。範例用 `community/multiplayer-turns` 管理回合。頁面不支援房間時，會直接進入單人練習。

**本機雙人預覽**　先照第 1 步匯出 Starter。從組件原始碼目錄執行下列指令，使用有 `game preview --players` 的 CLI 和支援 SharedWorker 的瀏覽器。這張預覽卡會複製本機的組件程式。啟動設定已寫明原始 `.data` 路徑。匯出檔留在本機即可。

```sh
test ! -e duel &&
hearthroom game init duel --engine dom &&
hearthroom component add community/multiplayer-turns@1.0.0 --dir duel &&
mkdir -p duel/assets/components/community/engine-unity@0.6.1/dist duel/assets/stars &&
cp dist/index.mjs duel/assets/components/community/engine-unity@0.6.1/dist/ &&
cp templates/rooms/rules.json duel/rules.json &&
cp templates/main.mjs templates/rooms/definition.mjs duel/assets/game/ &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data duel/assets/stars/ &&
hearthroom media manifest duel &&
hearthroom game preview duel --players 2
```

1. 打開並排預覽連結，一邊按 **Create room**，另一邊輸入十碼房號後按 **Join**。若有待接受的邀請或待恢復的連線，會優先處理。
2. 主控按 **Start duel**。先選一張符文，再按 **Pass lead**。用預覽控制列讓第一位玩家斷線再重連，原本的選擇會保留。讓另一位玩家出招，兩邊就能看到結果。
3. 新主控按 **Play again** 可再玩一局。按 **Leave room** 會離房，若有人中途離房，主控待新玩家加入後可開新局。用 `hearthroom game preview duel --serve` 可直接試玩單人練習。

**目前限制**　網站上的試玩卡不能開房。房間沒有存檔，AI 回覆也不會逐字顯示。斷線重連只能回到還在進行的房間。CLI 可模擬共同 AI 與邀請操作，無法模擬本人提問的回覆。

### 從 C# 操作房間

以下腳本適合只有一顆全畫面按鈕的獨立場景。自訂畫面時，先用從左上角起算的 `r.x`、`r.y`（各為 0 至 1）判斷點到哪顆按鈕。先訂閱事件再進房。開房、加入、邀請和本人提問都要在點擊回呼裡直接呼叫，延到 Update 或等待其他工作完成後，可能需要重新點擊。

```cs
using Hearthroom.Web;
using UnityEngine;

public sealed class RoomButton : MonoBehaviour
{
    HearthroomBridge bridge;
    RoomClient client;
    RoomState state;
    bool busy;

    void Start() {
        bridge = HearthroomBridge.Open();
        client = new RoomClient(bridge);
        bridge.Changed += Receive;
        client.Watch(Done);
    }
    void OnDestroy() { if (bridge != null) bridge.Changed -= Receive; }

    void Done(Reply r) {
        busy = false;
        if (r.ok) state = r.room;
        else Debug.LogWarning(r.code);
    }
    void Receive(Reply r) {
        if (r.kind == "room:tap") {
            if (busy || state == null || !state.available) return;
            busy = true;
            if (!string.IsNullOrEmpty(state.code)) client.Invite(Done);
            else if (!string.IsNullOrEmpty(state.pending)) client.Join("", Done);
            else client.Create(2, Done);
        } else if (r.kind.StartsWith("room:")) state = r.room;
    }
}
```

送出操作前先確認 `state.connection == "online"`。成員或主控改變時重讀 `state.members`、`state.self`、`state.host` 與 `state.lead.self`。接手後從可見的資料和訊息還原進度。收到 `room:end` 時清空舊局。沒有房間功能的頁面請保留單人玩法。

| 要做的事 | RoomClient 用法 |
|---|---|
| 進出房間 | `Create(2, Done)`、`Join(code, Done)`、`Invite(Done)`、`Link(Done)`、`Leave(Done)` |
| 傳訊與補讀 | 玩家文字用 `Text("Hi", Done)`，遊戲動作用 `Action("{}", Done, "lead")`。用 `Messages(0, Done)` 補讀，以非空序號去重。 |
| 同步進度 | `Read("round", Done)` 取得 `r.json` 和 `r.version`。再用 `Write("round", "1", r.version, Done)` 或 `Remove("round", r.version, Done)`。新增鍵時版本傳 null，收到 OUTDATED 要重讀。 |
| 主控交接 | `Pass(memberId, Done)`、`Release(Done)`、`Claim(Done)`。只有 `lead.self` 為真時才推進遊戲。 |
| 共同 AI | 先確認 `roomAi`、`aiStatus == "ready"`、`lead.self`。呼叫 `Run("table_chat", "{}", "round1:opening", Done)`，預設全房收到。 |
| 本人提問 | 另查 `roomAsk`。玩家點擊時呼叫 `Ask("advisor", "{}", "round1:hint", Done)`，只在本人的回呼裡讀答案。 |

每個操作可另寫回呼解析 `r.json`。AI 回覆先檢查 `r.ok` 和結果的 `status`，再讀 `text`。重試、重連或換主控時，同一題沿用原本的 step，新問題再換 step。要限定收件人，Text、Action、Run 的 `members` 或 Write 的 `readers` 請傳非空的成員代號陣列。收到 `room:data` 的移除通知時，清掉畫面上的舊值。

網站開房前需要宣告房間分攤方式或個人 AI。Run 要用共同 AI，Ask 要用不含共用歷史的個人 AI。詳見[房間宣告、AI 與限制](https://sukisuki.ai/developers/stage/rooms)。

## FAQ

**為什麼觸控會出現 SuspendError？**

在 Chrome 159 實測，Unity 6000.7.1f1 原生觸控回呼會出現這個錯誤。Five Stars 用 `tapOnly` 接收點按。Beacon Run 用 `options.controls` 分別追蹤每根手指的 Pointer Events，讓原始觸控事件不再送進 Unity 回呼。兩者都不設時保留原生操作。遊戲內選單打開前請暫停，關閉後恢復，原本按住的鍵要重新按下。

**怎麼處理音效與效能？**

第一次實際點按或按鍵後才啟用音效。暫停或切到背景會靜音，離開時釋放音訊資源。每次 Update 只讀一次輸入，物理運算留在 Unity，按需存檔。拿目標手機連玩十分鐘，比較前後的每幀耗時、操作延遲和記憶體，必要時縮小貼圖與畫布像素。 [Unity Web Audio](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/audio)

**為什麼畫布是空的？**

選 WebGL 2，關閉多執行緒、壓縮與資料快取。四個檔案取自同一次建置，每檔最多 100 MiB。不支援額外的 StreamingAssets、.br、.gz 或 .unityweb。 [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**手機怎麼測？**

用 iOS Safari 15+、Android Chrome 58+ 真機測試。初始記憶體依平常實測用量設定，縮小貼圖和解壓後的資料，避免依賴 iframe 內的 IndexedDB。 [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**為什麼出現 bridge_unavailable？**

請用附帶的網頁或卡片執行 Web 版本。編輯器的播放模式無法連到網頁。

**玩家關掉畫面後，怎麼再回來？**
組件會在輸入區上方顯示「回到遊戲」按鈕。按下後重新打開舞台，並依現在的狀態重畫場景，進度不會少。換到另一段對話後，引擎的按鈕會消失。搭配 `community/game-barrier` 時，入口一律由它管理，換對話後也只保留它的按鈕。卡片有自己的入口，或會在舞台關閉時自己呼叫 `adapter.unmount()`，請傳 `returnEntry: false`。按「回到遊戲」只會重新掛上場景，`await adapter.mount()` 後面的程式不會再跑一次。每次進遊戲都要做的事，請放進場景的 `Start()`。

**從 0.5.0 升級要改什麼？**
卡片已有自己的入口時，升版請加上 `returnEntry: false`，否則玩家會看到兩個。其他卡不用改。
