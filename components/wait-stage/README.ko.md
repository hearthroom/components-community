# AI 대기 화면

AI의 답변을 기다리는 동안 원하는 자리에 대기 패널을 보여줘요. 지금 무엇을 하는지, 몇 초를 기다렸는지, 번갈아 나오는 짧은 문구, 눌러 보며 놀 수 있는 작은 버튼이 나와요. 답변에 실패하면 재시도, 모델 변경처럼 플랫폼이 제공하는 버튼으로 바뀌어요.

메시지를 보내거나 자동으로 재시도하지는 않아요. 짧은 문구와 작은 버튼의 내용은 직접 넣어야 해요.

**언제 쓰나요**: 플레이어가 AI 답변을 기다리게 되는 전체 화면 카드에 알맞아요. `official/game-core`로 AI 턴을 돌리고 상태 한 줄만 필요하다면 `community/game-turn-ux`를 쓰세요. 일반 채팅 화면에는 플랫폼의 대기 표시가 이미 있어서 필요하지 않아요.

![경과 시간, 짧은 문구, 작은 버튼이 있는, wait-stage로 표시한 대기 화면](media/cover.webp)

*경과 시간, 짧은 문구, 작은 버튼이 있는, wait-stage로 표시한 대기 화면*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/wait-stage --dir my-game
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
hearthroom component add community/wait-stage --dir my-game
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
export async function start({ sdk, use }) {
  const { createWaitStage } = await use('wait-stage');
  const waitStage = createWaitStage({
    sdk,
    banters: ['난롯불이 타닥타닥 타올라요.', '멀리서 종소리가 들려와요.'],
    interactions: [{ id: 'tea', label: '차 한 잔 따르기', reply: '차향이 천천히 퍼져요.' }],
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  waitStage.mount(root);

  const button = document.createElement('button');
  button.textContent = '8초 대기 체험하기';
  button.style.minHeight = '44px';
  button.onclick = () => {
    waitStage.start('thinking');
    setTimeout(() => waitStage.stop(), 8000);
  };
  root.append(button);
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. 실제로 쓸 때는 `sdk`를 넘기면 AI가 답변을 시작할 때 자동으로 나타나고 끝나면 닫혀요. `start()`나 `stop()`을 직접 호출하지 않아도 돼요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 버튼 하나가 보여요. 누르면 위에 ‘AI가 생각하는 중’ 표시가 나타나고, 3초 뒤부터 경과 시간이 보여요. ‘차 한 잔 따르기’ 버튼을 누르면 한마디가 나오고, 8초 뒤에 닫혀요.

## API

### `createWaitStage(options)`

모든 옵션은 생략할 수 있어요.

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `sdk` | 없음 | AI가 언제 시작하고 끝나는지 알아내는 데 써요. `sdk`, `game` 둘 다 넘기지 않으면 `start()`, `stop()`을 직접 호출해야만 해요. |
| `game` | 없음 | `game-core` 게임이에요. 이 게임의 AI 턴에 맞춰 표시해요. |
| `recovery` | `'auto'` | 실패했을 때 플랫폼 버튼을 보여줄지 정해요. `'auto'` 설정에서는 `game`을 넘기면 보여주지 않아요. |
| `banters` | `[]` | 번갈아 보여줄 짧은 문구예요. `{ default, preparing, summarizing, thinking, writing }`처럼 단계별로 나눌 수도 있고, 해당 단계의 문구가 있으면 그것만 써요. |
| `interactions` | `[]` | 작은 버튼: `{ id, label, reply, onTap }`. `reply`는 눌렀을 때의 반응이고, 문자열이나 함수를 쓸 수 있어요. |
| `elapsedThresholdSec` | `3` | 몇 초를 기다린 뒤에 경과 시간을 보여줄지 정해요. |
| `rotateMs` | `3800` | 짧은 문구를 바꾸는 간격이에요. |
| `locale`, `copy` | 플레이어의 언어 | 화면 언어와 문구예요. |
| `onStateChange(state)`, `onInteraction(item, ctx)` | 없음 | 상태가 바뀌거나 플레이어가 작은 버튼을 눌렀을 때 호출돼요. |

| 멤버 | 설명 |
|---|---|
| `mount(container, { mode, renderSlot })` | 대기 패널을 그리고, 제거할 때 쓰는 함수를 돌려줘요. `mode` 값은 `'card'`(세로 배치), `'bar'`(가로 배치), `'overlay'`(세로 배치에 그림자) 중 하나예요. `renderSlot(element, state)`에서는 원하는 내용을 넣을 수 있고, 기다리는 동안 1초마다 호출돼요. |
| `start(phase, options?)`, `stop()` | 직접 띄우고 닫아요. 단계는 `preparing`, `summarizing`, `thinking`, `writing`이 있어요. |
| `setPhase(phase)`, `setPreview(text, ms)` | 단계를 바꾸거나 한마디를 잠깐 보여줘요. |
| `setOutcome(outcome)`, `dismissOutcome()` | 실패 화면을 띄우거나 닫아요. |
| `nextBanter()`, `triggerInteraction(id)` | 다음 문구로 넘기거나 작은 버튼을 실행해요. |
| `await act(action)` | 실패 화면의 동작을 실행해요. 플레이어가 클릭했을 때 호출하세요. |
| `getState()`, `dispose()` | 현재 상태 읽기, 그리고 작동 중지예요. |

`createWaitStageCore(options)` 함수는 화면이 없는 버전이에요.

## 오류 처리

`act()`는 오류를 던지지 않아요. 실패하면 `{ ok: false, code }` 형태를 돌려줘요. 플랫폼이 알려준 실패는 화면에도 표시되지만, `RECOVERY_DISABLED`, `INVALID_ARGS`는 반환값으로만 알려줘요.

| `code` | 원인과 해결 |
|---|---|
| `BUSY` | 이전 동작이 아직 끝나지 않았어요. |
| `NOT_SUPPORTED` | 플랫폼이 이 동작을 제공하지 않아요. |
| `RATE_LIMITED` | 너무 여러 번 눌렀어요. 잠시 뒤에 다시 시도하세요. |
| `RECOVERY_DISABLED` | `game`을 넘겼거나 `recovery` 옵션을 껐어요. 플랫폼 버튼이 필요하면 `recovery: true`로 설정하세요. |
| `INVALID_ARGS` | 동작을 지정하지 않았거나, 컴포넌트가 이미 멈췄어요. |

`mount()`에 없는 요소를 넘기면 `TypeError`가 발생해요. `renderSlot`, `onTap` 안에서 난 오류는 그대로 밖으로 던져져요.

## 제한과 자주 묻는 질문

**마운트했는데 왜 아무것도 안 보이나요?**
기다릴 것이 없을 때는 숨겨져 있어요. AI가 답변을 시작하면 나타나요.

**대기 패널이 닫히지 않나요?**
`start()`를 직접 호출했다면 `stop()`도 직접 호출해야 해요. 메시지를 보낼 때 `try { … } finally { waitStage.stop() }` 형태로 쓰면 전송이 막혀도 닫혀요. 실패 화면은 `dismissOutcome()`으로 닫으세요.

**`'overlay'` 모드는 왜 화면을 덮지 않나요?**
그림자와 쌓임 순서만 더해요. 페이지 전체를 덮으려면 바깥 컨테이너에 `position: fixed`를 지정하세요.

**`renderSlot` 내용이 계속 쌓이나요?**
1초마다 호출되니, 요소를 계속 추가하지 말고 내용을 덮어쓰세요.

**화면을 벗어날 때는 무엇을 해야 하나요?**
`mount`가 돌려준 함수를 호출한 다음 `dispose()`를 호출하세요.
