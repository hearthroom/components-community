# AI 턴 상태 바

`game-core`로 만든 게임에서 AI가 행동할 때 상태를 한 줄로 보여줘요. 누가 생각 중인지, 몇 초를 기다려야 하는지, 왜 실패했는지와 함께 다시 시도하거나 모델을 바꾸는 버튼이 나와요. 알릴 일이 없으면 숨겨져요.

실패도 처리해요. 일시적인 문제는 먼저 자동으로 다시 시도하고, 페이지를 다시 열면 결과를 받지 못한 턴을 확인해요. 포인트가 두 번 차감되지는 않아요. AI가 무엇을 할지, 누구 차례인지는 게임에서 정해요.

**언제 쓰나요**: `official/game-core`로 AI 턴을 실행하는 게임에 알맞아요. 기다리는 동안 짧은 대사와 간단한 상호작용을 보여주려면 `community/wait-stage`를 쓰세요. 게임에 AI 턴이 없으면 필요하지 않아요.

![game-turn-ux가 보여주는 세 가지 상태: 생각 중, 카운트다운, 실패 후 다시 시도 또는 모델 변경](media/cover.webp)

*game-turn-ux가 보여주는 세 가지 상태: 생각 중, 카운트다운, 실패 후 다시 시도 또는 모델 변경*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/game-turn-ux --dir my-game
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
hearthroom component add community/game-turn-ux --dir my-game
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
  const { createTurnUx } = await use('game-turn-ux');

  const game = createGame({
    id: 'turn-demo',
    saveVersion: 1,
    initial: () => ({ coins: 10 }),
    commands: {
      collect: {
        description: 'Take one coin',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.coins > 0 ? null : 'No coins left'),
        apply(state) {
          state.coins -= 1;
          return [{ type: 'coin:taken' }];
        },
      },
    },
    steps: {
      slime: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ coins: state.coins }) },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px"></button>';
  const [slot, button] = root.children;

  const render = () => {
    button.textContent = `동전 하나 가져오기 · 남은 동전 ${game.state.coins}`;
    button.disabled = ux.getState().status !== 'ready' || game.state.coins === 0;
  };
  const ux = createTurnUx({ game, sdk, onStatusChange: () => queueMicrotask(render) });
  ux.renderBanner(slot);
  game.on('state:change', render);
  render();

  button.onclick = async () => {
    if (game.dispatch('collect', {}).ok) await game.save.checkpoint();
    if (game.state.coins > 0) await ux.execute([{ step: 'slime', actorLabel: '슬라임' }]);
  };
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. `manifest`는 에셋 목록이고 `game-core`에 넘겨요. `game-core`는 새 카드를 만들 때 이미 설치돼 있어요.

`steps`에는 AI가 할 수 있는 행동 하나를 등록해요. `context`는 `my-game/contexts/`에 있는 AI 설정 파일, `tool`은 AI가 호출할 명령, `vars`는 AI에게 보여줄 데이터예요. 예제에서 쓰는 `starter`와 `collect`는 새 카드에 처음부터 있어요. 직접 만든 명령으로 바꾸려면 `card.json`의 `tools`와 AI 설정 파일의 `tools`에도 같은 이름을 적으세요.

AI 턴은 반드시 `ux.execute()`로 실행하세요. `game.turn.run()`을 직접 호출하면 상태 바가 반응하지 않아요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** ‘동전 하나 가져오기 · 남은 동전 10’이라고 적힌 버튼 하나가 보여요. 한 번 누르면 내가 하나, AI도 하나를 가져가서 8개가 남아요. 내 컴퓨터 미리보기의 가짜 AI는 너무 빨리 답해서 ‘슬라임 생각 중…’은 보이지 않아요. 미리보기 명령을 `hearthroom game preview my-game --serve --mode limited-run`으로 바꾸면 카운트다운과 자동 재시도를 볼 수 있어요.

## API

