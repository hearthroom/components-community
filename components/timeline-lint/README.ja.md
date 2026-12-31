# 年表の矛盾チェック (`community/timeline-lint`)

公開前に実行する作者向けチェックです。世界設定の項目と年表の食い違いを見つけます。項目と年表の記録は別々に書くため、片方だけ直して忘れると、実際に遊ぶまで気づけないことがあります。このコンポーネントはデータを読んで報告を出すだけで、項目の書き換えも AI の呼び出しもしません。

チェックは六種類です：

| 種類 | 報告される条件 |
|---|---|
| `dead-alive` | 年表では死亡しているのに、項目に `dead: true` がなく、見出しにも本文にも「已故」「deceased」などの語がないため、生きているように読める。 |
| `era-clash` | 項目の本文が別の人物に触れているが、二人の記録の年が 80 年以上離れていて、同じ時代ではない。 |
| `ambiguous` | その名前の記録が複数の世界にあるのに、項目がどの世界かを示していない。 |
| `unknown-world` | 項目の `world` が年表に見つからない。名前が一致しないため、その項目はまったくチェックされていない。 |
| `dead-year` | 項目の `deadY` が、年表の死亡記録の年と合わない。 |
| `attr-clash` | 項目の `attrs` の値が、年表で `set` された最新の値と違う。 |

![公開前に一度実行し、項目と年表の食い違いを先に見つけます](media/cover.webp)

*公開前に一度実行し、項目と年表の食い違いを先に見つけます*

## インストール

```sh
hearthroom component add community/timeline-lint --dir my-game
hearthroom media manifest my-game
```

ファイルは `assets/components/community/timeline-lint@<バージョン>/` に入ります。

## データ形式

- **項目**：`[{ name, text, world?, dead? }]`（見出し、本文、属する世界、故人かどうか）。`name` は記録の `who` の名前と完全に一致させてください。`dead` は 0/1 の欄です。`true`（または `1`）なら作者が故人だと把握しているとみなし、`dead-alive` は語の一覧を一切見ません。省略または `false` のときだけ語の一覧で判定します。故人にはこちらを優先して使ってください。
- **記録**：`{ home, worlds: [{ name, records }] }`。世界が一つなら `{ records }` で足り、その場合は項目に `world` があってもなくてもチェックします。
- 記録一件：`who`（名前の配列）、`text`、`when: { y }`（年）、任意の `died`（誰の死亡記録か）、任意の `raised`（誰が復活したか）。
- 項目には `deadY`（死亡年、数値）と `attrs`（`{ キー: 値 }`、例：`{ "age": 16 }`）も書けます。`dead-year` は "Entry \"Delmar\" says the death was in year 7, but the timeline has it in year 3: one side is wrong, reconcile them."、`attr-clash` は "Entry \"Acheng\" gives \"age\" as 16, but the latest value set by the timeline is 70: one side was changed and the other forgotten (reincarnation, gender or age changes are the usual case)." と報告します。年表が一度も `set` していないキーは比較も報告もしません。
- 記録には `set`（`{ キー: 値 }`、この記録から有効）、`cred`（`"belief"` か `"hearsay"`。なければ事実）、確認用の `ev`（根拠となる原文）と `pending`（AI が判断できなかった点）も書けます。`ev` と `pending` はチェックに使いません。

**噂は数えません。** `cred: "hearsay"`（または `"belief"`）の記録にある死亡は死亡扱いにしません。項目でその人を生きているように書いても `dead-alive` は出ず、噂の年は `era-clash` の時代の幅にも入りません。

## 例 1：Node で手元実行

`dist/index.mjs` は読み込んで使うライブラリで、`node dist/index.mjs` では何も出力されません。`my-game` に三つのファイルを置きます。

`entries.json`：

```json
[
  { "name": "Delmar", "text": "The dock foreman who hauls cargo on the south bank every day.", "world": "Northreach" },
  { "name": "Wren", "text": "A boat girl who grew up hearing stories about Aldous." }
]
```

`data.json`：

```json
{
  "home": "Northreach",
  "worlds": [
    { "name": "Northreach", "records": [
      { "who": ["Delmar"], "text": "Delmar died when the port sank", "when": { "y": 3 }, "died": ["Delmar"] },
      { "who": ["Wren"], "text": "Wren found the iron box in the boathouse", "when": { "y": 1 } },
      { "who": ["Aldous"], "text": "Aldous rebuilt the dock", "when": { "y": 90 } }
    ] },
    { "name": "Southmere", "records": [
      { "who": ["Wren"], "text": "The Wren of Southmere put to sea", "when": { "y": 5 } }
    ] }
  ]
}
```

`lint.mjs`（パスのバージョンは導入したものに置き換えてください）：

```js
import { readFileSync } from 'node:fs';
import { lint, report } from './assets/components/community/timeline-lint@1.2.0/dist/index.mjs';

const [entriesFile = 'entries.json', dataFile = 'data.json', lang = 'en'] = process.argv.slice(2);
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const result = lint(read(entriesFile), read(dataFile));

console.log(report(result, lang));
process.exitCode = result.problems.length ? 1 : 0;   // 矛盾があれば終了コード 1。公開手順の前段に使えます
```

実行：

