# ビジュアルノベル進行キット

このコンポーネント（`community/adv-kit`）は、ビジュアルノベル系カードで AI の文章のまわりに必要なパーツをまとめて提供します。場面転換のフェードや暗転（場所・日数のキャプション付き）、立ち絵の自動まばたき・口パク、シーンに連動する BGM、プレイヤーが実際に見たページだけを記録するギャラリー、巻き戻し・分岐・複数セーブスロット・読書位置の保持を扱えます。

文章パーサー、画像素材、テキスト、DOM 描画はカード側で自由に作れます。このキットはタイミング制御、手順の順序、二重カウント防止、古い状態による上書き防止を受け持ちます。

**使いどころ**：AI の返答をシーン・セリフ・日時見出しに分解し、背景や立ち絵付きでページ送りするストーリーカードに向いています。巻き戻し、複数セーブ、ギャラリー解放を入れたいときにも役立ちます。コードのルールやスコア・AI の手番を扱うゲームは `official/game-core`、2D/3D キャンバス描画は `official/engine-phaser` か `official/engine-three` を使ってください。

![community/adv-kit で制御するシーン見出し、立ち絵、セーブ・巻き戻しバー](media/preview.webp)

*`community/adv-kit` で制御するシーン見出し、立ち絵、セーブ・巻き戻しバー*

## インストール

```sh
hearthroom component add community/adv-kit --dir my-game
hearthroom media manifest my-game
```

`official/game-core` への依存はなく、すべてのモジュールが 1 本の `dist/index.mjs` にまとまっています。2 行目の実行後、素材マニフェストで `dist/index.mjs` に短いキー名（例：`adv-kit`）を付けてください。

## 最小サンプル

```js
const { createSceneTable, createSceneDirector, createMusicBinding, createRewindHost, createGallery } =
  await import(url('adv-kit'));

const table = createSceneTable({
  backgrounds: { 'cafe@day': url('bg-cafe-day'), 'cafe@night': url('bg-cafe-night'), park: url('bg-park') },
  places: ['cafe', 'park'],
});
const music = createMusicBinding({ scenes: { cafe: 'calm', park: 'bright' } });
music.connect(() => myPlayerAdapter);          // カード側で用意する { unlock(), music(scene, mix), stop() }

const director = createSceneDirector({
  table,
  later: (fn, ms) => setTimeout(fn, ms), cancelLater: clearTimeout,
  paint: (file, ms) => crossfadeBackground(file, ms),
  veil: (on, ms) => setBlackout(on, ms),
  card: (text) => showCaption(text),
  hook: (name, detail) => { if (name === 'scene') music.scene(detail); },
});
// パースした返答の各ページで呼び出し：
director.step({ pre: [{ t: 'head', head: { day: 1, place: 'Cafe', time: '20:00' } }, { t: 'scene', key: 'cafe' }], b: beat },
  () => renderDialogue(beat));

// ギャラリー：完了したページで実際に表示された画像だけを記録
const { host, producer } = createRewindHost({ on: (name, cb) => sdk.on(name, cb), isAllowed: (id, actor) => id === 'cg-1' && actor === 'mio' });
const gallery = createGallery(store, [{ id: 'cg-1', actor: 'mio' }], { key: 'gallery' });  // store: { get(key, fallback), set(key, value) }
host.on('performed', (e) => gallery.recordPerformed(e, host.getContext()));
```

## API

各コンストラクターは必須ポートが欠けると `TypeError` を投げます。

### シーンとトランジション

| エクスポート | 説明と主なパラメータ |
|---|---|
| `createSceneTable(spec)` | 場所と時間帯（`place@time`、`place`）の背景対応表を作成。必須：`backgrounds`、`places`。任意：`specials`、`alternates`、`timeWords`、`hourOf`（既定 `clockHour`）、`skipOf`、`moodOf` |
| `createSceneDirector(options)` | 場面転換（初回即時、背景切替 600 ms フェード、場所移動の暗転 500/300/500 ms、日付変更・時間経過の暗転 800/1000/800 ms。モーション軽減や早送り時は自動短縮）とキャプション・フックを進行。必須：`table`、`later`、`cancelLater`、`paint`、`veil`、`card`。任意：`load`、`apply`、`cardText`、`hook`、`reduced`、`fast`、`hidden`、`durations`、`fallbackFile` |
| `createCoverTransition(options)` | DOM を生成する唯一のパーツ。右下にスキップ表示付きの全画面カバーを追加（クリック、Enter、Space、Esc でスキップ可）。必須：`root`、`label` |
| `transitionCss(config?)` | `createCoverTransition` 用の CSS 文字列を生成 |
| `DURATIONS`、`clockHour(text)` | 既定の遷移時間定数と、`HH:MM` から時刻を取り出す既定関数 |

### 立ち絵と BGM

| エクスポート | 説明と主なパラメータ |
|---|---|
| `createSpriteDiff(env?)` | 立ち絵 `<img>` の後ろにまばたき・口パク差分を重ねます（既定 2.5–5.5 秒ごとに 110 ms まばたき、発話中 115 ms ごとに口切替）。`{ bind, unbind, talk, dispose, frame }` を返します |
| `createMusicBinding(options)` | シーン更新を BGM 切替へ変換し、一時割り込み（`overlay`）と初回操作での音声アンロックを管理。必須：`scenes`。`connect(load)` で `{ unlock(), music(scene, mix), stop?() }` を接続 |

