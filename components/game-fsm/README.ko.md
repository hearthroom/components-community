# 턴 단계와 쿨타임

게임이 지금 어느 단계인지, 이 단계에서 무엇을 할 수 있는지, 스킬을 몇 턴 더 기다려야 하는지 관리해요. 어떤 단계가 있고 어떻게 넘어가는지 먼저 적어 두면, 나오면 안 되는 행동을 막아줘요.

판단만 맡고 화면을 그리지 않으며, 현재 단계를 대신 기억하지도 않아요. 단계와 쿨타임은 게임 상태에 두고 함께 저장해요.

**언제 쓰나요**: ‘카드 뽑기, 행동, 적 턴’처럼 흐름이 정해진 턴제 게임이나, 한 번 쓴 스킬을 몇 턴 기다리게 하는 게임에 알맞아요. 화면이 하나뿐이고 언제든 아무거나 누를 수 있는 작은 게임에는 필요 없어요. 쿨타임은 턴 단위로 계산해요. 초 단위 카운트다운은 직접 시간을 재세요.

![game-fsm 컴포넌트로 제어하는 턴 단계: 지금 쓸 수 있는 행동만 켜지고, 강타는 아직 쿨타임이에요](media/cover.webp)

*game-fsm 컴포넌트로 제어하는 턴 단계: 지금 쓸 수 있는 행동만 켜지고, 강타는 아직 쿨타임이에요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/game-fsm --dir my-game
hearthroom media manifest my-game
```

그다음 파일 세 개를 설정하세요. 카드마다 한 번만 하면 되고, 다른 컴포넌트를 추가할 때 다시 할 필요는 없어요.

1. `rules.json`: 파일이 없으면 최소 예제의 내용을 그대로 쓰세요. 이미 있으면 `game-launch` 규칙을 `rules`에 추가하고 `pageMode`를 `sandbox`로 바꾸세요. 원래 `classic`이었다면 바꾼 뒤 기존 스타일을 확인하세요.
2. `welcome.md`: `⟦hearthroom-game-launch⟧` 한 줄을 추가하세요. 플레이어에게는 보이지 않아요. 대체 도입부가 있으면 각각 추가하세요.
3. `assets/game/main.mjs`: 여러분의 코드를 넣으세요. 작성 방법은 최소 예제와 같아요. 예제에 `contexts/` 파일이나 `card.json`의 도구가 있으면 함께 넣으세요.

파일을 모두 넣었으면 에셋 목록을 갱신하고 미리보기를 여세요. `assets/` 안의 파일을 추가하거나 바꾸거나 삭제했을 때도 다시 해야 해요.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`Cannot read properties of undefined (reading 'url')` 오류가 나오면 에셋 목록을 아직 갱신하지 않은 거예요. 도입부에 `⟦hearthroom-game-launch⟧` 문구가 보이면 `rules.json`에 `game-launch` 규칙이 있는지 먼저 확인하고 에셋 목록을 갱신하세요. 기존 카드는 `hearthroom card check`로 검사하세요. `game check`는 `game init`으로 만든 카드에만 써요.

아직 `hearthroom` 명령이 없다면 [설치 안내](https://cli.hearthroom.club/ko/)를 보세요.

## 최소 예제

빈 폴더에서 시작해 내 컴퓨터의 미리보기에서 실행하는 것까지 네 단계로 진행해요. 포인트는 쓰지 않아요.

**1. 새 카드를 만들고 컴포넌트를 설치하세요.**

```sh
hearthroom game init my-game --engine dom --language ko
hearthroom component add community/game-fsm --dir my-game
```

**2. `my-game/rules.json` 전체를 아래 내용으로 바꾸세요.** 코드를 시작하는 규칙이고, 한 번만 설정하면 돼요.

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

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { defineFsm, createTimers, setTimer, getTimer, isTimerReady, tickTimers } = await use('game-fsm');

  const phases = defineFsm({
    initial: 'player',
    states: {
      player: { allowedCommands: ['attack', 'slam'], on: { NEXT: 'enemy' } },
      enemy: { allowedCommands: ['enemyTurn'], on: { NEXT: 'player' } },
    },
  });

  const command = (name, check, apply) => ({
    description: name,
    schema: { type: 'object', additionalProperties: false },
    validate: (state) => phases.validateCommand(state.phase, name) ?? check(state),
    apply(state) {
      apply(state);
      state.phase = phases.transition(state.phase, 'NEXT', state);
      return [{ type: name }];
    },
  });

  const game = createGame({
    id: 'fsm-demo',
    saveVersion: 1,
    initial: () => ({ phase: phases.initial, enemyHp: 30, cooldowns: createTimers() }),
    commands: {
      attack: command('attack', () => null, (state) => { state.enemyHp -= 3; }),
      slam: command('slam', (state) => (isTimerReady(state.cooldowns, 'slam') ? null : '강타는 아직 쿨타임이에요'), (state) => {
        state.enemyHp -= 9;
        setTimer(state.cooldowns, 'slam', 2);
      }),
      enemyTurn: command('enemyTurn', () => null, (state) => { tickTimers(state.cooldowns); }),
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<h2></h2><p></p><button data-do="attack">공격</button> <button data-do="slam">강타</button> <button data-do="enemyTurn">적 행동</button><p></p>';
  const [title, info, , , , note] = root.children;

  const names = { player: '플레이어 턴', enemy: '적 턴' };
  const render = () => {
    title.textContent = names[game.state.phase];
    info.textContent = `적 체력 ${game.state.enemyHp} · 강타 ${getTimer(game.state.cooldowns, 'slam')}`;
  };
  game.on('state:change', render);
  for (const button of root.querySelectorAll('button')) {
    button.style.minHeight = '44px';
    button.onclick = () => {
      const result = game.dispatch(button.dataset.do, {});
      if (result.ok) game.save.checkpoint();
      note.textContent = result.ok ? '' : result.error;
    };
  }
  render();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. `manifest`는 에셋 목록이고, `game-core`에 넘겨요. `game-core`는 새 카드를 만들 때 이미 설치돼 있어요.

핵심은 세 가지예요. `validateCommand` 함수로 행동 전에 단계를 확인하고, `transition` 함수로 다음 단계로 넘어가고, `tickTimers` 함수로 쿨타임을 한 턴 줄여요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 제목은 ‘플레이어 턴’이에요. ‘강타’를 누르면 적 체력이 21이 되고 적 턴으로 바뀌어요. 이때 ‘공격’을 누르면 이 단계에서는 쓸 수 없다는 영어 한 줄이 아래에 나타나요. ‘적 행동’을 눌러 플레이어 턴으로 돌아온 뒤 ‘강타’를 다시 누르면 아직 쿨타임이라고 나와요.

## API

### 단계

`defineFsm({ initial, states })` 함수로 흐름을 만들어요. `initial` 값은 첫 단계이고, `states`에는 단계별 내용을 적어요.

| 항목 | 설명 |
|---|---|
| `allowedCommands` | 이 단계에서 쓸 수 있는 행동 이름이에요. `['*']` 값을 쓰면 모두 쓸 수 있고, 비우면 아무것도 쓸 수 없어요. |
| `on` | 어떤 이벤트가 일어나면 어느 단계로 넘어가는지 적어요. 예: `{ NEXT: 'enemy' }` |

단계 전환에는 조건을 붙일 수 있어요: `{ target: 'win', guard: (state) => state.enemyHp <= 0 }`. 목록으로 여러 개를 주면 위에서부터 조건에 맞는 첫 번째를 써요.

| 멤버 | 설명 |
|---|---|
| `validateCommand(phase, name)` | 쓸 수 있으면 `null` 값을, 아니면 이유를 돌려줘요. `game-core` 명령의 `validate`에 바로 넣으세요. |
| `transition(phase, event, state)` | 다음 단계의 이름을 돌려주고, 넘어갈 수 없으면 오류를 내요. |
| `can(phase, event, state)` | 넘어갈 수 있는지 `true` 또는 `false`로 돌려줘요. |
| `allowsCommand(phase, name)`, `allowedCommands(phase)` | 어떤 행동을 쓸 수 있는지, 쓸 수 있는 행동은 무엇인지 알려줘요. 버튼을 켜고 끌 때 써요. |
| `availableEvents(phase, state)` | 지금 일어날 수 있는 이벤트예요. |
| `hasPhase(name)`, `isTerminal(phase)` | 그 단계가 있는지, 마지막 단계(다음이 없음)인지 확인해요. |
| `initial`, `phases` | 첫 단계와 모든 단계의 이름이에요. |

### 쿨타임과 카운트다운

쿨타임은 `{ slam: 2 }` 같은 일반 객체이고, 시간이 다 되면 항목이 지워져요. 이 객체를 직접 바꾸는 것은 `setTimer`, `tickTimers`, `clearTimer`뿐이에요.

| 함수 | 설명 |
|---|---|
| `createTimers(initial?)` | 새로 하나 만들어요. |
| `setTimer(timers, key, turns)` | 몇 턴을 기다릴지 정해요. 0이면 해제해요. |
| `getTimer(timers, key)` | 남은 턴 수예요. 항목이 없으면 0이에요. |
| `isTimerReady(timers, key)` | 이제 쓸 수 있는지 확인해요. |
| `tickTimers(timers, turns?)` | 모두 줄여요. 따로 정하지 않으면 1턴이에요. 이번에 끝난 항목의 이름을 돌려줘요. |
| `clearTimer(timers, key)` | 바로 지워요. 지운 것이 있으면 `true` 값을 돌려줘요. |

## 오류 처리

흐름을 잘못 적으면 `defineFsm` 함수가 바로 `TypeError`를 발생시켜요.

| 메시지 | 원인과 해결 |
|---|---|
| `FSM initial phase "…" must exist in states` | `initial`에 적은 단계가 없어요. |
| `Transition from "…" on "…" points to unknown target "…"` | 넘어갈 단계의 이름이 틀렸어요. |
| `Transition guard on "…" must be a function` | `guard` 값은 함수여야 해요. |
| `… cannot use reserved property name "…"` | `constructor` 같은 이름은 쓸 수 없어요. |

사용 중에 발생하는 오류는 다음과 같아요.

| 메시지 | 원인과 해결 |
|---|---|
| `Event "…" is not allowed in phase "…"` | 이 단계에는 그 이벤트가 없어요. 먼저 `can()` 함수로 확인하세요. |
| `Transition from "…" on "…" blocked by guard` | 조건에 맞지 않아요. |
| `Unknown phase "…"` | 넘긴 단계가 없어요. 상태에 `phase` 값을 저장하지 않은 경우가 흔해요. |
| `Timer turns must be a non-negative safe integer` | 턴 수는 0 이상의 정수여야 해요. |
| `timers must be a plain object` | 쿨타임 데이터가 없거나 다른 값을 넘겼어요. |

`validateCommand`, `can`, `allowsCommand` 함수는 오류를 내지 않아요.

## 제한과 자주 묻는 질문

**단계는 어디에 저장하나요?**
`state.phase`처럼 게임 상태에 넣으세요. 이 컴포넌트는 단계를 기억하지 않아서, 저장을 불러오거나 다시 재생해도 올바른 단계로 돌아와요.

**쿨타임을 2로 두면 실제로 얼마나 기다리나요?**
`tickTimers` 함수를 어디에서 호출하는지에 달려 있어요. 예제는 적이 행동할 때 1을 줄이므로, 강타를 쓴 뒤 플레이어 턴이 한 번 지나면 다시 쓸 수 있어요.

**`guard` 안에서 랜덤을 써도 되나요?**
쓰지 마세요. 여러 번 호출될 수 있어서 다시 재생하면 결과가 달라져요. 명령 안에서 `rng` 객체로 먼저 정하고, 상태에 저장한 뒤 `guard`에서 읽으세요.

**플레이어에게 영어로 된 이유가 보이면 어떻게 하나요?**
`validateCommand` 함수가 돌려주는 이유는 개발할 때 보는 용도예요. 화면에서는 `allowsCommand` 함수로 버튼을 끄거나 안내 문구를 직접 만드세요.
