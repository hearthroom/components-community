# 시작 전 자리 배치

게임을 시작하기 전에 쓰는 자리 목록이에요. 플레이어가 어느 자리에 앉을지, AI를 몇 명 넣을지, AI마다 어떤 모델과 스타일을 쓸지 정해요. 모든 자리를 AI로 채우고 옆에서 지켜볼 수도 있어요.

자리만 배치할 뿐 게임을 시작하거나 AI를 호출하지는 않아요. 자리와 스타일은 저장되지 않아서 다시 열면 기본값으로 돌아가요. 모델 선택은 플랫폼이 기억해요.

**언제 쓰나요**: 여러 AI가 함께하는 보드게임, 카드 게임, 추리 게임에 알맞아요. AI 상대가 하나뿐이거나 플레이어가 모델을 고를 필요가 없다면 쓰지 않아도 돼요.

![AI마다 모델과 스타일을 고를 수 있는, ai-player-roster로 표시한 시작 전 자리](media/cover.webp)

*AI마다 모델과 스타일을 고를 수 있는, ai-player-roster로 표시한 시작 전 자리*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/ai-player-roster --dir my-game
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
hearthroom component add community/ai-player-roster --dir my-game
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

**AI마다 하나씩, 파일 두 개를 더 만드세요.** `my-game/contexts/bot-2.json`:

```json
{ "id": "bot-2", "name": "AI 2", "preset": "contexts/starter.preset.json", "history": "none" }
```

