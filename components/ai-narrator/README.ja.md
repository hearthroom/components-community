# AI ライブ実況・ナレーター

このコンポーネント（`community/ai-narrator`）は `official/game-core` のイベントを監視し、クリティカル、逆転、連勝、決着後の戦報といった名場面だけを拾ってライブ実況をストリーミング表示します。重要度しきい値、クールダウン、ターン間隔、1 局あたりの回数制限を内蔵し、連発による消費を防ぎます。カードツールを登録しない純粋なナレーション用コンテキスト（テキスト出力専用の独立 AI チャンネル）で動くため軽量モデルにも対応でき、`game.state` や `ctx.rng` を一切変更しません。

配信中ステータスとミュート切り替え、チャット画面のテーマ変数に追従する 5 言語対応の軽量字幕バー（`mountNarratorBar`）も同梱しています。

**使いどころ**：ゲームルールや状態を変えずに、実況コメントや名場面へのツッコミ、決着後の戦報で演出を盛り上げたいときに向いています。AI 思考中やクールダウン表示などシステム状態のバナーには `community/game-turn-ux`、ゲーム状態を更新する AI 判定や採点には `community/ai-judge` や `official/game-core` のステップを選んでください。

![community/ai-narrator による宇宙港税関デモの実況バーとスロットリング表示](media/live-commentary.webp)

*`community/ai-narrator` による宇宙港税関デモの実況バーとスロットリング表示*

## インストール

```sh
hearthroom component add community/ai-narrator --dir my-game
hearthroom media manifest my-game
```

インストール時に `official/game-core` も自動で入ります。2 行目のあと、素材マニフェストで `dist/index.mjs` に短いキー名（例：`ai-narrator`）を付けておくと、将来のアップデートでコードを書き換えずに済みます。

## 最小サンプル

```js
const { createAiNarrator, mountNarratorBar } = await import(url('ai-narrator'));

const narrator = createAiNarrator({
  game,
  context: 'arena_caster', // 純粋なナレーション用コンテキスト（ツール不要）
  project: (state) => ({ hp: state.hp, bossHp: state.bossHp, combo: state.combo }),
  scoreEvent: (ev) => (ev.type === 'boss:crit' ? 90 : ev.type === 'match:end' ? 100 : 10),
  threshold: 60,
  cooldownMs: 12000,
  cooldownTurns: 2,
  maxCallsPerMatch: 12,
  localFallback: (ev) => (ev.type === 'boss:crit' ? '強烈な一撃！' : null),
  onLine: (line) => bar.setLine(line),
});

const bar = mountNarratorBar({ container: subtitleEl, narrator, speaker: '実況', locale: 'ja' });

// 決着時に手動で戦報を流す:
// await narrator.trigger('match_end', { winner: 'player' });

// 画面を離れるときに解放:
// narrator.destroy();
// bar.destroy();
```

実況用コンテキスト `contexts/arena_caster.json` には `"voice": "narrative"` を指定し、`"tools"` は付けません。

```json
{
  "id": "arena_caster",
  "name": "アリーナ実況",
  "preset": "contexts/arena_caster.preset.json",
  "history": "none",
  "assembly": "platform",
  "playerLore": "deny",
  "playerPersona": "omit",
  "voice": "narrative",
  "stream": true
}
```

`url(key)` はカードの素材マニフェストから URL を取得する関数、`game` は `official/game-core` の `createGame` が返すインスタンスです。

## API

### `createAiNarrator(options)`

重要度フィルタとスロットリングを備えた AI 実況を `official/game-core` インスタンスに接続します。

| パラメータ | 必須 | 説明 |
|---|---|---|
| `game` | はい | `official/game-core` で作成したゲームインスタンス（`on()` と `ai.narrate()` が必要） |
| `context` | はい | `contexts/` で宣言した実況用コンテキスト ID |
| `project(state, events)` | はい | モデルへ渡す公開戦況だけを返すホワイトリスト関数。非公開・秘密キーを拒否します |
| `scoreEvent(event, state)` | はい | 各イベントの重要度（`0`–`100`）を返す関数。`threshold` 未満は無視します |
| `threshold` | いいえ | 実況を発火させる最低重要度（既定 `60`） |
| `cooldownMs` | いいえ | 自動実況の最短間隔ミリ秒（既定 `12000`） |
| `cooldownTurns` | いいえ | 自動実況の最小ターン間隔。リアルタイム制はコマンド回数で計測（既定 `2`） |
| `maxCallsPerMatch` | いいえ | 1 局あたりの AI 実況上限回数。超過後は `localFallback` へ切り替え（既定 `12`） |
| `overlapPolicy` | いいえ | `'drop'`（既定）は配信中の新規イベントを無視、`'abortPrevious'` は前の配信を中断して最新場面へ切り替え |
| `localFallback(event, state, reason)` | いいえ | オフ時・上限到達・ビジー・上流エラー時に返すローカル短文 |
| `onLine(line)` | いいえ | ストリーミング途中・完了・フォールバック時に `{ text, streaming, source, reason, eventType }` を受け取ります |
| `enabled` | いいえ | 初期状態で AI 実況を有効にするか（既定 `true`） |
| `maxLineChars` | いいえ | 1 行の最大プレーンテキスト文字数（既定 `360`、範囲 `20`–`2000`） |
| `now()` | いいえ | ミリ秒を返すカスタム時計関数（既定 `Date.now`） |

