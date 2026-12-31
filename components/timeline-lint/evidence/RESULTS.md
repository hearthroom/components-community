# 查證與實測證據

版本：1.1.0。

1.1.0 新功能：詞條 `deadY`／`attrs` 對應新檢查類 `dead-year`／`attr-clash`；`cred` 紀錄的死訊與年分不算數；新匯出 `review()` 覆核總表。

## 自動測試（2026-12-30）

- 組件測試：`node test/timeline-lint.test.mjs`，50 項全過（原有的 dead-alive、era-clash、ambiguous 各驗該報與不該報、80 年門檻、死後復活、查無此人、單世界簡寫、report 三語、怪詞條不炸；新增英文死亡詞整詞比對、`dead: true`、拉丁人名整詞比對、單世界簡寫帶 `world`、`unknown-world`）。
- 來源 repo 的自檢：`node tools/timeline_lint.js`，43 項全過；覆核頁自檢 12 項全過。
- （1.0.0 時做的，1.1.0 未重做）五份 README 的範例逐份抽出，對 `dist/index.mjs` 實跑：`lint.mjs` 的輸出與該份 README 所列輸出逐字一致、結束碼 1；`main.mjs` 用假的 `use` 呼叫，報告語言正確。AGENTS.md 的接線範例同樣跑得起來。
- README 與 AGENTS.md 裡寫的死亡詞、`dead` 欄位、人名整詞比對、`unknown-world` 行為，另以小腳本逐項驗過。
- dist 由產生器輸出：43228 bytes，sha256 與 `component.json` 一致。

## 尚未做

- 沒有在網站上的卡片實跑。
- 沒有跑官方的 `hearthroom component pack --check`。
- 沒有拿真實的大型世界書統計誤報率。

## 已知限制

- 沒標 `dead` 的詞條靠詞表判斷，只認清單上的詞。英文只有 `deceased`、`the late`、`died`、`killed`、`passed away`、`posthumous`（整詞、不分大小寫，不含 `fallen`）；清單外的寫法（像隱喻的「長眠」）會誤報。出路是在詞條標 `dead: true`（0/1 欄位），就不看內文。
- 詞表收了、語境卻不是在說這個人已死（像提到別人的死、「殉職展覽」這種巧合）仍會漏報。
- 拉丁字母人名整詞且不分大小寫：跟常用字同形的名字（像 `Will`、`May`）在 `era-clash` 可能被一般用字帶出。中文名照子字串比對。
- 報告是給作者看的清單，誤報掃一眼就能略過。

## 1.2.0 (2026-12-30)

Review feedback on #122: the review page should follow `lang`. Done — `review(entries, data, { lang })` takes `zh-Hant` (default), `zh-Hans` or `en`; the page text, table headers, evidence-grade options and the embedded lint report all follow. Unknown or missing `lang` falls back to Traditional Chinese, so 1.1.0 callers see no change. Tests 50 → 53; source self-checks: lint 43, review 15. dist 46162 bytes, sha256 matches `component.json`.