### ギャラリー・切替・巻き戻しセーブ

| エクスポート | 説明と主なパラメータ |
|---|---|
| `createGallery(store, allowedEntries, options)` | 閲覧済み CG・イベントを記録（最大 64 件、8192 バイト、小文字 ID）。例外を投げず `status` を返します。`store.set` が Promise を返すときは `recordPerformed` も同じ状態の Promise を返し（失敗時は `'write-error'`）、リストから外れた ID は読み込み時にスキップしつつ保存データに残します。`createRewindHost` の `performed` と連携 |
| `createSwitch(ports)` | 画面やパネルの切替を管理（`createCoverTransition` 対応、IME 変換中の誤操作を回避）。必須：`has`、`load`、`commit`、`clear` |
| `createRewindHost(options)` | 現在の会話と返答を追跡し、ページ表示完了時に `performed` を発火。必須：`on`、`isAllowed` |
| `startIdentitySeed({ archive?, producer, host })` | `archive.list()` に `isCurrent` が 1 件だけあるとき初期会話 ID を設定 |
| `createViewSync(options)` | 安定した返答キー（`reply-sha256:…` または `opening-sha256:…`）を計算・同期 |
| `createArchiveSession(host, scope, ports?)` | `save`（タイトル最大 100 文字）、`open`、`start`、`fork`、`rename`、`remove` を 2 段階確認（`prepare` → `confirm`）でクリック内に同期実行 |
| `createHistoryReader(config)` | 会話履歴を 200 件ずつ（最大 10 万件）読み込み、`reduce` で状態を復元。リビジョン変化時は 1 回再試行 |
| `logRows(list, parse, { decodeUser, unitOf? })`、`latestOf(list, parse, maxChars?)` | バックログ行とチップ、またはセーブスロット要約（日付・場所・時刻・最後の一文）を生成 |
| `createSlotMeta(store, options)` | 最大 20 スロットの要約メタデータを管理（場所・時刻は 16 文字、最後の一文は 40 文字で丸め） |
| `createShardStore(options)` | 長編の進行を最大 6 キーへ分割保存（各 60,000 バイト上限、各周回の最新 8 ターン＋10 ターンごとのチェックポイントを保持）。満杯時は最も古い周回から整理 |
| `createReadPosition(options)`、`onLeave(doc, win, fn)` | 直近 20 件の返答の閲覧ページを保持（6 秒静止で保存）し、非表示・離脱時に終了処理を実行 |

## よくある質問

**ストーリーのパーサーは自前で作る必要がありますか？**
はい。このキットは特定の書式を持たないため、AI の返答をシーン・見出し・ビートへ分解してから `createSceneDirector` や `logRows` に渡してください。

**`official/adaptive-music` をそのまま `createMusicBinding` に渡せますか？**
薄いラッパーを挟んでください。`createMusicBinding` は `{ unlock(), music(scene, mix), stop?() }` を持つプレイヤーを想定しています。

**ある時間帯の背景画像が欠けているときはどうなりますか？**
`createSceneDirector` が同じ場所の別時間帯 → その場所の任意画像 → `fallbackFile` の順に自動でフォールバックします。未知のシーンキーは直前のシーンを維持します。

**ストリーミング途中で表示された画像がギャラリーに二重登録されませんか？**
されません。`createGallery` はページ表示が完了し、会話・世代・返答 ID とキャラクター許可リストがすべて一致したときだけ 1 回記録します。

**ギャラリーや履歴読み込み、分割保存でエラーが起きたら止まりますか？**
止まりません。`createGallery` と `createHistoryReader.refresh()` は例外を投げず状態を返します。`createShardStore` は容量超過時に上限を段階的に下げて（下限 20,000 バイト）再試行し、レート制限時は 5 秒後に再試行して `onWarn` で 1 度通知します。

**セーブ・ロード・新規開始・分岐のあと、画面はどうなりますか？**
この 4 つはどれもプレイヤーを別の会話へ切り替えます。`save` は今の会話をタイトル付きで保存し、そのコピーで続きを遊びます。`confirm` が返す `status: 'ok'` と、`status: 'stale'` に `settled: 'resolved'` が付いたもの、どちらも成功です。どちらになるかはプラットフォームの応答と切り替えのどちらが先に届くかで決まり、どちらでも `value` にプラットフォームの戻り値が入ります。切り替え後、元のセーブセッションは前の会話に属したままで、以降の呼び出しはすべて `stale` を返し、パネルの表示状態も解除されています。`conversation:switch` の処理で古いセッションを破棄し、パネルを開いたままにするなら表示状態を設定し直してから、新しい `createArchiveSession` を作ってください。切り替えのたびにプラットフォームはカードのステージを閉じて `stage:close` を出すので、同じ処理で `sdk.stage.open()` をもう一度呼んでください。セーブ操作は同時に 1 つだけで、ほかは `BUSY` になります。`BUSY` で断られた呼び出しも 1 分 10 回の枠に数えられます。
