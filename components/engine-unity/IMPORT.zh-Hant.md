# 把現有 Unity 遊戲搬到卡片預覽

[English](IMPORT.md)

保留原本的場景與操作，用 Web 匯出檔建立一張**新的本機預覽卡**。過程不會上傳專案；之後上傳 Web 匯出檔時，`.data` 檔案可以直接上傳。請準備組件原始碼、裝好 Web Build Support 的 Unity 6、Node.js 22 以上，以及 0.13.53 以上、支援 `game init`、`media manifest` 和 `game preview` 的 Hearthroom CLI。以下指令都在這份教學所在的資料夾執行。首次初始化可能需要下載 game-core。

## 1. 先檢查副本

1. 備份專案，使用 `ProjectSettings/ProjectVersion.txt` 記錄的版本開啟副本。需要升級到 Unity 6 時，先在副本完成轉換，處理編譯錯誤，再用 Play Mode 確認起始場景能玩。這次用 6000.7.1f1 驗證。
2. 把 [HearthroomWeb.cs](tools/HearthroomWeb.cs) 複製到副本的 `Assets/Editor/`，沒有資料夾就新增。從 **File → Build Profiles** 切換到 **Web**。使用標準 Web 設定，避免在個別設定檔覆寫 Player Settings。勾選要匯出的場景，把起始場景放在第一個。
3. 選 **Tools → Hearthroom → Check Web**，查看 Console。點 **Apply Web Packaging Settings** 可一次關閉壓縮、解壓縮備援和資料快取，再檢查一次。這些設定會影響副本後續的 Web 建置，確認後請自行儲存專案。工具會保留指令碼後端、執行緒、場景、版本與外掛。
4. 若已開啟多執行緒，請先確認原生外掛能在單執行緒運作，再到 **Player Settings → Web → Publishing Settings** 關閉原生 C/C++ 多執行緒。使用 WebGL 2，關閉 **Name Files As Hashes**。可查閱 [Unity Web 設定](https://docs.unity3d.com/6000.0/Documentation/Manual/class-PlayerSettingsWebGL.html)。

建置前，將 [Frames.jspre](templates/Starter/Packages/ai.sukisuki.hearthroom/Runtime/Plugins/WebGL/Frames.jspre) 放進專案副本的 `Assets/Plugins/WebGL/`，讓遊戲關閉時能釋放動畫回呼與音訊。若套件已經附上這個外掛，只保留一份。

## 2. 匯出並檢查

建置到一個新的空資料夾，例如與專案並列的 `Web`。把下方兩個路徑改為專案根目錄和**包含** `Build/` 的匯出目錄。檢查時不會執行匯出檔裡的遊戲程式。

```sh
node tools/check-web.mjs "../My Game" "../Web"
```

- **缺檔或檔名對不上**　重新建置一整套。以 `Web/Build/` 為例，應有同名的 `Web.loader.js`、`Web.framework.js`、`Web.data` 和 `Web.wasm`。預覽前先移除對額外 worker 和 StreamingAssets 的依賴。
- **版本不同**　核對編輯器與專案的版本，一次重建四個檔案。工具會比對資料檔內的 UnityFS 版本和專案版本，無法判定兩份腳本是否來自同次建置。
- **檔案已壓縮**　把 **Compression Format** 設為 **Disabled** 再匯出。改名無法解壓縮。
- **單檔超過 100 MiB**　資料檔過大時，先縮小貼圖或音訊。Wasm 過大時，試用以檔案大小為目標的程式碼最佳化。調整裁剪設定後，請驗證反射功能和每個場景。

## 3. 在卡片裡玩

在專案外選一個尚未存在的資料夾。指令會再次檢查，通過後才建立預覽卡。

```sh
node tools/check-web.mjs "../My Game" "../Web" --preview my-preview
hearthroom game preview my-preview --serve
```

點一下遊戲區，用原本的操作方式試玩。確認第一個場景能玩，有多個場景時再切換一次。關閉舞台後可點 **Play** 重新開始。下一次匯出請另選新資料夾。若初始化後中途失敗，已經建立的檔案會保留。

預覽卡把四個遊戲檔複製為 `web/Game.*`，一併放入本機組件和啟動程式。啟動程式會明列資料檔。請只使用來源可信且有權執行的遊戲。獨立預覽使用 `bridge: false`，要用 AI、卡片存檔、房間或暫停與靜音訊息，請接上 [C# 組件](README.zh-Hant.md)。鍵盤、觸控與聲音請分別測試。這張預覽卡請留在本機。
