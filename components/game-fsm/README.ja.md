# ターン進行・クールダウン状態機械

このコンポーネント（`community/game-fsm`）は、ゲームのフェーズ遷移と許可コマンドを定義する有限状態機械（FSM）と、決定論的なターン制クールダウンタイマーを提供します。状態はすべて `game.state` 内の純粋な JSON として保持しクロージャ状態を持たないため、AI の行動中や決着後の誤操作を防ぎつつ、セーブ・リプレイハッシュと 100% 整合します。

**使いどころ**：ドロー・プレイヤー行動・敵反撃・決着のような明確なフェーズや条件分岐、スキルクールダウン・バフ継続ターンを `game.state` で管理したいゲームカード向けです。タイトル・一時停止・結果・読込画面は `community/game-flow-shell`、決定論的な乱数や山札処理は `community/game-rng-kit`、ミリ秒単位のヒットストップや画面揺れは `community/game-juice` を使います。

![community/game-fsm のフェーズ遷移とクールダウン構造図](media/cover.webp)

*`community/game-fsm` のフェーズ遷移とクールダウン構造図*

## インストール

```sh
hearthroom component add community/game-fsm --dir my-game
hearthroom media manifest my-game
```

ファイルは `assets/components/community/game-fsm@<バージョン>/` に配置されます。素材マニフェストで `dist/index.mjs` に短いキー名（例：`game-fsm`）を付けておくと、将来のアップデートでコードを書き換えずに済みます。

## 最小サンプル

```js
const { defineFsm, createTimers, setTimer, isTimerReady, tickTimers } = await import(url('game-fsm'));

const combatFsm = defineFsm({
  initial: 'player',
  states: {
    player: {
      allowedCommands: ['fireball', 'end_turn'],
      on: {
        CAST: [
          { target: 'victory', guard: (state) => state.enemyHp <= 0 },
          { target: 'player' },
        ],
        END_TURN: 'enemy',
      },
    },
    enemy: {
      allowedCommands: ['enemy_act'],
      on: {
        RESOLVED: [
          { target: 'defeat', guard: (state) => state.hp <= 0 },
          { target: 'player' },
        ],
      },
    },
    victory: {},
    defeat: {},
  },
});

const gameDef = {
  id: 'harbor-duel',
  saveVersion: 1,
  initial: () => ({ phase: combatFsm.initial, hp: 20, enemyHp: 18, timers: createTimers() }),
  commands: {
    fireball: {
      schema: { type: 'null' },
      validate: (state) =>
        combatFsm.validateCommand(state.phase, 'fireball') ||
        (!isTimerReady(state.timers, 'fireball') ? 'ファイアボールはクールダウン中です' : null),
      apply(draft) {
        draft.enemyHp = Math.max(0, draft.enemyHp - 9);
        setTimer(draft.timers, 'fireball', 3);
        draft.phase = combatFsm.transition(draft.phase, 'CAST', draft);
        return [{ type: 'combat:fireball', phase: draft.phase }];
      },
    },
    end_turn: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'end_turn'),
      apply(draft) {
        draft.phase = combatFsm.transition(draft.phase, 'END_TURN', draft);
        return [{ type: 'phase:enemy' }];
      },
    },
    enemy_act: {
      schema: { type: 'null' },
      validate: (state) => combatFsm.validateCommand(state.phase, 'enemy_act'),
      apply(draft) {
        draft.hp = Math.max(0, draft.hp - 5);
        const expired = tickTimers(draft.timers);
        draft.phase = combatFsm.transition(draft.phase, 'RESOLVED', draft);
        return [{ type: 'combat:enemy', expired, phase: draft.phase }];
      },
    },
  },
};
```

`url(key)` はカードの素材マニフェストから URL を取得する関数、`gameDef` は `official/game-core` の `createGame` へそのまま渡せます。

## API

### `defineFsm(definition)`

起動時にすべてのフェーズ・遷移先・条件関数（`guard`）を検証し、予約キーを拒否した上でステートレスな凍結 FSM 定義を返します。各フェーズには `allowedCommands`（`'*'` ワイルドカード対応）と `on` 遷移表（文字列、`{ target, guard }`、または最初に条件を満たす分岐を選ぶ配列）を指定できます。

### FSM オブジェクトのメンバー

| メソッド／プロパティ | 説明 |
|---|---|
| `initial`、`phases` | 初期フェーズ名と宣言済みフェーズの凍結配列 |
| `hasPhase(phase)` | `phase` が定義されているかを判定します |
| `can(phase, event, state?)` | `phase` で `event` を起こしたときに条件を満たす遷移があるかを返します |
| `transition(phase, event, state?)` | 次のフェーズ名を返します。未定義フェーズ・無効イベント・条件不一致は例外を送出します |
| `allowsCommand(phase, cmd)` | `phase` で `cmd` が許可されているかを返します（UI ボタンの無効化判定に便利） |
| `allowedCommands(phase)` | 許可コマンド配列の新しいコピーを返します |
| `validateCommand(phase, cmd)` | 許可なら `null`、不許可ならエラー文を返し、`game-core` の `command.validate` へ直結できます |
| `availableEvents(phase, state?)` | 現在の `state` で発火可能なイベント一覧を返します |
| `isTerminal(phase)` | 遷移先を持たない終了フェーズ（勝利・敗北など）なら `true` を返します |

### ターン制クールダウンタイマー関数

| 関数 | 説明 |
|---|---|
| `createTimers(initial?)` | 0 を除いた純粋 JSON タイマー表（`Record<string, number>`）を作成します |
| `setTimer(timers, key, turns)` | 正の整数ターンを設定します。`0` を渡すとキーを削除します |
| `getTimer(timers, key)` | 残りターン数を返します（未設定・終了済みは `0`） |
| `isTimerReady(timers, key)` | 残りターンが `0` なら `true` を返します |
| `clearTimer(timers, key)` | 指定キーを即座に削除し、存在していれば `true` を返します |
| `tickTimers(timers, delta = 1)` | 全タイマーを `delta` ターン減算し、0 になったキーを削除して辞書順の決定論的配列で返します |

## よくある質問

**FSM オブジェクト自身が `currentPhase` を持たないのはなぜですか？**
`official/game-core` は `game.state` 全体を保存しリプレイハッシュを検証します。`phase` と `timers` を `game.state` に置き FSM を無状態に保つことで、ロードや巻き戻し後も状態がずれません。

**`guard` の中で `Math.random()` を呼んだり `state` を書き換えてもいいですか？**
避けてください。`guard` は `state` を読むだけの純粋関数にし、乱数（`ctx.rng`）や状態変更はすべて `game-core` コマンドの `apply` にまとめてください。

**`tickTimers` が 0 になったキーを消して辞書順で返す理由は？**
0 を削除すると未設定時とセーブ構造が完全一致して容量も抑えられ、辞書順で返すことで環境を問わず同一のイベント順になります。

**300 ミリ秒の攻撃硬直や画面シェイクのタイマーにも使えますか？**
向きません。このコンポーネントは離散的なターン数専用です。フレーム単位の演出やヒットストップには `community/game-juice` を使ってください。
