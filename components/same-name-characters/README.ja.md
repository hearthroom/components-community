# 同名キャラの区別

1枚のカードに同じ名前のキャラクターが二人いるとき、AIに正しいほうの設定を渡します。

ロアブックはキーワードで項目を読み込みます。二人とも「Ella」なら、呼んだとたんに両方の項目が読み込まれ、AIが外見や過去を混ぜてしまうことがあります。このコンポーネントは、同じ名前の項目にそれぞれ目印を付けます。プレイヤーの発言を送る前に、どちらのことかを判断して、その人の目印だけを添えます。名前が重ならない項目には触りません。

**使いどころ**：複数の作品や世界が登場するカード、同じ名前が別の人を指すカード。名前がすべて一人ずつなら必要ありません。

![Pipの母のEllaと言うと、Frost Courtのほうの項目だけが読み込まれる](media/cover.webp)

*Pipの母のEllaと言うと、Frost Courtのほうの項目だけが読み込まれる*

## インストール

```sh
hearthroom component add community/same-name-characters --dir my-game
hearthroom media manifest my-game
```

`hearthroom` コマンドがまだない場合は[インストール方法](https://cli.hearthroom.club/ja/)をご覧ください。ほかのコンポーネントは不要で、AIも呼び出しません。

## 最小の例

**1. カードのフォルダーに `cast-setup.mjs` を作り**、中ほどを自分のキャラクターに書き換えて `node cast-setup.mjs` を実行します。`lorebook.json` を書き換え、`assets/game/cast.mjs` を作ります。先に `lorebook.json` のバックアップを取ってください。項目を変えたら、もう一度実行します。

```js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const version = readdirSync(dir).filter((name) => name.startsWith('same-name-characters@')).at(-1);
const { bind, peopleOf, plainName } = await import(`${dir}${version}/dist/index.mjs`);

// Change only this part
const home = 'Star Harbor';   // the world the story takes place in
const worlds = [{ name: 'Star Harbor' }, { name: 'Frost Court', aka: ['the north'] }];   // aka: other names players may use
const worldOf = { 'Ella, captain': 'Star Harbor', 'Ella, queen': 'Frost Court' };   // entry name -> world
const rels = [{ world: 'Frost Court', a: 'Ella', rel: 'mother', b: 'Pip' }];   // Ella is Pip's mother

const book = JSON.parse(readFileSync('lorebook.json', 'utf8')), owner = {};
book.entries.forEach((entry, i) => { const world = worldOf[plainName(entry)]; if (world) owner[i] = world; });
const { lorebook, done, bad, long } = bind(book, owner, { lang: 'en' });
const people = peopleOf(book, owner).people.map(({ name, world, aka }) => ({ name, world, aka }));
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/cast.mjs', `export default ${JSON.stringify({ home, worlds, people, rels }, null, 2)};\n`);
console.log(`Changed ${done.length} entries. Left alone, please check:`, [...bad, ...long].map((i) => book.entries[i].name));
```

**2. プレイヤーの発言は自分のコードから送ります。** `attach` で注記を付けてから送信します。次が `assets/game/main.mjs` の全体です。起動に使う `rules.json` と `welcome.md` は[ターンの段階とクールダウン](../game-fsm/README.ja.md)の最小の例にあります。

```js
export async function start({ sdk, url, use }) {
  const { create, attach } = await use('same-name-characters');
  const { default: cast } = await import(url('game/cast.mjs'));
  const net = create({ ...cast, lang: 'en' });
  const here = [];      // who is in the scene; write a visitor as "Ella (Frost Court)"
  const history = [];   // the player's earlier lines

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="せりふ" style="min-height:44px;width:60%"> <button style="min-height:44px">送信</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const text = attach(net, { said, here, history: history.slice(-6) });
    try {
      await sdk.message.send(text);
      history.push(said);
      input.value = '';
      shown.textContent = text;   // for this demo only
    } catch (error) {
      shown.textContent = `送信できませんでした：${error.message}`;
    } finally {
      button.disabled = false;
    }
  };
}
```

**3. 素材一覧を更新してプレビューを開きます。** ローカルのプレビューではクレジットを使いません。実際の送信は普段のメッセージと同じ料金で、注記の数行が加わります。

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**表示されるもの**：「Where is Ella?」と打つと、注記はStar HarborのElla。「And Ella of Frost Court?」ならもう一人。続けて「Ella, come here」と打っても、直前に話していたFrost Courtのほうのままです。注記にはPipとの関係も書かれるので、Pipの項目も一緒に読み込まれます。

チャットにプレイヤーの発言が表示されるカードでは、`rules.json` の `rules` に次を加えます。プレイヤーには注記が見えなくなり、AIには届きます：

```json
{"name":"Hide character notes","find":"/\\n?\\(Interface · relations:(?:\\n- [^\\n]*)+\\)(?=\\n|$)/g","replace":"","enabled":true}
```

## 判断の順番

1. 発言に世界の名前がある（「Ella of Frost Court」）
2. 発言に出た別の人が、どちらかと関係している（「Pip's mother Ella」）
3. その場の人に家族のことを尋ねている（Pipがいるときの「あなたのお母さん」など、`rels` に書いた呼び方）
4. どちらか一人がその場にいる
5. 少し前の発言がどちらかの話だった（`history` を渡したとき）
6. 物語の舞台となる世界のほう
7. それでも分からない：誰の目印も付けず、その場の人に聞き返させるようAIに伝える

## API

| 関数 | 説明 |
|---|---|
| `create({ home, worlds, people, rels, lang })` | 一度作って使い回します。`lang` は注記の言語で、`zh-Hant`（既定）、`zh-Hans`、`en` です。 |
| `attach(net, { said, here, history })` | 発言に注記を付けて返します。発言に出た人やその場の人に `rels` の関係があれば、同名でなくても関係の行が付きます。同名も関係もなければそのまま返します。`here` はその場の人、`history` はプレイヤーの前の発言（古い順）です。 |
| `note(net, 同じ)` | 注記だけを返します。 |
| `strip(text)` | 注記を取り除き、プレイヤーが打った文に戻します。 |
| `bind(lorebook, owner, { lang })` | 変更したロアブックの写しを返します。`owner` は項目の番号から世界への対応です。`done`、`bad`、`long` で変更の有無が分かります。 |
| `groups(lorebook)` | 二つ以上の項目が共有しているキーワードを並べます。 |
| `peopleOf(lorebook, owner)` | 項目から `create` 用の `people` を作ります。 |
| `fired(lorebook, messages)` | キーワードの規則で読み込まれる項目を調べます。テスト用です。 |
| `plainName(entry)` | `bind` が変えた項目の、元の名前です。 |
| `parseRel(text)` | 中国語の文で書いた関係を読み取ります。 |
| `addRel(net, rel)`／`addRel(net, text, world)` | 1.1.0。プレイ中に新しい関係を 1 件追加し、次の発言から効きます。`rel` は `rels` の 1 件と同じ形で、窓（`from`／`to`／`prog`、判定はあなたの `active`）もそのまま持てます。`parseRel` が読める文も渡せて、その場合は第 3 引数に世界名を。同じ関係をもう一度宣言しても 2 件にはならず、抜けていた `call` だけ補います。`a`・`b`・`rel` が欠けると何も足さず `null` を返します。新しい名前は自動で辞書に入ります。 |

## 検証

同じ名前のキャラクターを10組作り、設定ごとに90場面をAIに書かせて、もう一人の武器・昔の仕事・外見が混ざった場面を数えました。

| 設定 | もう一人の特徴が混ざった場面 |
|---|---|
| 元のロアブック（両方の項目を読み込む） | 32%（90場面中29） |
| このコンポーネント（正しい項目だけを読み込む） | 0%（0） |
| このコンポーネント（もう一方の項目も会話にある） | 1%（1） |

どちらも元のロアブックより少なく、p = 0.008です。パソコン上の `qwen/qwen3-14b` で、繁体字中国語の場面を一つずつ書かせた結果です。プラットフォームのモデルは別のもので、長い会話も試していません。プラットフォームでは4通だけ送り、読み込まれる項目を確かめました。初めて名前を呼んだときは正しい項目だけが読み込まれ、agentモードではAIが自分で名前を調べて両方を読みました。

問題、すべての場面、計算方法、AIに検証させるためのプロンプトは [evidence](evidence/RESULTS.md) にあります。

## FAQ

**プラットフォームの入力欄から送った場合は？** 注記が付かないので、どちらの項目も読み込まれません。間違った人が出ることはありませんが、設定も届きません。発言は自分のコードから送ってください。

**もう一人の項目が先に読み込まれていたら？** 読み込まれた項目は会話に残り、このコンポーネントでは消せません。各項目の1行目に誰の項目かを書き、注記でも今の相手を伝えます。AIが自分で名前を調べるagentモードも同じです。

**すでに副キーワードを設定している項目は？** 上書きしません。`bind` は飛ばして `bad` に入れるので、どうするかはご自身で決めてください。

**どの言語で使えますか？** 名前は何語でも使えます。「Pipのお母さん」のような言い方は日本語、英語、中国語、韓国語で分かります。注記の文は中国語か英語です。

**セーブは必要ですか？** 不要です。何も覚えず、渡された `here` と `history` から毎回判断するので、巻き戻しても問題ありません。