### `createTurnUx(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `game` | 필수 | `createGame`으로 만든 게임이에요. |
| `sdk` | 없음 | 플레이어의 언어를 읽는 데 써요. 주지 않으면 화면이 영어로 나와요. |
| `onStatusChange(state)` | 없음 | 상태가 바뀔 때 호출되고, 카운트다운 중에는 1초마다 호출돼요. 행동 버튼을 비활성화할 때 쓰세요. |
| `onSwitchModel(state)` | 없음 | 이 값을 줘야 ‘모델 변경’ 버튼이 생겨요. 안에서 `community/ai-player-roster`의 `pickModel()`을 호출할 수 있어요. |
| `onSkip(state)` | 없음 | 이 값을 줘야 ‘건너뛰기’ 버튼이 생겨요. 안에서 게임을 계속 진행시키세요. 예를 들면 프로그램이 AI 대신 한 수를 두게 해요. `false`를 돌려주면 실패 메시지가 남아요. |
| `onOpenSlots()` | 없음 | 이 값을 줘야 ‘저장 보기’ 버튼이 생겨요. 저장 칸을 여러 개 쓰는 게임에서 사용해요. |
| `autoRetry` | 오른쪽 참고 | 자동 재시도: `{ attempts: 2, toolFailures: 0, delaysMs: [1000, 3000] }`. `attempts`는 연결 같은 문제일 때의 횟수로 최대 5번이고, `toolFailures`는 AI가 규칙대로 행동하지 않았을 때의 횟수예요. `false`면 모두 꺼져요. |
| `autoCheck` | `true` | 페이지를 열거나, 탭으로 돌아오거나, 연결이 복구되면 결과를 받지 못한 턴을 자동으로 확인해요. |
| `barrier` | `false` | `community/game-barrier`를 함께 쓸 때 `true`로 설정하면, 진행 잠금과 메인 채팅의 실패를 그쪽에서 보여줘요. 설치하지 않았다면 켜지 마세요. 켜면 이런 상황이 표시되지 않아요. |
| `dismissible` | `true` | 실패 메시지를 닫을 수 있는지 정해요. |
| `locale`, `copy`, `slotsCopy` | 플레이어의 언어 | 화면 언어와 문구예요. |
| `errorPrefix` | `'HR'` | 오류 코드의 앞부분이에요. 영어 대문자로 시작하고 숫자를 넣을 수 있으며 최대 8자예요. 규칙에 맞지 않으면 `HR`을 써요. |
| `seatModel(state)` | 없음 | 이 AI의 모델 이름을 돌려주면 오류 보고서에 적혀요. |

| 멤버 | 설명 |
|---|---|
| `renderBanner(element)` | 상태 바를 이 요소의 맨 위에 놓고, 제거하는 함수를 돌려줘요. |
| `await execute(steps)` | AI 턴을 실행해요. 예: `[{ step: 'slime', actorLabel: '슬라임' }]`. 여러 단계를 이어서 실행할 수 있어요. 지금 실행할 수 없으면 `null`을 돌려줘요. |
| `getState()` | 현재 상태예요. 아래 표를 보세요. |
| `await retry()`, `stop()` | 다시 시도하거나, 실행 중인 턴을 멈춰요. |
| `await switchModel()`, `await skip()`, `dismiss()` | 해당 버튼을 누르는 것과 같아요. |
| `await reconcile()`, `await recheck()`, `await continueFromSave()`, `refresh()` | 확인되지 않은 턴 확인, 진행 다시 확인, 저장한 곳부터 계속, 상태 다시 읽기예요. |
| `setInvalid(message)`, `clearInvalid()` | ‘아직 입력이 부족해요’ 같은 안내를 보여주거나 지워요. |
| `renderSlots(element, { onClose, label })` | 저장 화면을 그려요. 게임을 `{ slots: true }`로 만들어야 해요. |
| `reportText()`, `getRunLog()` | 오류 보고서 내용과 이번에 실행한 단계예요. |
| `text`, `slotsText`, `locale` | 현재 언어의 문구예요. |
| `dispose()` | 작동을 멈춰요. 화면 요소는 `renderBanner`가 돌려준 함수로 따로 제거하세요. |

