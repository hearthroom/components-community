# ランダム・ロアブック

シーンに「誰に出会うかもしれない」プールを持たせ、物語がそこに到達したら抽選。引き当てたキャラクターのロアブック項目だけが読み込まれます。

ロアブックはキーワードで項目を読み込みます。「夜市で誰かに偶然出会う」を作るとき、普通は人名をキーワードにしますが——それではプレイヤーが名前を口にするまで誰も現れず、しかも仕組みに詳しいプレイヤーが名前を片っ端から打てば、まだ出会っていない項目まで全部釣り出されてしまいます。このコンポーネントはプールの項目の鍵を、このカード専用のコードに差し替えます。誰が現れるかは重みとカードの状態が決め、コードは抽選の瞬間にだけメッセージへ添付されます。名前はもう鍵ではないので、釣りは空振りに終わります。

**使いどころ**：ランダム遭遇（今夜の夜市で誰に会うか）、ランダムイベント（この部屋は宝箱か魔物か）、物語の分岐（雨の夜、書店に入ってくるのは誰か）。登場人物が固定で、ネタバレの心配がないカードには不要です。

![夜市プールがアマを引き、彼女の項目だけが読み込まれる。名前を全部打っても何も釣れない](media/cover.webp)

*夜市プールがアマを引き、彼女の項目だけが読み込まれる。名前を全部打っても何も釣れない*

## インストール