```sh
node lint.mjs
```

出力：

```text
❌ Found 3 conflict(s) between entries and the timeline:
- Entry "Delmar" treats them as alive, but the timeline of Northreach has their death in year 3. Set dead: true on the entry, or fix its text / mark it with "the late" / "deceased".
- Entry "Wren" matches people in Northreach, Southmere. Add a world field, or lookups may pick the wrong one.
- Entry "Wren" mentions Aldous, but Wren's records are from 1 and Aldous's from 90. They share no era: do not write them as having met.
(checked 2 entries)
```

## 例 2：カード開発中に呼び出す

以下は `assets/game/main.mjs` の全文です。開発中に一度実行し、コンソールで報告を確認します。作者用の道具なので、プレイヤーに渡す前に外してください。

```js
export async function start({ use }) {
  const { lint, report } = await use('timeline-lint');

  // 自分の項目と記録に置き換える
  const ENTRIES = [{ name: 'Delmar', text: 'The dock foreman who hauls cargo every day.' }];
  const DATA = { records: [{ who: ['Delmar'], text: 'Delmar died when the port sank', when: { y: 3 }, died: ['Delmar'] }] };

  console.log(report(lint(ENTRIES, DATA), 'en'));
}
```

## 確認用の一覧表（review）

年表を手書き・抽出したあと、原作者に目を通してもらうページです。HTML 一ページ分が文字列で返るので、ファイルに保存してブラウザで開いてください。

```js
import { readFileSync, writeFileSync } from 'node:fs';
import { review } from './assets/components/community/timeline-lint@1.2.0/dist/index.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
writeFileSync('review.html', review(read('entries.json'), read('data.json')));   // review.html をブラウザで開く
```

- いちばん上に lint の報告が入ります。`pending` の付いた記録は「要判断」の一覧にまとまるので、まずそこを見てください。
- 記録一件につき一行で、根拠の原文 `ev` が並びます。証拠の等級と「誰が思っているか／誰が広めたか」はその場で直せます。要らない行はチェックを外してください。
- 書き出しボタンで修正済みの JSON が得られます。`pending` とチェックを外した行は自動で消えます。
- 記録に `id` は不要です。書き出しは行の位置で対応させます。ほかの最上位の欄（`rels` や `open` など）はそのまま書き出しに残ります。
- 1.2.0：`review(entries, data, { lang })` で `zh-Hant`（既定）・`zh-Hans`・`en` を選べます。埋め込まれる報告も同じ言語になります。

## API

- `lint(entries, data)` → `{ problems, checked }`。各問題は `kind` と `entry` を持ち、種類に応じて `world`、`year`、`who`、`a`、`b`、`worlds` が付きます。`checked` は項目数です。
- `report(result, lang?)` → 人が読む文章。
- `lang`：報告の言語。`zh-Hant`（既定）、`zh-Hans`、`en` の三つだけで、それ以外は `zh-Hant` になります。日本語カードには `en` をおすすめします。
- `textOf(lang)` → その言語の文型表。
- `review(entries, data)` → 確認用一覧表の HTML 文字列（上の節を参照）。

`data` には必ずオブジェクトを渡してください（記録がなければ `{ records: [] }`）。

## FAQ

**年表にない人物はなぜ報告されないのですか？** 世界設定には年表に出ない人物（通行人、店主、背景の人物）が普通にたくさんいます。記録がないことは矛盾ではなく、全部挙げると本当の問題が埋もれます。

**本文に「死」とあるのに `dead-alive` が出るのはなぜ？** 中国語では「死」一文字を死亡の目印にしません。「死黨」（親友）や「死對頭」（宿敵）は生きている人の言葉だからです。「已故」「生前」「死於」「去世」など明確な語を使ってください。

**項目を確実に故人扱いにするには？** 項目に `dead: true` を付けてください。本文の言葉遣いに頼らない構造化された欄なので、こちらをおすすめします。付いていない項目だけが語の一覧で判定されます。

**英語ではどの語が認識されますか？** 次の語だけです：`deceased`、`the late`、`died`、`killed`、`passed away`、`posthumous`。**単語全体で一致し、大文字小文字を区別しません**。`The late` や `Deceased` は認識され、`skilled` は `killed` に、`studied` は `died` になりません。一覧にない表現（`fallen` や `perished` など）は認識されません。中国語の語は部分一致です。日本語の「故人」などは認識されないので、`dead: true` を使ってください。

**本文中の人名はどう照合しますか？** `era-clash` では、ラテン文字の名前は単語全体で一致したときだけ数え、大文字小文字は区別しません（`Anna` は `Ann` への言及になりません）。漢字やかなの名前は部分一致です。

**`unknown-world` が出たら？** 項目の `world` に誤字がないか確認してください。`worlds[].name` と完全に同じである必要があります。直すまで、その項目はチェックされていません。

**生き返る人物は？** 記録に `raised` を加えてください。最新の生死記録が復活なら報告されません。

**何年離れると別の時代ですか？** 80 年です。各人の最も古い記録年から最も新しい記録年までを期間とし、二つの期間の間が 80 年以上のとき報告します。年のない記録はこのチェックに使いません。

## テスト

```
node test/timeline-lint.test.mjs
```