`getState().status`:

| 값 | 뜻 |
|---|---|
| `ready` | 행동할 수 있어요. |
| `running` | AI가 행동 중이에요. |
| `rate_limited` | 호출이 너무 잦아 카운트다운 중이에요. |
| `invalid_input` | `setInvalid()`로 넘긴 안내를 보여줘요. |
| `insufficient` | 포인트가 부족해요. |
| `tool_unsupported` | 지금 모델은 카드 도구를 쓸 수 없어요. 모델을 바꿔야 해요. |
| `needs_reconcile` | 이전 단계의 결과를 아직 몰라요. ‘다시 시도’를 누르면 먼저 확인해요. |
| `locked` | 다른 페이지에서 진행이 갱신됐어요. 새로고침해야 해요. |
| `failed_uncharged`, `failed_charged` | 실패했어요. 앞의 것은 포인트가 차감되지 않았고, 뒤의 것은 차감됐거나 차감 여부를 아직 알 수 없는 경우예요. |

`createTurnUxCore(options)`는 화면이 없는 버전이에요. 그 밖에 `STATUSES`, `TURN_ERRORS`, `TURN_TEXT`, `SLOT_TEXT`, `VERSION`과 `chargeOf`, `stepChargeOf`, `isToolFailure`, `turnLocale`, `errorCode`, `slotRows`, `slotFailure`도 내보내요.

## 오류 처리

AI가 실패하거나, 포인트가 부족하거나, 호출이 너무 잦을 때 `execute()`는 오류를 던지지 않아요. `getState()`를 확인하세요. 게임 설정이 잘못됐거나 연결이 끊기면 상태 바를 먼저 갱신한 뒤 오류를 던지니 `try`로 받으세요.

| 메시지 | 원인과 해결 |
|---|---|
| `game-turn-ux: game with turn.run and turn.pending is required` | `game`을 넘기지 않았거나 다른 값을 넘겼어요. |
| `renderSlots needs a game created with { slots: true }` | 게임에서 여러 저장 칸을 켜지 않았어요. |

실패하면 상태 바에 오류 코드가 붙고, 플레이어는 오류 보고서를 복사해 보낼 수 있어요. 보고서에는 게임 내용과 AI의 응답이 들어 있지 않아요.

**저장**

| 코드 | 뜻 |
|---|---|
| `HR-SAVE-FULL` | 이번 게임의 저장에 다음 단계를 담을 공간이 없어요. |
| `HR-SAVE-WRITE` | 보내기 전에 저장이 기록되지 않았어요. |
| `HR-SAVE-OFF` | 저장 기능이 불러와지지 않았어요. |
| `HR-SAVE-UNCHECKED` | 지금은 진행을 확인할 수 없어요. |
| `HR-NEWER-SAVE` | 다른 페이지에 더 새로운 진행이 있어요. |
| `HR-UNSAVED` | 마지막 저장 이후의 턴은 되살릴 수 없어요. 저장한 곳부터 계속할 수 있어요. |
| `HR-SLOTS-FULL` | 저장 칸을 모두 썼어요. |
| `HR-SLOT-BUSY`, `HR-SLOT-UNREADABLE`, `HR-SLOT-CHANGED` | 이 칸에 결과를 기다리는 단계가 있거나, 읽을 수 없거나, 다른 페이지에서 바뀌었어요. |

**보내기 전**

