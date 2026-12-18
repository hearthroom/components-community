# AI 대기 연출 및 오류 복구

`community/wait-stage`는 AI 답변을 기다리는 2~30초의 공백을 단계 안내(`preparing`, `summarizing`, `thinking`, `writing`), 3초 이후 경과 초 표시, 순환 대사, 가벼운 로컬 인터랙션이 있는 대기 무대로 바꿔 줘요. 전체 화면이나 오버레이 카드에서 생성이 실패하면 플랫폼 공식 복구 버튼(재시도, 모델 전환, 경로 전환 등)을 무대 안에 바로 표시하고 클릭 시 `sdk.generation.act`를 동기 호출해요.

모든 대기 연출과 인터랙션은 로컬에서만 동작하며 AI를 호출하지 않고 `game-core` 상태나 난수에도 손대지 않아요. 라이트·다크 테마와 5개 언어(`zh-Hant`, `zh-Hans`, `en`, `ja`, `ko`)를 기본 지원해요.

**언제 쓰나요**: 기본 채팅 목록을 덮는 비주얼 노벨(ADV), 대화 내 미니게임, 전체 화면 AI 게임에서 기다리는 시간을 자연스럽게 채우고 생성 실패 시 무대를 벗어나지 않고 복구하고 싶을 때 적합해요. 이미 `official/game-core`와 `community/game-turn-ux`를 쓰는 카드에서는 복구 버튼을 자동으로 `community/game-turn-ux`에 넘기고 대기 연출만 맡아요. 대기 인터랙션 없이 한 줄 상태 표시줄만 필요하면 `community/game-turn-ux`만 쓰면 돼요.

![community/wait-stage로 렌더링한 AI 대기 무대 화면](media/preview.webp)

*`community/wait-stage`로 렌더링한 AI 대기 무대(요약 단계 경과 초, 커스텀 슬롯, 순환 대사, 로컬 인터랙션 표시)*

## 설치

```sh
hearthroom component add community/wait-stage --dir my-card
hearthroom media manifest my-card
```

둘째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `wait-stage`)을 지정하세요.

## 최소 예제

```js
const { createWaitStage } = await import(url('wait-stage'));

const waitStage = createWaitStage({
  sdk,
  banters: {
    default: ['함교에서 통신 신호를 확인하는 중…', '찻주전자에서 김이 올라오고 있어요.'],
    summarizing: ['이전 장을 요약하고 있어요. 이야기가 길수록 시간이 더 걸려요.'],
  },
  interactions: [
    { id: 'cheer', label: '동료 응원하기', reply: '동료가 환하게 웃으며 손을 흔들었어요!' },
    { id: 'tea', label: '따뜻한 차 따르기', reply: '향긋한 차를 한 잔 따랐어요.' },
  ],
});

const unmount = waitStage.mount(document.querySelector('#wait-slot'), {
  mode: 'card',
});

// 선택: 플레이어가 행동을 보낸 직후 즉시 로컬 반응 연출하기:
// waitStage.start('preparing', { preview: '판정 성공! 함교가 환호하는 중…', previewMs: 2200 });

// 떠날 때 정리:
// unmount(); waitStage.dispose();
```

## API

### `createWaitStage(options)`

대기 무대 컨트롤러를 만들고 동결된 객체를 반환해요.