### 戻り値のメンバー

| メンバー | 説明 |
|---|---|
| `trigger(reason, extraVars?, triggerOpts?)` | 実況を手動実行します（決着戦報など）。既定は `bypassCooldown: true`・`bypassQuota: false`、戻り値は `{ spoke, source, text, skippedReason? }` |
| `setEnabled(next)` | AI 実況のオン／オフを切り替え、オフ時は進行中の配信を中断します |
| `enabled` | 現在の有効状態（真偽値） |
| `resetMatchQuota()` | 新しい局の開始時に呼び出し回数・クールダウン・スキップ統計を初期化します |
| `abort()` | この実況自身の `AbortSignal` のみを中断して待機キューを空にします。`game.turn.cancel()` は一切呼びません |
| `getStats()` | `{ callsUsed, maxCallsPerMatch, remainingCalls, enabled, inFlight, lastCallAt, lastCallTurn, droppedCount, localFallbackCount }` を返します |
| `destroy()` | すべてのリスナーを解除し、待機中・進行中の実況を終了します |

### `mountNarratorBar(options)`

`container` 内に `textContent` のみで描画する字幕バーをマウントし、重複しない `<style>`（`#hr-comp-ai-narrator-css`）を自動挿入します。

| オプション | 必須 | 説明 |
|---|---|---|
| `container` | はい | 字幕バーを配置する DOM コンテナ要素 |
| `narrator` | いいえ | オン／オフボタンと連動させるナレーターインスタンス |
| `speaker` | いいえ | 話者バッジの表示名（省略時は言語ごとの既定ラベル） |
| `locale` | いいえ | 表示言語（`'zh-Hant'`、`'zh-Hans'`、`'en'`、`'ja'`、`'ko'`；既定 `'zh-Hant'`） |
| `copy` | いいえ | `{ speaker, live, mute, unmute, mutedHint }` の文言上書き |
| `onToggle(enabled)` | いいえ | プレイヤーが実況オン／オフを切り替えたあとのコールバック |

戻り値は `element`、`setLine(line)`、`setEnabled(next)`、`clear()`、`destroy()` を持ちます。

### 補助関数と定数

`assertNarratorConfigSafe(config)` はコンテキスト ID の妥当性、`tool` 未指定、スロットリング上限を検証します。ほかに `DEFAULT_NARRATOR_OPTIONS`、`DEFAULT_NARRATOR_VOICE`（`'narrative'`）、`FORBIDDEN_NARRATOR_KEYS`、`RESERVED_NARRATOR_VAR_KEYS` をエクスポートします。

## よくある質問

**実況ストリーミング中にプレイヤー操作や AI ターンが止まったり中断されたりしませんか？**
`official/game-core` `^1.0.6` と組み合わせると、`game.ai.narrate` は `game.dispatch()` や `game.turn.run()` をブロックしません。`narrator.abort()` はこの実況自身の `AbortSignal` のみを中断し `game.turn.cancel()` を呼ばないため、ミュートや上書きでプレイヤーターンを止めることはありません。（旧 `1.0.4`/`1.0.5` では排他ロックとなるため `1.0.6` への更新を推奨します。）

**配信の途中でやり直し、ロード、会話切り替えが起きたらどうなりますか？**
`route:invalidate`、`dispose`、`state:change`（`reason: 'restore'`）を受けると待機キューとタイマーを同期的に破棄し、進行中の配信を中断します。中断や会話切替によるエラーは静かに破棄され、前の局の `localFallback` は表示されません。

**連打や長い試合で呼び出しが増えすぎるのをどう防ぎますか？**
自動実況は `scoreEvent >= threshold`、`cooldownMs`、`cooldownTurns`、`maxCallsPerMatch` を順に判定し、同一 tick の連続イベントは最高スコアの 1 件に統合します。プレイヤーも `setEnabled(false)` でいつでもオフにできます。

**ゲーム状態やリプレイに影響したり、非公開のカード設定が漏れたりしませんか？**
しません。`game.dispatch()` の呼び出し、`game.state` の変更、`ctx.rng` の消費は一切行いません。`project` と `extraVars` はロアブック・プリセット・正規表現・真相などの禁止キーを検査して拒否し、字幕バーも `textContent` のみで描画します。

**`"tools"` を付けずに `"voice": "narrative"` を指定する理由と精算方法は？**
実況はテキスト出力だけで完結するため、ツールを外すことで軽量モデルでも安定して動きます。呼び出しはすべて `official/game-core`（`game.ai.narrate`）経由でカードの既定モデル順に従い、プラットフォームが実際の利用量に応じて精算します（実績はホストの履歴ドロワーに表示されます）。
