# キャラの認知と伝聞

誰が何を知り、誰から聞き、どう覚えて信じているかを記録し、そのキャラが聞いた話だけを AI に渡します。

`community/character-knowledge` は依存ゼロのプレーン JSON ライブラリです。「発言そのもの」と「各キャラの記憶メモ」を分けて持ち、聞き間違い、嘘、尾ひれのついた伝聞、複数情報源の裏付け、途中中止できる時間差配信を扱えます。ルール・真相・UI・セーブ処理は作品側に任せます。

**使いどころ**：推理の尋問、宮廷の陰謀、商団の情報戦、町の噂、内緒話など、キャラごとに覚えている内容や信じ方が違うときに使います。同じチャンネルの全員がまったく同じ事実ログを読むだけなら、`community/multi-context-table` 単体で十分です。

![館のサンプルで 3 人のキャラが同じ夜をそれぞれ別々に記憶している図。](media/cover.webp)

*館のサンプルで 3 人のキャラが同じ夜をそれぞれ別々に記憶している図。*

## インストール

```sh
hearthroom component add community/character-knowledge --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/character-knowledge@1.0.0/dist/index.mjs`

マニフェストローダーで短いアセットキーに割り当てて `url(...)` から読み込むと、将来の更新時に 1 か所の変更で済みます。

## 最小例

最小限のゲームで覚えるのは `createKnowledge`、`record`、`knownBy` の 3 つだけです。

```js
const { createKnowledge } = await use('character-knowledge');

const know = createKnowledge();
know.record({ by: 'lin', to: 'chen', text: '北の橋が今朝から通れるようになった。' });

know.knownBy('chen'); // [{ id: 1, text: '北の橋が今朝から通れるようになった。', from: 'lin', origin: 'lin', stance: 'heard', ... }]
know.knownBy('zhou'); // []（周は聞いていないので空）
```

## API

| メソッド | 役割 |
|---|---|
| `createKnowledge(options?)` | 新しいプレーン JSON 状態を作成、または保存済み `state` に接続（`limits`、`onReceive`、`onRehear` は任意）。 |
| `record(input)` | 新しい発言・目撃を記録（`by`、`to`、`text`、任意で `tags`、`byStance`、`derivedFrom`、`ref`、`due`、`perceived`、`revealAudience`）。 |
| `share(claimId, to, opts?)` | 既存の発言を他のキャラへ即時共有（`onRehear` で別情報源からの再聴取を処理）、または `due` 指定で時間差配信を予約。 |
| `deliver(now, opts?)` | 期限到達の配信を決定的に実行し、期限切れの非固定メモを忘却、参照のない発言を回収。 |
| `cancelPending(filter?)` | `seq`、`claimId`、`to`、`via`、`from` で未配信の予約を取り消し。 |
| `updateNote(actor, claimId, patch)` | 1 人の `stance`、`origin`、`read`、`pinned`、`perceived`（`null` で原文に戻す）、`perceivedTags`、`perceivedMeta`、`with` を更新。未聴なら `false`。 |
| `forget(actor, claimId?)` | 1 件のメモ（`pinned` 含む）を削除、または退場キャラの全メモと予約を一括消去して不要な発言を回収。 |
| `knownBy(actor, query?)` | **AI への唯一の読み出し口。** `actor` が聞いた内容だけを返す。`tags`（いずれか一致）、`allTags`（すべて一致）、`stances`、`excludeStances`、`unreadOnly`、`sort`（`'recent'` / `'unread-first'`）、`limit` に対応。 |
| `whoKnows(claimId, filter?)` | **ルール判定専用。** その発言を知っているキャラ一覧と立場を取得。AI に直接渡さないこと。 |
| `trace(claimId)` | **ルール判定専用。** `derivedFrom` を辿って伝聞の変質経路を取得。AI に直接渡さないこと。 |

## FAQ

**なぜ客観的な真偽 `truth` を持たないのですか？** 真相はゲーム本体の状態（またはサーバー側の `context-kit` 審判 preset）に置いてください。ライブラリに真相がなければ、`knownBy` が真相を返すこともありません。

**`stance` に自動で非表示になる特別な文字列はありますか？** ありません。既定の `'know'`（発言者）と `'heard'`（聞き手）以外、すべてただの文字列です。`'refuted'` や `'fabricated'` を入れても自動で隠れません。除外したい場合だけ `knownBy` に `excludeStances` を渡してください。

**聞き間違いや伝聞で任意項目を書き忘れたら漏れませんか？** 安全側に倒れます。`perceived` を指定して `perceivedTags` を省くとタグは空配列になり、`perceivedMeta` がなければ元の `meta` も省かれます。伝聞（`derivedFrom` や本人以外の `share`）で `origin` を省くと `origin: null` になり、同席者 `with` も `revealAudience: true` または `with` を明示しない限り記録されません。

**セーブを 64 KiB 以内に収めるコツは？** `limits: { maxNotes, maxAge }` で古い噂を自動整理し、退場キャラは `forget(actor)` で解放、重要な手掛かりだけ `pinned: true` にしてください。全員が当然知っている世界の出来事は通常のゲーム状態に置き、全員分のメモに複製しないでください。

**このコンポーネントを使えば、AI が口を滑らせることはなくなりますか？** いいえ。管理できるのは `knownBy()` が返す内容だけです。キャラ設定、ワールドブック、共通プロンプト、同じ会話履歴に書かれたことはそのキャラにも見えますし、AI が偶然言い当てることもあります。秘密はそうした場所に書かず、絶対に隠したいことはゲームのルール側で確認してください。
