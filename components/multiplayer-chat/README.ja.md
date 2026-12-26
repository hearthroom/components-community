# オンラインマルチのチャット履歴

マルチプレイルームのチャット履歴を順序付け・重複排除して保持し、再接続時や途中参加時の未受信補完、未読区切り（`firstUnreadSeq`）、リード検証済みの代行メッセージ識別、さらにプラットフォーム準拠の URL トークン化を提供します。

メッセージ履歴の管理のみを行い、画面は描画しません。`snapshot().messages` から独自のチャット画面を描画してください。

**使う場面**: グループチャットや待合室チャットを持つマルチプレイカード（`multiplayer-seats` や `multiplayer-turns` なしで単体利用できます）。シングルプレイの変数同期には `community/chat-state-sync` を使ってください。

![マルチプレイルームのグループチャット画面：キャラクターと各プレイヤーの発言を順に並べ、個人ヒントや入力中の表示も確認できます](media/cover.webp)

*マルチプレイルームのグループチャット画面：キャラクターと各プレイヤーの発言を順に並べ、個人ヒントや入力中の表示も確認できます*

## インストール

```sh
hearthroom component add community/multiplayer-chat --dir my-game
hearthroom media manifest my-game
```

カードごとに一度 `rules.json`（`pageMode: "sandbox"` と `game-launch`）、`welcome.md`（`⟦hearthroom-game-launch⟧`）、`assets/game/main.mjs` を接続します。導入手順は[インストールガイド](https://cli.hearthroom.club/guides/install/)を参照してください。

## 最小例

```js
export async function start({ sdk, use }) {
  const { createRoomChat, tokenizePlainTextLinks } = await use('multiplayer-chat');

  const chat = createRoomChat({ sdk, persist: false });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  chat.subscribe((snap) => {
    root.textContent = snap.messages
      .map((m) => `#${m.seq} ${m.speaker}: ${m.text}`)
      .join('\n');
  });

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await chat.send('こんばんは！');
    console.log(tokenizePlainTextLinks('https://sukisuki.ai/guide', ['sukisuki.ai']));
  }
}
```

## API

### `createRoomChat(options)`

| オプション | 既定値 | 説明 |
|---|---|---|
| `sdk` | 必須 | サンドボックス SDK（`protocol >= 2`、`capabilities().rooms === true`）。 |
| `namespace` | `'chat'` | 名前空間（`DEFAULT_NAMESPACE`）。 |
| `persist` | `true` | ルーム内では個人セーブ保護のため `sdk.save` への書き込みが封鎖されるため `false` を指定してください。 |
| `maxMessages` | `500` | メモリ上の保持上限。 |
| `isBlocked` / `filter` | — | ブロック判定・任意のフィルタ。 |

### 主なエクスポートとメソッド

| 名称 | 説明 |
|---|---|
| `snapshot()` | `{ roomCode, selfId, messages[], lastSeq, readSeq, unreadCount, firstUnreadSeq, roomEnded }`。 |
| `send(text, opts?)` | `sdk.room.send({ text })` 経由で送信し、モデレーション・通報・ブロックを適用します。 |
| `sendAsLead(text, opts?)` | リード専用のシステム／代行発言（サーバーの `m.lead === true` で検証、`aiTakeover: true` 時は `reportableHuman: false`）。 |
| `catchUp()` / `markRead(seq?)` | 再接続時の補完と未読区切り解除。 |
| `tokenizePlainTextLinks(text, ownHosts?)` / `extractUrlSpans(text, ownHosts?)` | プラットフォームのルーム文字ルールと同じ境界で URL を切分けます。 |
| `subscribe(fn)` / `destroy()` | 購読と破棄。 |

## エラー処理

| コード | 原因と対処 |
|---|---|
| `NOT_IN_ROOM` | 入室前またはルーム終了後。 |
| `NOT_ALLOWED` | 非リードが `sendAsLead()` を呼び出しました。 |
| `RATE_LIMITED` / `CONTENT_BLOCKED` | レート制限またはモデレーション拒否。入力欄の下書きを保持して再編集・再送を促してください。 |

## 制限とよくある質問

**`to: 'lead'` の非公開アクションがチャットに混ざることはありますか？**
ありません。リード端末でも `to === 'lead'` のゲーム操作や他コンポーネントの内部データ（`data.$part`）はチャット履歴に入りません。

**ルーム内から `sdk.save` に履歴を保存できますか？**
できません。入室済みページでは個人のシングルプレイセーブにルーム内容が混ざらないよう `sdk.save` への書き込みが止められます。`persist: false` を渡してください。

**普通にオンラインでチャットしているとき `firstUnreadSeq` が `null` なのはなぜですか？**
再接続や途中参加で未受信分を補完したときにだけ最初の未読を指し、画面に未読区切り線を出せるようにしています。`markRead()` を呼ぶとクリアされます。
