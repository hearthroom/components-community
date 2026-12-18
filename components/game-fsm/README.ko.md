# 턴 단계·쿨다운 상태 머신

이 컴포넌트(`community/game-fsm`)는 게임을 명확한 단계로 나누고 허용 명령과 조건부 전이를 관리하는 유한 상태 머신(FSM)과 결정론적 턴 쿨다운 타이머를 제공해요. 모든 실행 상태는 클로저 없이 `game.state` 안의 순수 JSON으로만 저장되므로, AI 차례나 결산 이후 잘못된 조작을 자동으로 막아 주면서도 저장·리플레이 해시와 100% 일치해요.

**언제 쓰나요**: 드로우·내 차례·적 반격·결산처럼 뚜렷한 턴 단계나 조건부 승패 분기, 스킬 쿨다운과 버프 지속 턴을 `game.state`에서 관리해야 하는 게임 카드에 잘 맞아요. 타이틀·일시정지·결과·로딩 화면은 `community/game-flow-shell`, 결정론적 난수와 덱 처리는 `community/game-rng-kit`, 밀리초 단위 히트스톱과 화면 흔들림은 `community/game-juice`를 쓰세요.

![community/game-fsm 턴 단계 전이와 쿨다운 타이머 구조도](media/cover.webp)

*`community/game-fsm` 턴 단계 전이와 쿨다운 타이머 구조도*

## 설치

```sh
hearthroom component add community/game-fsm --dir my-game
hearthroom media manifest my-game
```

파일은 `assets/components/community/game-fsm@<버전>/` 아래에 놓여요. 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `game-fsm`)을 붙여 두면 나중에 컴포넌트를 올려도 코드를 고치지 않아도 돼요.

## 최소 예제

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
        (!isTimerReady(state.timers, 'fireball') ? '파이어볼이 쿨다운 중이에요' : null),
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

`url(key)`는 카드의 에셋 매니페스트에서 URL을 찾는 함수이며, `gameDef`는 `official/game-core`의 `createGame`에 바로 넘길 수 있어요.

## API

### `defineFsm(definition)`

시작 시 모든 단계·전이 대상·조건 함수(`guard`)를 검증하고 예약 키를 거부한 뒤 상태가 없는 동결 FSM 정의 객체를 반환해요. 각 단계는 `allowedCommands`(`'*'` 와일드카드 지원)와 `on` 전이 맵(문자열 대상, 단일 `{ target, guard }`, 또는 먼저 통과한 분기를 택하는 배열)을 지정할 수 있어요.

### FSM 객체 멤버

| 메서드 / 속성 | 설명 |
|---|---|
| `initial`, `phases` | 초기 단계 이름과 선언된 모든 단계의 동결 배열 |
| `hasPhase(phase)` | `phase`가 선언된 단계인지 확인해요 |
| `can(phase, event, state?)` | `phase`에서 `event`를 실행했을 때 조건을 만족하는 전이가 있는지 확인해요 |
| `transition(phase, event, state?)` | 다음 단계 이름을 반환해요. 잘못된 단계·이벤트나 조건 불일치 시 오류를 던져요 |
| `allowsCommand(phase, cmd)` | `phase`에서 `cmd`가 허용되는지 반환해요(UI 버튼 비활성화에 유용) |
| `allowedCommands(phase)` | 해당 단계의 허용 명령 배열 새 복사본을 반환해요 |
| `validateCommand(phase, cmd)` | 허용 시 `null`, 불허 시 오류 메시지를 반환해 `game-core`의 `command.validate`에 바로 연결돼요 |
| `availableEvents(phase, state?)` | 현재 `state`에서 실행 가능한 이벤트 목록을 반환해요 |
| `isTerminal(phase)` | 나가는 전이가 없는 종료 단계(승리·패배 등)면 `true`를 반환해요 |

### 턴 쿨다운 타이머 함수

| 함수 | 설명 |
|---|---|
| `createTimers(initial?)` | 0 값을 제외한 순수 JSON 타이머 맵(`Record<string, number>`)을 만들어요 |
| `setTimer(timers, key, turns)` | 양의 정수 턴 카운트다운을 설정해요. `0`을 넣으면 키를 삭제해요 |
| `getTimer(timers, key)` | 남은 턴 수를 반환해요(미설정·만료 시 `0`) |
| `isTimerReady(timers, key)` | 남은 턴이 `0`이면 `true`를 반환해요 |
| `clearTimer(timers, key)` | 지정한 키를 즉시 지우고 원래 있었다면 `true`를 반환해요 |
| `tickTimers(timers, delta = 1)` | 모든 활성 타이머에서 `delta`턴을 빼고 만료된 키를 삭제한 뒤 사전순으로 반환해요 |

## 자주 묻는 질문

**왜 FSM 객체 안에 `currentPhase`를 직접 보관하지 않나요?**
`official/game-core`는 `game.state` 전체를 저장하고 리플레이 해시를 검증해요. `phase`와 `timers`를 `game.state`에 두고 FSM을 무상태로 유지하면 불러오기나 되감기 뒤에도 상태가 어긋나지 않아요.

**`guard` 안에서 `Math.random()`을 쓰거나 `state`를 바꿔도 되나요?**
안 돼요. `guard`는 전달받은 `state`만 읽고 불리언을 반환해야 하며, 난수(`ctx.rng`)와 상태 변경은 모두 `game-core` 명령의 `apply` 안에서 처리해야 리플레이 해시가 일치해요.

**`tickTimers`가 0이 된 키를 지우고 사전순으로 돌려주는 이유는 무엇인가요?**
0 키를 제거하면 설정하지 않은 상태와 저장 구조가 완전히 같아져 크기가 줄고, 사전순 정렬로 모든 환경에서 이벤트 순서가 일정하게 유지돼요.

**300밀리초짜리 공격 선딜레이나 화면 흔들림 타이머로도 쓸 수 있나요?**
어울리지 않아요. 이 컴포넌트는 정수 턴 단위 카운트 전용이며, 실시간 프레임 애니메이션이나 히트스톱은 `community/game-juice`를 쓰세요.
