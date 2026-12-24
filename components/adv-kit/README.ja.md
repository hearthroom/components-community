# ビジュアルノベルキット

ビジュアルノベル作りに使う機能です。場面を切り替えるときのフェードと暗転、まばたきや口パクをする立ち絵、BGM の切り替え、ギャラリーの解放、セーブと巻き戻しがそろっていて、どれも単独で使えます。

いつどの絵に切り替えるかを受け持ち、画面の表示はカード側で行います。背景画像、会話ボックス、セーブ画面、画像、音楽は自分で用意します。

**使いどころ**：場面や立ち絵、ギャラリーのあるストーリーカードに向いています。AI の返信を一文ずつ進む会話ボックスにするには、`community/beat-pager` を組み合わせます。普通のチャットに画像を 1 枚出したいだけなら必要ありません。

![adv-kit で場面を切り替える、背景・立ち絵・セリフ付きのビジュアルノベル画面](media/cover.webp)

*adv-kit で場面を切り替える、背景・立ち絵・セリフ付きのビジュアルノベル画面*

## インストール

いまあるカードに加えるときは、まずコンポーネントを入れます。必要なほかのコンポーネントも一緒に入ります。

```sh
hearthroom component add community/adv-kit --dir my-game
hearthroom media manifest my-game
```

次に 3 つのファイルを設定します。カードごとに一度だけで、ほかのコンポーネントを足すときにやり直す必要はありません。

1. `rules.json`：ない場合は、最小サンプルの内容をそのまま使います。すでにある場合は、`game-launch` のルールを `rules` に足し、`pageMode` を `sandbox` にします。`classic` だったときは、変更後に元のスタイルを確認してください。
2. `welcome.md`：`⟦hearthroom-game-launch⟧` を 1 行加えます。プレイヤーには見えません。別の書き出しがあるときは、それぞれに加えます。
3. `assets/game/main.mjs`：自分のコードを置きます。書き方は最小サンプルと同じです。サンプルに `contexts/` のファイルや `card.json` のツールがあれば、それも加えます。

3 つのファイルを置いたら、素材リストを更新してプレビューを開きます。`assets/` のファイルを追加、変更、削除したときも、同じ手順をやり直します。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`Cannot read properties of undefined (reading 'url')` と出るときは、素材リストがまだ更新されていません。書き出しに `⟦hearthroom-game-launch⟧` が見えるときは、`rules.json` に `game-launch` のルールがあるかを確かめてから、素材リストを更新します。既存のカードの確認には `hearthroom card check` を使います。`game check` が使えるのは `game init` で作ったカードだけです。