| 옵션 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `sdk` | 아니오 | `null` | `sdk.generation.get()`, `generation:phase`, `generation:outcome`, `conversation:switch`, `dispose`를 자동 연결 |
| `game` | 아니오 | `null` | 선택적 `official/game-core` 인스턴스(`state`나 `rng`에 손대지 않고 `turn:step` / `turn:done` / `turn:needs-attention`만 반영; 전달 시 `recovery: 'auto'`가 복구 버튼을 자동 비활성화해 `community/game-turn-ux`에 위임) |
| `recovery` | 아니오 | `'auto'` | `wait-stage`가 플랫폼 실패 복구 버튼을 그릴지 여부: `false`는 대기 연출만 수행; `'auto'`는 `game`이 전달되거나 문서에 `community/game-turn-ux`(`.hr-turn-bar`)가 있으면 자동으로 양보해 중복 버튼을 방지 |
| `locale`, `copy` | 아니오 | 자동 | 언어 고정 또는 `WAIT_TEXT` 문구 재정의 |
| `elapsedThresholdSec` | 아니오 | `3` | 경과 초 타이머를 표시하기 시작할 기준 초 |
| `rotateMs` | 아니오 | `3800` | 로컬 대기 대사가 바뀌는 간격(밀리초) |
| `banters` | 아니오 | `[]` | 대사 배열 또는 단계별 맵(`default`, `preparing`, `summarizing`, `thinking`, `writing`) |
| `interactions` | 아니오 | `[]` | 대기 중 누를 수 있는 로컬 인터랙션(`{ id, label, reply?, onTap? }`) |
| `onStateChange(state)` | 아니오 | — | 단계, 경과 초, 대사, 인터랙션 반응, 실패 결과 변경 시 호출 |
| `onInteraction(item, ctx)` | 아니오 | — | 플레이어가 로컬 인터랙션을 눌렀을 때 호출 |

### 메서드 및 내보내기

| 멤버 | 설명 |
|---|---|
| `mount(container, { mode?, renderSlot? })` | 대기 UI(`'card'`, `'overlay'`, `'bar'`)와 선택적 커스텀 연출 슬롯을 마운트하고 해제 함수를 반환 |
| `start(phase?, { since?, preview?, previewMs?, actorLabel? })` | 수동으로 대기 상태 진입(전송 직후 선행 연출에 적합) |
| `setPhase(phase, since?)` / `stop()` | 단계 변경 또는 `idle`로 복귀해 숨김 |
| `setPreview(text, durationMs?)` | 짧은 선행 반응 문구를 보여 준 뒤 순환 대사로 전환 |
| `setOutcome(outcome)` / `dismissOutcome()` | 플랫폼 실패 복구 카드 표시 또는 닫기 |
| `nextBanter()` / `triggerInteraction(id)` | 다음 대사로 넘기거나 로컬 인터랙션 실행 |
| `act(action)` | 클릭 작업 안에서 `sdk.generation.act(action)`을 동기 호출하고 오류 코드를 읽기 쉬운 문구로 변환 |
| `getState()` / `dispose()` | 현재 상태 스냅샷 읽기 또는 모든 타이머·구독 해제 |
| `createWaitStageCore`, `WAIT_PHASES`, `WAIT_TEXT`, `waitLocale`, `phaseCopy`, `mapActionError` | 헤드리스 코어 및 다국어 도우미 |

## 자주 묻는 질문

**`community/game-turn-ux`와 함께 쓸 때 실패 복구 버튼은 누가 그리나요?**
단일 소유 원칙: 카드가 `official/game-core`와 `community/game-turn-ux`를 함께 쓸 때는 **실패 복구 버튼을 `community/game-turn-ux`(및 `community/game-barrier`)가 전담**하고, `community/wait-stage`는 대기 연출만 맡아요. 기본값 `recovery: 'auto'`는 `{ game }`을 넘기거나 같은 문서에 `.hr-turn-bar`가 마운트되어 있으면 복구 버튼을 자동으로 숨기며(`recovery: false` 명시도 가능), 재시도 버튼이 두 벌 생겨 분당 3회 제한을 중복 소모하는 일을 막아 줘요. `game-core`가 없는 메인 대화 ADV 카드에서는 `community/wait-stage`가 공식 복구 버튼을 직접 표시해요.

**복구 버튼이 클릭 안에서 `sdk.generation.act`를 동기 호출해야 하는 이유는 무엇인가요?**
플랫폼은 사용자의 직접 클릭 제스처 밖에서 호출된 `sdk.generation.act`를 `UNAUTHORIZED`로 거부해요. 이 컴포넌트는 `await` 없이 즉시 호출하고 처리 중 중복 클릭을 막아 분당 3회 제한을 지켜요.
