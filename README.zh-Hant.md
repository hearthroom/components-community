[English](README.md) · [繁體中文](README.zh-Hant.md) · [简体中文](README.zh-Hans.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

# Hearthroom 社群組件

在 [Hearthroom](https://sukisuki.ai) 上寫卡時，很多東西不必自己從頭寫：從聊天裡的擲骰和角色面板、一句一句的對話框、立繪與轉場、音效、存檔，到 2D 和 3D 遊戲引擎，這裡都有現成的。不論是聊天卡還是遊戲卡，都找得到能用的。每一樣叫一個**組件**：一個資料夾，裡面有程式、說明、版本號和開放授權，裝進卡片就能用。

這些組件由社群和作者自己維護，收什麼、怎麼做也由社群決定。Hearthroom 提供的是發布組件的平台。

這裡的遊戲核心和引擎只是第一版。你可以改進它、接手維護，也可以另做一套完全不同的。要改它們，問題和修改都提到這個倉庫；[官方源](https://github.com/hearthroom/components)只從這裡同步穩定版本，所以這裡的版本可能比官方新。已經用了某個組件的卡片，在作者自己更新之前，都會維持當初安裝的版本。

## 使用組件

1. 到[組件目錄](https://sukisuki.ai/zh-Hant/components)挑一個，每一頁都寫了它做什麼、怎麼用。
2. 安裝 [Hearthroom CLI](https://github.com/hearthroom/cli#install)（命令列工具）。
3. 把組件加進你的卡片資料夾：

   ```sh
   hearthroom component add community/sfx-synth --dir my-card
   ```

4. 照那個組件 README 的「最小範例」接上。如果是 AI 助手幫你寫卡，請它執行 `hearthroom component guide community/sfx-synth`，會印出專門寫給 AI 的說明。

想讓遊戲裡的角色自己拿主意？把[決策指引](docs/decisions.zh-Hant.md)交給寫卡助手，或用[六筆示範](docs/examples/decision-model/README.zh-Hant.md)在自己的電腦訓練搭檔。

## 這個倉庫怎麼看

想看懂一個組件，先讀它的 README，再讀 `AGENTS.md`，最後看 `src/`。第一個建議看 [sfx-synth](components/sfx-synth/README.zh-Hant.md)，它不需要其他組件。

| 位置 | 內容 |
|---|---|
| `components/` | 一個組件一個資料夾：說明、程式、測試、圖片 |
| `cards/` | 卡片原始碼，其中 [wolf6](cards/wolf6/README.md) 是完整的狼人殺 |
| `contracts/` | `component.json` 等資料檔的格式定義 |
| `scripts/` | 跑測試、發布版本、製作狼人殺人物包的程式 |
| `templates/` | 一份最簡單的 README 大綱 |
| `test/` | 卡片與發布程式的測試；組件的測試放在各自的資料夾 |
| `tools/` | 準備地圖資料用的輔助程式 |
| `hearthroom-source.json` | 這個倉庫有哪些組件，手動登記 |
| `hearthroom-index.json` | 發布用的索引，由 CLI 產生，不要手改 |

## 一個修改怎麼上架

1. **先說一聲**：想法到 Discussions 聊；錯誤，或已經談好要做的事，開 issue。小修正可以跳過這步。
2. **開分支**：在你自己的 fork 裡修改。
3. **跑檢查**：先在自己電腦上跑，開 pull request 後會自動再跑一次。
4. **取得同意**：改現有的組件，要它的負責人同意；新組件由社群維護者確認授權、安全，以及是不是真的像 README 寫的那樣能用。
5. **合併**：由社群維護者核准並合併。合併就是發布，每個新版本都會自動打上標籤並列入目錄。發布過的版本不能再改，之後要修就得換新的版本號。

## 參與方式

從小到大：

- 回答別人的問題，或在[現有的 issue](https://github.com/hearthroom/components-community/issues) 補上你知道的線索。
- [回報問題](https://github.com/hearthroom/components-community/issues/new/choose)。
- 修正說明，或改善翻譯。
- 修一個錯誤，並附上測試。
- 提議一個新組件，再把它做出來。

步驟都在 [CONTRIBUTING.md](CONTRIBUTING.md)（英文）。另外各有一份範例：[issue 怎麼寫](docs/examples/issue.md)、[pull request 怎麼寫](docs/examples/pull-request.md)。AI 助手請讀 [AGENTS.md](AGENTS.md)。誰決定什麼、怎麼成為維護者，寫在 [GOVERNANCE.md](GOVERNANCE.md)。每個組件由誰負責、哪些正在找人接手，看 [OWNERS.md](OWNERS.md)。

## 到哪裡聊

用中文寫就可以。

- **有問題**：[Q&A](https://github.com/hearthroom/components-community/discussions/categories/q-a)
- **有想法**：[Ideas](https://github.com/hearthroom/components-community/discussions/categories/ideas)
- **做好了想給大家看**：[Show and tell](https://github.com/hearthroom/components-community/discussions/categories/show-and-tell)
- **即時聊天**：[Discord 頻道](https://discord.com/channels/1547534113601224764/1585587095039377498)

參與時請遵守[行為準則](CODE_OF_CONDUCT.md)。程式採用 [MIT 授權](LICENSE)，附帶的第三方檔案列在 [NOTICE](NOTICE)。