`hearthroom` コマンドがまだない場合は、[インストール方法](https://cli.hearthroom.club/ja/)を見てください。

## 最小サンプル

空のフォルダーから、手元のプレビューで動くところまでを 4 つの手順で進めます。ポイントは使いません。

**1. 新しいカードを作り、コンポーネントを入れます。**

```sh
hearthroom game init my-game --engine dom --language ja
hearthroom component add community/adv-kit --dir my-game
```

**2. `my-game/rules.json` の中身をすべて次の内容に置き換えます。** コードを起動するためのルールで、設定は一度だけです。

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. `my-game/assets/game/main.mjs` を作り、次のコードを貼り付けます。**

```js
export async function start({ sdk, use }) {
  const { createSceneTable, createSceneDirector } = await use('adv-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;color:#fff;transition:background-color .6s';
  sdk.stage.el().append(root);
  root.innerHTML = '<p id="line" style="padding:24px;font-size:20px"></p>'
    + '<strong id="caption" style="position:absolute;left:24px;bottom:96px;z-index:2;font-size:28px"></strong>'
    + '<div id="black" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none"></div>'
    + '<button id="next" style="position:absolute;left:24px;bottom:24px;z-index:3;min-height:44px">次の場面</button>';
  const [line, caption, black, next] = ['line', 'caption', 'black', 'next'].map((id) => root.querySelector('#' + id));

  const director = createSceneDirector({
    table: createSceneTable({
      places: ['cafe', 'park'],
      backgrounds: { 'cafe@day': '#b5793c', 'cafe@night': '#3b2a55', park: '#2f6b40' },
    }),
    paint: (color) => { root.style.backgroundColor = color; },
    veil: (on, ms) => { black.style.transition = `opacity ${ms}ms`; black.style.opacity = on ? 1 : 0; },
    card: (text) => { caption.textContent = text || ''; },
    later: (fn, ms) => setTimeout(fn, ms),
    cancelLater: (id) => clearTimeout(id),
  });

  const pages = [
    { key: 'cafe', place: 'カフェ', time: '14:00', text: '昼下がりのカフェ。客はまばらだ。' },
    { key: 'cafe', place: 'カフェ', time: '20:00', text: '同じ店。外はもう暗くなっている。' },
    { key: 'park', place: '公園', time: '21:00', text: 'あなたたちは公園まで歩いてきた。' },
  ];
  let i = 0;
  const show = () => {
    const page = pages[i++ % pages.length];
    director.step(
      { pre: [{ t: 'head', head: { day: 1, place: page.place, time: page.time } }, { t: 'scene', key: page.key }] },
      () => { line.textContent = page.text; },
    );
  };
  next.onclick = show;
  show();
}
```

`sdk` はどのカードにも用意されるプラットフォームの窓口です。`use('名前')` は素材リストを見て、入っているコンポーネントを読み込みます。バージョン番号を書かないので、更新してもコードを直す必要はありません。`paint`、`veil`、`card` は自分で用意する 3 つの関数で、背景を変える、黒幕をかける、場所の名前を出す、という役割です。ここでは背景画像の代わりに色を使っています。画像にするときは、`backgrounds` の値を画像の URL に変え、`paint` で背景画像を設定します。

**4. 素材リストを更新して、プレビューを開きます。**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

ターミナルに表示された URL を開くと画面が見られます。Ctrl-C でプレビューを終了します。

**表示されるもの**：茶色の背景と最初の一文が出ます。「次の場面」を押すと、同じ店の背景がゆっくり紫に変わります。もう一度押すと画面が真っ黒になって「公園」と表示され、そのあと緑に明るくなります。

## API

### 場面

| 関数 | 説明 |
|---|---|
| `createSceneTable({ places, backgrounds, … })` | 場所と背景を登録します。`backgrounds` の名前は `場所` か `場所@時間帯` で書き、時間帯は `dawn`、`day`、`dusk`、`night` です。`places` は英小文字で書きます。 |
| `createSceneDirector({ table, paint, veil, card, later, cancelLater, … })` | 場面の切り替え方を決めます。最初の 6 項目は必須です。 |

`createSceneTable` の省略できる項目：`specials`（特別な場面）、`timeWords`（「夕方」のような時間帯の言葉を読み取ります。例：`[['dusk', /夕方/]]`）、`skipOf`（どの文が時間の経過を表すかを判定します）。

`createSceneDirector` の省略できる項目：`load(file)` は画像を先読みします。`cardText(plan)` はタイトルカードの文字を決めます。`reduced()` と `fast()` が `true` を返すと切り替えが短くなります。`fallbackFile` は最初の背景から見つからないときの代わりの画像です。

`createSceneDirector` が返すオブジェクトのメソッド：`step({ pre, b }, body)` は次の文に進み、文字を出してよいタイミングで `body` を呼びます。`snap()` は切り替えをすぐに完了させます。ほかに `reset()`、`state()`、`detail()`、`dispose()` があります。

| 変わったもの | 切り替え |
|---|---|
| 場所は同じで、時間帯か背景が違う | そのままフェード、0.6 秒 |
| 場所が変わる | 暗転して明るくなる、約 1.3 秒。場所の名前を表示 |
| あとの日付になる、または時間が飛ぶ | 暗転して明るくなる、約 2.6 秒 |

### 覆い隠すトランジション

| 関数 | 説明 |
|---|---|
| `createCoverTransition({ root, label, … })` | 画面全体を覆い、覆いきったところで中身を差し替えます。`label` は「スキップ」ボタンの文字を返す関数です。`run(kind, commitAction)` で再生します。`kind` が `'fade'` か `'none'` のときはアニメーションしません。 |
| `transitionCss(config?)` | 覆いの CSS を文字列で返します。自分で `<style>` に入れます。 |

### 立ち絵・BGM・ギャラリー

| 関数 | 説明 |
|---|---|
| `createSpriteDiff({ layers })` | 立ち絵に、まばたきと口を開いた画像を重ねます。`bind(el, img, key)` で結び付け、`talk(el, true)` で話し始め、`talk(el, false)` で止めます。 |
| `createMusicBinding({ scenes, fallback, … })` | 場面のキーを BGM に対応させます。`connect(load)` で自分のプレーヤーをつなぎます。プレーヤーには `unlock()` と `music(scene, mix)` が必要です。 |
| `createGallery(store, allowedEntries, { key })` | どの画像を解放したかを記録します。`store` には `sdk.save` をそのまま使えます。`allowedEntries` は `[{ id, actor }]` です。 |
| `createSwitch({ has, load, commit, clear })` | 立ち絵や衣装を切り替えます。続けて切り替えたときは、最後に選んだものになります。 |

### セーブと巻き戻し

| 関数 | 説明 |
|---|---|
| `createRewindHost({ on, isAllowed, archive })` | 今どの会話のどの文かを覚え、ギャラリーやセーブに使います。 |
| `createViewSync({ read, producer, getContext })` | 今の画面を `createRewindHost` に渡します。 |
| `startIdentitySeed({ archive, producer, host })` | ページを開いたときに、今の会話の ID を補います。 |
| `createArchiveSession(host, { isActive })` | プラットフォームのセーブ操作です：`list()`、`prepare(操作, 対象)`、`confirm(ticket)`。 |
| `createHistoryReader({ history, reduce })` | 会話の記録をすべて読み、今の進み具合を割り出します。 |
| `createSlotMeta(store, { key })` | セーブ枠の説明文です：日付、場所、最後の一文。 |
| `createShardStore({ save, prefix, hash, runOf, turnOf })` | ターンごとの状態を分けて `sdk.save` に保存します。 |
| `createReadPosition({ store, hash })` | 何文目まで読んだかを覚えます。 |
| `logRows(list, parse, { decodeUser })`、`latestOf(list, parse)` | 読み返し用の一覧を作ります。最後の一文も見つけられます。 |
| `onLeave(document, window, fn)` | プレイヤーがページを離れるときに `fn` を呼びます。続けて 2 回呼ばれることがあります。 |

ほかに `clockHour(text)`（`20:00` から時を読み取ります）と `DURATIONS`（標準の切り替え時間）もエクスポートしています。

### プレイヤーが見た画像をギャラリーに記録する

次の順番で登録した画像だけが記録されます。

1. `createRewindHost` で `host` と `producer` を作り、`startIdentitySeed` を呼びます。
2. `host.on('performed', (event) => gallery.recordPerformed(event, host.getContext()))`。
3. 一文を表示するときに `createViewSync` の `await captureBeat()` を呼び、`beat` を受け取ります。
4. 先に `producer.watch(beat, { image, actor, itemId, isVisible })` を呼び、そのあとで画像の `src` を設定します。順番が逆だと記録されません。

## エラー処理

必須の項目が足りないと、作成する関数が `TypeError` を投げます。

| メッセージ | 原因と対処 |
|---|---|
| `scene table` | `createSceneTable` に `places` か `backgrounds` がありません。 |
| `scene director ports` | `createSceneDirector` の必須 6 項目のどれかがありません。 |
| `transition ports`、`transition:kind`、`transition:commit` | トランジションに `root` か `label` がないか、`run()` の引数が正しくありません。 |
| `gallery permission entry` | ギャラリーの ID は英小文字で始め、英小文字、数字、ハイフンだけを使います。 |
| `rewind host ports`、`view sync ports`、`archive session ports` など | その関数の必須項目がそろっていません。 |

セーブの操作はエラーを投げず、`{ status, code }` を返します。

| `code` | 対処 |
|---|---|
| `LIMIT_REACHED` | プラットフォームのセーブ枠がいっぱいです。プレイヤーに 1 つ削除してもらいます。 |
| `BUSY` | 返信を生成中か、前の操作がまだ終わっていません。少し待ってから押します。 |
| `RATE_LIMITED` | 操作が多すぎます。しばらくしてからやり直します。 |
| `INVALID_TARGET` | 開く、名前を変える、削除する前に `list()` を呼びます。 |

## 制限とよくある質問

**場所を変えたあと、画面が黒いままです。**
`cancelLater` は `(id) => clearTimeout(id)` と書きます。`clearTimeout` をそのまま渡すと、ブラウザーが実行を拒否します。

**同じ場所に昼と夜の画像があるのに、いつも同じものが出ます。**
時間帯なしの背景（例：`cafe`）があると、そちらが優先されます。`cafe@day` と `cafe@night` だけを登録してください。

**背景画像が見つからないとどうなりますか？**
今の背景のままになります。`fallbackFile` が使われるのは、最初の 1 枚から見つからないときだけです。

**プレイヤーが「視差効果を減らす」などの設定をしていると、切り替えは短くなりますか？**
`reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches` を自分で渡す必要があります。`createCoverTransition` のトランジションは自動で対応します。

**`createShardStore` はセーブキーをいくつ使いますか？**
標準では 6 個です。1 枚のカードで使えるのは 10 個までで、ほかのコンポーネントも使うので、先に数えておいてください。

**離れるときは何をしますか？**
`dispose()` があるオブジェクトは、すべて呼び出します。`createShardStore` と `createReadPosition` は、離れる前に `flush()` を呼びます。