| 코드 | 뜻 |
|---|---|
| `HR-NOT-SENT` | 보내기 전에 멈췄어요. 대부분 `steps`에 그 단계가 없어서예요. |
| `HR-NOT-READY`, `HR-BUSY` | 게임이 아직 다 불러와지지 않았거나, 다른 턴이 실행 중이에요. |
| `HR-SWITCHED` | 보내기 전에 플레이어가 대화를 바꿨어요. |
| `HR-NO-CREDITS`, `HR-STEP-COST` | 포인트가 부족하거나, 카드에 설정한 단계당 상한을 넘었어요. |
| `HR-RATE` | 호출이 너무 잦아요. |
| `HR-SIGNED-OUT` | 로그인이 만료됐어요. |
| `HR-MODEL-TOOLS` | 지금 모델은 카드 도구를 쓸 수 없어요. 모델을 바꿔야 ‘다시 시도’가 나와요. |
| `HR-AI-OFF`, `HR-AI-UNAVAILABLE` | 추가 AI 호출이 켜져 있지 않거나, 이 AI 설정을 찾을 수 없어요. |
| `HR-CHATS-FULL`, `HR-CONTEXT-FULL` | AI의 대화 기록이 가득 찼거나, 모델이 읽을 수 있는 길이를 넘었어요. |
| `HR-MSG-NOT-SENT` | 메인 채팅의 단계가 전송되지 않았어요. |

**AI의 응답**

| 코드 | 뜻 |
|---|---|
| `HR-AI-NO-MOVE` | AI가 지정된 명령을 호출하지 않았어요. |
| `HR-AI-BAD-MOVE` | AI가 호출한 내용이 규칙에 맞지 않아요. |
| `HR-AI-TOO-LONG`, `HR-AI-CUT-OFF` | 응답이 너무 길어 잘렸거나, 중간에 끊겼어요. |
| `HR-AI-FAILED`, `HR-LINE-DOWN` | 아무 내용도 받지 못했거나, 모델을 잠시 쓸 수 없어요. |
| `HR-AI-STOPPED` | 플레이어가 멈췄거나, 대화를 이전으로 되돌렸어요. |
| `HR-AI-BLOCKED` | 콘텐츠 규정 때문에 응답이 차단됐어요. |

**결과를 알 수 없는 경우와 기타**

| 코드 | 뜻 |
|---|---|
| `HR-NETWORK`, `HR-UNKNOWN`, `HR-NO-RECORD` | 결과를 받지 못했어요. 다시 시도하면 먼저 확인하고, 끝나지 않았을 때만 다시 보내요. |
| `HR-CONFLICT`, `HR-EXPIRED` | 플랫폼의 기록과 맞지 않거나, 이번 회차가 만료됐어요. |
| `HR-CARD-UPDATED`, `HR-CARD-ERROR` | 카드에서 이 단계가 바뀌었거나, 카드가 보낸 내용이 받아들여지지 않았어요. |
| `HR-OTHER` | 그 밖의 문제예요. 보고서에 원래 코드가 있어요. |

## 제한과 자주 묻는 질문

**AI가 규칙대로 행동하지 않으면 자동으로 다시 시도하나요?**
`game-core`가 먼저 한 번 고쳐 달라고 요청해요. 그래도 안 되면 멈추고 플레이어가 정하게 해요. 자동으로 한 번 더 시도하려면 `autoRetry: { toolFailures: 1 }`을 설정하세요. 시도할 때마다 사용량만큼 포인트가 차감돼요.

**‘모델 변경’ 버튼이 안 보여요.**
`onSwitchModel`을 넘겨야 해요. 실패 메시지에 모델을 바꾸라는 말이 있을 때도 마찬가지예요.

**AI가 실패했는데 상태 바에 아무것도 안 떠요.**
단계에 `fallback`이 있으면 바로 그쪽으로 진행하고 실패로 치지 않아요. `ux.execute()`로 실행했는지, `barrier`를 잘못 켜지 않았는지도 확인하세요.

**실패 메시지를 닫았는데 왜 다시 나타나나요?**
그 단계가 아직 해결되지 않아서, 새로고침하거나 저장을 불러온 뒤에 다시 보여요. 다시 시도하거나, 건너뛰거나, 게임을 진행시키면 사라져요.

**게임이 자동으로 계속 진행되게 하려면 어떻게 하나요?**
`execute()`를 호출할 때마다 `getState().status`를 확인하고, `'ready'`일 때만 다음 턴을 시작하세요. 카운트다운이나 자동 재시도 중에는 다시 호출하지 마세요.