`my-game/contexts/bot-3.json` 파일도 똑같이 쓰되 `2`를 모두 `3`으로 바꾸세요. `starter.preset.json` 파일은 카드를 만들 때부터 들어 있어요. 실제 카드에서는 AI마다 설정을 따로 써 주세요. `community/context-kit`으로 만들 수 있어요.

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, use }) {
  const { createRoster } = await use('ai-player-roster');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><button style="min-height:44px">시작</button><p></p>';
  const [lobby, begin, note] = root.children;

  let bots = '';
  const roster = createRoster({
    sdk,
    minPlayers: 2,
    maxPlayers: 3,
    slots: [
      { seatId: 's1' },
      { seatId: 's2', contextId: 'bot-2' },
      { seatId: 's3', contextId: 'bot-3' },
    ],
    personas: [{ id: 'bold', label: '대담' }, { id: 'calm', label: '침착' }],
    onChange: (state) => {
      begin.disabled = state.seats.filter((seat) => seat.kind !== 'empty').length < 2;
      // AI 자리 목록이 바뀔 때만 모델을 다시 읽어 무한 반복을 막아요
      const now = state.seats.filter((seat) => seat.kind === 'bot').map((seat) => seat.seatId).join();
      if (now !== bots) {
        bots = now;
        queueMicrotask(() => roster.syncFromHost());
      }
    },
  });

  await roster.mount(lobby);
  begin.onclick = () => {
    note.textContent = roster.getState().seats.map((seat) => `${seat.seatId}: ${seat.kind}`).join(' / ');
  };
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** ‘나’와 ‘AI 1’ 두 자리가 보여요. ‘AI 플레이어 추가’ 버튼으로 세 번째 자리를 더하고, AI의 스타일과 모델을 바꿀 수 있어요. ‘시작’ 버튼을 누르면 아래에 지금의 자리 배치가 나와요.

## API

### `createRoster(config)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `slots` | 필수 | 자리 목록: `{ seatId, contextId, allowHuman }`. `contextId` 값이 있는 자리에만 AI를 앉힐 수 있어요. 플레이어는 첫 번째 자리에 앉아요. 자리를 옮기려면 그 자리는 `allowHuman: true` 설정, 첫 번째 자리는 `false` 값으로 두세요. 사람은 최대 한 명이에요. |
| `minPlayers`, `maxPlayers` | 필수 | 최소 인원과 최대 인원이에요. |
| `personas` | 필수 | 스타일: `{ id, label, hint, promptVars }`. 빈 배열이어도 돼요. |
| `sdk` | 없음 | 모델을 읽고 바꾸는 데 써요. |
| `defaultActiveBots` | `1` | 처음에 있는 AI 수예요. |
| `allowSpectate` | `true` | 관전 스위치를 보여줄지 정해요. |
| `requiresTools` | `false` | AI가 카드 도구를 써야 하는 게임이면 `true` 값으로 설정하세요. 지원하지 않는 모델은 비활성화돼요. 컴포넌트 자체 메뉴에만 적용돼요. |
| `locale`, `copy` | 플레이어의 언어 | 화면 언어와 문구예요. |
| `onChange(state)` | 없음 | 자리가 바뀌면 호출돼요. 만들 때도 AI를 한 명 앉힐 때마다 한 번씩 호출돼요. |

자리와 화면:

| 멤버 | 설명 |
|---|---|
| `await mount(element)` | 자리 목록을 그려요. 이 요소에 있던 내용은 지워져요. |
| `getState()` | `{ spectating, seats }`. 자리마다 `seatId`, `kind`(`human`, `bot`, `empty`), `name`, `modelName`, `personaId` 등이 있어요. |
| `addBot(seatId?)`, `removeBot(seatId)` | AI를 넣거나 빼요. 성공하면 `true` 값을 돌려줘요. |
| `setSpectating(on)`, `setSeatPersona(seatId, personaId)` | 관전을 켜고 끄거나 스타일을 바꿔요. |
| `seatVars(seatId)` | 이 AI의 스타일 데이터예요. AI를 호출할 때 함께 넘기세요. |
| `markSeatError(seatId, code)` | 자리에 ‘이 모델로는 이 단계를 진행할 수 없어요’라고 표시해요. `null` 값을 넘기면 지워져요. |
| `unmount()` | 화면을 정리하고 작동을 멈춰요. 이후에는 다시 쓸 수 없어요. |

모델(모두 `await` 필요):

| 멤버 | 설명 |
|---|---|
| `syncFromHost()` | AI마다 지금 쓰는 모델을 다시 읽어요. |
| `pickModel(seatId)` | 모델 메뉴를 열고, 플레이어가 고른 뒤에 반환해요. 플레이어가 클릭했을 때 호출하세요. |
| `setSeatModel(seatId, modelId)`, `listModels(seatId)` | 모델 직접 지정, 그리고 쓸 수 있는 모델 나열이에요. `null` 값은 메인 대화를 따라간다는 뜻이에요. |
| `randomizeSeatModels()`, `clearSeatModels()` | 전부 무작위로 정하거나, 전부 따라가기로 되돌려요. |

`createRosterCore(config)` 함수는 화면이 없는 버전이에요. `groupModels`, `rosterView`, `modelMenuView`, `rosterLocale`, `rosterCopy`, `ROSTER_TEXT`도 내보내지만, 자리 표를 직접 그릴 때만 써요.

## 오류 처리

설정이 잘못되면 바로 `TypeError`가 발생해요. 메시지는 `ai-player-roster:` 접두어로 시작해요.

| 메시지 | 원인과 해결 |
|---|---|
| `slots must list at least one seat`, `slot N needs a unique seatId` | 자리가 없거나, ID가 겹치거나, ID에 영문자, 숫자, `_`, `-` 이외의 문자를 썼어요. |
| `need 1 <= minPlayers <= maxPlayers <= number of slots` | 인원 범위가 잘못됐어요. |
| `personas need id and label` | 스타일에 ID나 이름이 없어요. |
| `mount needs an element` | 넘긴 요소가 없어요. |

자리를 넣거나 빼지 못하면 `false` 값을 돌려줘요. 모델 관련 작업은 오류를 던지지 않고 `{ ok: false, error }` 형태를 돌려줘요.

| `error` | 원인과 해결 |
|---|---|
| `INVALID_ARGS` | 그 자리가 AI가 아니거나, `contextId` 값이 없거나, 이미 `unmount()`를 호출했어요. |
| `NOT_SUPPORTED` | 플랫폼이 AI별 모델 변경을 지원하지 않아요. |
| `NO_MODELS` | 쓸 수 있는 모델이 없어요. |
| `MODEL_UNSUPPORTED` | 이 모델은 쓸 수 없어요. 자리에 안내가 표시돼요. |

`pickModel()` 결과가 `cancelled: true`이면 플레이어가 직접 메뉴를 닫은 거예요.

## 제한과 자주 묻는 질문

**AI 모델이 계속 ‘불러오는 중’으로 보이나요?**
`syncFromHost()` 함수를 호출해야 해요. 새 AI를 넣은 뒤에도 다시 호출하세요. 예제처럼 쓰면 자동으로 처리돼요. `onChange`가 호출될 때마다 부르면 무한 반복에 빠져요.

**게임이 시작된 뒤에도 모델을 바꿀 수 있나요?**
네. 다만 먼저 `unmount()`를 호출하지 마세요. 자리 목록을 숨겨 두었다가 나중에 `pickModel(seatId)` 함수를 호출하세요.

**AI 하나를 뺐더니 다른 AI의 이름이 바뀌었어요.**
이름은 순서대로 번호가 매겨져요. 누가 누구인지 기억하려면 `seatId` 값을 쓰세요.

**관전하면 자리는 어떻게 배치되나요?**
플레이어 자리는 AI로 바뀌고, `contextId` 값이 없으면 빈자리가 돼요. 그다음 AI가 적어도 두 명이 되도록 채우고, `minPlayers` 값이 더 크면 그 인원까지 채워요. 관전을 꺼도 채워진 AI는 남아 있어요.