```sh
hearthroom component add community/random-lorebook --dir my-game
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

`hearthroom` コマンドがまだない場合は[インストールガイド](https://cli.hearthroom.club/ja/)へ。このコンポーネント自体は他のコンポーネントを必要とせず、AI も呼び出しません。2 行目の `chat-state-sync` は最小サンプルがセーブに使うものです。自前のセーブ機構があるなら不要です。

## 最小サンプル

**1. カードフォルダに `pool-setup.mjs` を追加**し、真ん中のセクションを自分のプールに差し替えて `node pool-setup.mjs` を実行します。`lorebook.json` を書き換え（プール項目の鍵をコードに差し替え）、`assets/game/pools.mjs`（後でコードが一致するよう、このカードのソルト入り）を生成します。先に `lorebook.json` をバックアップしてください。プールや項目を変えたら、もう一度実行するだけです。

```js
import { readFileSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const { readdirSync } = await import('node:fs');
const version = readdirSync(dir).filter((name) => name.startsWith('random-lorebook@')).at(-1);
const { create, bind } = await import(`${dir}${version}/dist/index.mjs`);

// 変えるのはこのセクションだけ
const salt = '自分だけのランダム文字列に置き換え、以後変えないこと';
const pools = [
  { name: '夜市', mode: 'redraw', items: [
    { entry: 'アマ', base: 40, mods: [{ when: { stat: '好感.アマ', gte: 50 }, add: 20 }] },
    { entry: '老錨', base: 25, mods: [{ when: { prog: { メイン: { act: 3 } } }, mul: 0 }] },
    { entry: null, base: 35 }] },                                  // entry: null＝誰にも会わない
  { name: '雨夜の書店', mode: 'lock', line: 'メイン', items: [
    { entry: '常連', base: 60 }, { entry: '見知らぬ客', base: 30 }, { entry: null, base: 10 }] }];

const P = create({ salt, pools });
const book = JSON.parse(readFileSync('lorebook.json', 'utf8'));
const { lorebook, done, bad, missing } = bind(book, P);
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/pools.mjs', `export default ${JSON.stringify({ salt, pools }, null, 2)};\n`);
console.log(`${done.length} 件を書き換え。常駐は隠せない（自分で修正）：`, bad, 'プールにあるが項目がない名前：', missing);
```

**2. 抽選とプレイヤーの発言送信は自分のコードで。** シーン開始時に `draw` を一度呼び、`lock` プールのコードは `attach` が持ち回ります。以下は `assets/game/main.mjs` の全文です。起動に必要な `rules.json` と `welcome.md` は[ターン段階とクールダウン](../game-fsm/README.ja.md)の最小サンプルを参照してください。

```js
export async function start({ sdk, url, use }) {
  const { create, draw, attach } = await use('random-lorebook');
  const { createChatStateSync } = await use('chat-state-sync');   // セーブ用（自前のセーブ機構に差し替え可）
  const { default: def } = await import(url('game/pools.mjs'));
  const P = create(def);
  const sync = createChatStateSync({ sdk, schema: { rl: { owner: 'code', initial: '' } } });
  const prog = { メイン: { act: 1 } };   // 自分の進行度につなぐ

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><button style="min-height:44px" disabled>夜市を歩く</button></p><pre style="white-space:pre-wrap"></pre>';
  const [go, shown] = root.querySelectorAll('button, pre');

  go.onclick = async () => {
    go.disabled = true;
    // game は三つとも保存：S（抽選結果と天井）、turn（ターン数）、run（このプレイスルーの乱数値。シードに入れないと全プレイヤーが同じ遭遇順になります）。
    // クリックのたびにセーブから読み直す：プレイヤーが巻き戻した直後に、メモリに残った新しい結果を保存し直さないためです。
    const saved = sync.getState().rl;
    const game = saved ? JSON.parse(saved) : { S: {}, turn: 0, run: Math.random().toString(36).slice(2, 10) };
    game.turn += 1;
    const r = draw(P, game.S, { pool: '夜市', prog, turn: game.turn, seed: `${game.run}:夜市:${game.turn}` });
    game.S = r.S;
    sync.applyCodePatch({ rl: JSON.stringify(game) });   // チャットと一緒に保存。巻き戻せば抽選結果も戻る
    const said = attach(P, game.S, { said: '夜市をぶらついている', prog }) + (r.code ? `\n${r.code}` : '');
    try {
      await sdk.message.send(said);
      shown.textContent = r.hit ? `出会った：${r.hit}` : '今回は誰にも会わなかった';
    } catch (error) {
      shown.textContent = `送信できず：${error.message}`;
    } finally {
      go.disabled = false;
    }
  };

  await sync.start();
  go.disabled = false;   // セーブの読み込みが終わるまでボタンは開かないので、早押しで何かを失うことはありません
}
```

**3. メディアマニフェストを更新してプレビューを開く。** ローカルプレビューはクレジットを消費しません。本番送信は通常のメッセージと同じ課金で、添付コードは十数文字だけです。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**見えるもの**：「夜市を歩く」を押すと、およそ 40% でアマ、25% で老錨、35% で空振り。引いた相手の項目が AI に渡り、偶然の出会いが演じられます。空振りならただの夜。プレイヤーが入力欄に「アマ」「老錨」と打っても項目は読み込まれません——名前はもう鍵ではないからです。

チャットにはプレイヤーのメッセージが表示されるので、`rules.json` の `rules` にこの一行を足せば、コードはプレイヤーに見えず、AI には届きます。

```json
{"name":"Hide encounter codes","find":"/\\n?〔遇·[a-z0-9]+〕/g","replace":"","enabled":true}
```

## 三種類のプール

| mode | 用途 | 抽選後 |
|---|---|---|
| `redraw` | ランダム遭遇 | `draw` のたびに引き直し。空振りは天井カウントに積まれる |
| `once` | ランダムイベント | 最初の一回で確定（空部屋も確定）。以後の `draw` は常に同じ結果 |
| `lock` | 物語の分岐 | `line` のラインの `act` が変わるまでロック。同じ幕の間は `attach` がコードを持ち回る。ロックしないと次の行で別の分岐を引いて、AI が矛盾する |

## 重みの計算

各項目の実効重み＝`base` に各 `mods` の修正を**書いた順に一つずつ**適用（同じ修正の中では乗算→加算）、下限 0。0 はその回は引けないという意味です。プールから外すなら、ゼロにする修正（`mul: 0`）を**最後**に置いてください。その後ろに `add` があると戻ってしまいます。天井はまだ引ける項目にしか乗りません。修正の結果が 0 の項目は、天井がいくら積もっても 0 のままです。修正はコードではなくデータなので、検査もでき、作者向けに一覧表にもできます。

```js
{ entry: 'アマ', base: 40, mods: [
  { when: { stat: '好感.アマ', gte: 50 }, add: 20 },   // 仲良くなると向こうから会いに来る
  { when: { turn: { gte: 30 } }, add: 10 },            // 長く遊んでいる
  { when: { prog: { メイン: { act: 3 } } }, mul: 0 }    // 第三幕後は町を去る
]}
```

`when` は三つを見ます：`stat`（カード状態の数値。ドット区切りパス、`gte`／`lte`／`eq`）、`prog`（進行度。書いたラインの `act` に達していれば成立）、`turn`（ターン数）。天井はプール側に書きます：`pity: { after: 3, add: 100, to: ['まれな客'] }`＝3 連続空振りの後、空振りごとに「まれな客」へ 100 を加算、引けたらリセット。

## 分解できない理由

`bind` はプール項目をこう書き換えます：鍵はコード一つだけ（ソルト＋名前のハッシュ、カードごとに異なる）、セマンティック・リコールはオフ、スキャン深度は 1。その結果——

- **名前を打つ**：名前は鍵ではないので、何も読み込まれない。
- **言い換えて聞く**（「夜市の麺売りのおかみは誰？」）：セマンティック・リコールはオフなので読み込まれない。実機で検証済み——オフにしていない項目は、この種の質問で本当に引き込まれます。
- **見たコードを打ち直す**：すでに出会ったその一件が再読み込みされるだけ。出会っていない項目のコードは、そもそも見たことがない。

## API

| 関数 | 説明 |
|---|---|
| `create({ salt, pools })` | 一度作って使い回す。`salt` がカードのコードを決める。保存必須——setup とプレイで同じものを使うこと。 |
| `draw(P, S, { pool, stat, prog, turn, seed })` | 一回抽選。`{ hit, code, S, held }` を返す：`hit` は誰を引いたか（`null`＝空振り）、`code` は添付するコード、`S` は新しい状態（保存する）、`held`＝引き直しなし、ロック済みの結果。`seed` を渡せば同じシードは同じ結果。 |
| `attach(P, S, { said, prog })` | プレイヤーの発言に、この幕で有効な `lock` プールのコードを添付して返す。`redraw`／`once` のコードは `draw` がその場で返すので、そのターンに自分で添付する。 |
| `strip(text)` | コードを取り除き、プレイヤーの入力を復元する。 |
| `bind(lorebook, P)` | 書き換え済みロアブックを返す。元は変更しない。`done` 書き換えた項目、`bad` 隠せない常駐項目、`missing` プールにあるが項目がない名前。 |
| `weightOf(item, ctx, pity)` | 一項目の実効重みを計算。テストや作者向け一覧表に。 |
| `reached(prog, want)` | `when.prog` が使う到達式の進行度判定。自分で判定したいときに。 |

## 実測

最小のプローブカードで三点を実機検証（各項目に合言葉を埋め、AI が引用できれば項目はモデルに届いている）：

| 検証項目 | 方法 | 結果 |
|---|---|---|
| 名前では釣れない | 五人の名前を全部並べた一文 | 書き換えた四項目はすべて遮断。通常キーワードの対照項目は読み込まれた（仕組みは生きている） |
| セマンティック・リコールのオフが効く | 「夜市の麺売りのおかみは誰？」（項目本文とほぼ同文） | 遮断。モデルは「文脈にその人物はいない」と回答 |
| コードは無傷で届き、その項目だけ読み込む | 引いた相手のコード付きメッセージ | その一件だけ読み込み。プラットフォームはコードを書き換えなかった |

対照項目は裏側も証明しました：セマンティック・リコールをオフにしていない項目は、言い換えの質問で本当に引き込まれます——オフは用心ではなく必須です。エンジン側では、シード付き 10,000 回抽選の分布誤差は ±2% 以内、天井により 1,000 ラウンド中の最長連続空振りは 63 回から 7 回に短縮。詳細と生ログは [evidence](evidence/RESULTS.md) に。

## FAQ

**プレイヤーがプラットフォームの入力欄を直接使っても効きますか？** 抽選とコード添付はあなたのコードが行うので、あなたの UI から送信してください。プレイヤー自身の入力ではプール項目は発火しません——それこそが分解対策です。

**プレイヤーにコードが見えたら？** 上の `rules` で隠せます。見えたとしても、打ち直しで再読み込みされるのはすでに出会った項目だけで、新しい情報は漏れません。

**どこまで守れますか？** 守るのはチャットでの名前打ちと言い換えです。`pools.mjs` はカードのアセットと一緒に配布され、ソルトと全員の名前が入っているので、アセットファイルを読める人はコードを割り出せます。ネタバレ防止であって、暗号化ではありません。

**抽選結果は保存が必要？** 必要です。`draw` が返す `S` をカードの状態と一緒に保存し、巻き戻しにも追随させてください。コンポーネント自体は何も記憶しません。

**プールの人物が物語中で死んだら？** 進行度を条件に `mul: 0` の修正で消せます。`community/chronicle-lookup` のタイムラインと組み合わせると、なおなめらかです。

**「誰にも会わない」にも確率を割くべき？** 推奨します（`entry: null`）。毎回必ず誰かに会うとすぐ有難みが消えます。空振りがあるから出会いが効き、天井が空振りの長引きを防ぎます。

**使える言語は？** 名前もプール名も任意の言語で構いません。コードは英数字＋「〔遇·〕」枠で、どの言語のキーワード照合でも通ります。
