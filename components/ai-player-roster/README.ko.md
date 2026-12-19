# AI 플레이어 좌석 로비

이 컴포넌트(`community/ai-player-roster`)는 여러 AI와 대결하거나 함께 즐기는 게임 카드의 시작 전 로비를 그려 주고, 대국 중 언제든 한 좌석의 모델 선택 메뉴만 띄우는 `pickModel(seatId)`도 제공해요(`community/game-turn-ux`의 `onSwitchModel`에 바로 연결 가능). 플레이어는 시작 전에 AI를 추가·제거하고 “관전만 (AI 대결)” 모드를 켜거나 끄며, 각 AI 좌석마다 모델과 플레이 스타일을 따로 고를 수 있어요. 따로 지정하지 않은 좌석은 상단 전체 모델을 따라가며, 상단 모델을 바꿔도 개별 지정한 좌석은 그대로 유지돼요.

로비의 좌석 목록과 선택 메뉴만 담당하고, 대국 중 체력이나 배지, “게임 시작” 버튼은 카드가 직접 그려요. 5개 언어가 기본 내장돼 있으며 색상은 대화 페이지 테마를 자동으로 따라가요.

**언제 쓰나요**: 보드게임, 추리, 카드 배틀처럼 2명 이상의 플레이어나 여러 AI에 각기 다른 모델·스타일을 배정하고 싶을 때 잘 맞아요. AI 캐릭터가 하나뿐이고 좌석 개념이 없는 카드에는 필요 없어요.

![community/ai-player-roster로 표시한 좌석별 모델·스타일 선택 시작 전 로비](media/preview.webp)

*`community/ai-player-roster`로 표시한 좌석별 모델·스타일 선택 시작 전 로비*

## 설치

```sh
hearthroom component add community/ai-player-roster --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않지만 카드 설정에 각 AI 좌석에 대응하는 `contexts`를 선언해야 해요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `roster`)을 붙여 두세요.

## 최소 예제

```js
const { createRoster } = await import(url('roster'));

const roster = createRoster({
  sdk,
  minPlayers: 2,
  maxPlayers: 4,
  slots: [
    { seatId: 's1', contextId: 'bot-1', allowHuman: true },
    { seatId: 's2', contextId: 'bot-2' },
    { seatId: 's3', contextId: 'bot-3' },
    { seatId: 's4', contextId: 'bot-4' },
  ],
  personas: [
    { id: 'bold', label: '공격적', hint: '초반부터 과감하게 진행', promptVars: { style: 'aggressive' } },
    { id: 'calm', label: '신중함', hint: '안정적으로 수비', promptVars: { style: 'cautious' } },
  ],
  onChange: (state) => {
    startButton.disabled = state.seats.filter((s) => s.kind !== 'empty').length < 2;
  },
});

await roster.mount(document.querySelector('#lobby'));
// community/game-turn-ux의 onSwitchModel에서 실패한 좌석 모델만 변경:
// const picked = await roster.pickModel(failedSeatId, { title: '모델 변경' });
// 시작 시 좌석별 프롬프트 변수 읽기: const vars = roster.seatVars('s2');
// 로비를 떠날 때 정리: roster.unmount();
```

## API

### `createRoster(config)`

로비 컨트롤러를 만들고 동결 객체를 반환해요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `slots` | 예 | — | 좌석 정의 배열 `[{ seatId, contextId?, allowHuman? }]` |
| `personas` | 예 | — | 스타일 목록 `[{ id, label, hint?, promptVars? }]`. 화면에는 `label`과 `hint`만 노출되며 `promptVars`는 DOM이나 접근성 문구에 들어가지 않아요 |
| `minPlayers`, `maxPlayers` | 예 | — | 시작에 필요한 최소·최대 인원 |
| `sdk` | 아니오 | `null` | 언어 감지와 사용 가능한 모델 목록 조회에 사용 |
| `container` | 아니오 | `null` | 로비를 마운트하지 않고 `pickModel()`만 쓸 때 기준이 되는 컨테이너 |
| `requiresTools` | 아니오 | `false` | `true`이면 도구 미지원 모델을 선택 불가로 표시해요 |
| `defaultActiveBots` | 아니오 | `1` | 처음에 활성화할 AI 좌석 수 |
| `allowSpectate` | 아니오 | `true` | “관전만 (AI 대결)” 스위치 표시 여부 |
| `onChange(state)` | 아니오 | — | 좌석, 관전, 모델, 스타일이 바뀔 때마다 호출 |
| `locale`, `copy` | 아니오 | 자동 감지 | 언어 지정 또는 `ROSTER_TEXT` 문구 일부 덮어쓰기 |

### 반환 객체와 기타 내보내기

| 멤버 | 설명 |
|---|---|
| `mount(el)`, `unmount()` | 컨테이너 `el`에 로비를 그리거나 정리해요 |
| `getState()` | `{ spectating, seats }` 반환. 각 좌석은 `seatId`, `kind`(`'human' \| 'bot' \| 'empty'`), `contextId`, `name`, `modelKnown`, `modelId`, `modelName`, `modelLane`, `thinkingDepth`, `thinkingDepthLabel`, `personaId`, `error`를 포함해요 |
| `addBot()`, `removeBot(seatId)` | AI 좌석을 추가하거나 제거해요 |
| `setSpectating(on)` | 관전 모드 전환(켜면 1번 좌석도 모델 선택 가능한 AI 좌석이 돼요) |
| `setSeatModel(seatId, modelId \| null)` | 좌석 모델 지정(`null`이면 상단 모델 따라가기로 복귀) |
| `setSeatPersona(seatId, personaId)` | 좌석 플레이 스타일 지정 |
| `markSeatError(seatId, code \| null)` | 좌석 모델 오류(`'MODEL_UNSUPPORTED'` 등) 표시 또는 해제 |
| `syncFromHost()` | 각 좌석의 모델, 추론 깊이, 이름을 스테이지에서 다시 읽어요. 페이지를 막 열어 스테이지가 아직 답하지 못하는 좌석은 잠시 뒤 스스로 다시 읽어요. `{ ok }`를 돌려줘요 |
| `seatVars(seatId)` | AI 호출에 쓸 해당 좌석의 `promptVars` 반환 |
| `pickModel(seatId, options?)` | 플레이어가 한 AI 좌석의 모델을 고르게 하고, 그 좌석의 context만 바꿔요. `sdk.capabilities().modelPicker`가 true면 스테이지 기본 모델 선택(시리즈, 회선, 추론 깊이)을 열고, 아니면 컴포넌트 메뉴를 열어요. 메뉴는 시리즈별로 나뉘고 같은 모델의 회선은 모델 아래에 접혀 있어요(`mount()` 없이도 동작). 플레이어의 클릭 안에서 호출하세요. `{ ok, cancelled, seatId, contextId, modelId, modelName, lane, thinkingDepth?, thinkingDepthLabel?, error }`를 반환하고, `thinkingDepth`는 스테이지 기본 선택에서 와요. `{ container?, title?, opener? }` 지원 |
| `randomizeSeatModels()` | 모든 AI 좌석에 모델을 무작위로 배정해요. 모든 시리즈에서 하나씩 고른 뒤에야 시리즈가 겹치고, 회선이 여러 개인 모델도 하나로 세며, `requiresTools`를 설정하면 도구를 호출할 수 없는 모델은 고르지 않아요. `{ ok, picks, error? }`를 반환해요 |
| `clearSeatModels()` | 모든 AI 좌석을 상단 모델 따라가기로 되돌려요 |
| `listModels(seatId)` | 해당 좌석에서 선택 가능한 모델 목록 조회 |
| `createRosterCore`, `groupModels`, `rosterView`, `modelMenuView`, `ROSTER_TEXT`, `rosterLocale`, `rosterCopy` | UI 없는 코어와 보조 함수 |

## 자주 묻는 질문

**화면 상단에서 전체 모델을 바꾸면 AI 좌석별로 골라 둔 모델도 초기화되나요?**
아니요. “따라가기”로 둔 좌석만 새 모델로 바뀌고, 따로 지정한 좌석은 그대로 유지돼요. 다시 따라가게 하려면 해당 좌석의 모델 메뉴 첫 줄(“위 모델 따라가기”)을 고르면 돼요.

**`personas`의 `promptVars`가 플레이어에게 보이나요?**
보이지 않아요. 화면과 접근성 라벨에는 `label`과 `hint`만 쓰이며, `promptVars`는 `seatVars(seatId)`를 통해서만 카드 코드에 전달돼요.

**로비 전체를 마운트하지 않고 실패한 좌석 하나의 모델 선택 메뉴만 띄울 수 있나요?**
네. AI 좌석 `slots`(필요 시 `container: root`와 `defaultActiveBots`)로 인스턴스를 만들고 `game-turn-ux`의 `onSwitchModel`에서 `await roster.pickModel(seatId, { title })`를 호출하면 돼요. `sdk.context.models` 전체 카탈로그를 시리즈별로 보여 주고 그 좌석의 context만 바꿔요.

**특정 좌석의 모델이 실제 호출에서 거부되면 어떻게 알리나요?**
`roster.markSeatError(seatId, 'MODEL_UNSUPPORTED')`를 호출하면 해당 좌석의 모델 칩에 빨간 테두리와 안내 문구가 뜨고, 다른 모델로 바꾸면 자동으로 사라져요.
