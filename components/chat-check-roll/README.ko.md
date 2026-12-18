# 채팅 판정·주사위 굴림 카드

이 컴포넌트(`community/chat-check-roll`)는 텍스트 어드벤처와 TRPG 카드에 결정적 능력치 판정(`d20`, `d100`, `2d6`, 대항 판정·사용자 지정 표)을 더해 줘요. 정보 방화벽 안에서 코드가 먼저 실제 성공 여부를 계산하고(숨겨진 목표치와 발동하지 않은 함정은 스크립트 메모리에만 남김), 주사위 굴림 애니메이션을 보여 준 뒤 검증된 결과 한 줄만 채팅으로 보내 AI가 주사위 눈을 임의로 바꾸거나 봐주는 일을 막아 줘요.

모든 카드 문구는 5개 언어가 기본 내장돼 있으며, 대화 화면의 라이트·다크 테마와 동작 줄이기(`prefers-reduced-motion`) 설정을 자동으로 따라가요.

**언제 쓰나요**: 텍스트 어드벤처나 TRPG 카드에서 시각적 주사위 판정 카드(`d20`, `d100`, `2d6`, 대항 표), 이점·불리 보정, 목표 난이도 비공개 판정이 필요할 때 잘 맞아요. 화면 카드 없이 순수 랜덤 수학 계산(가중치 드롭, 천장 카운트, 카드 덱, 주사위 수식)만 필요하다면 `community/game-rng-kit`을 바로 쓰세요.

![community/chat-check-roll로 렌더링한 보정 내역과 판정 결과가 담긴 주사위 카드](media/preview.webp)

*`community/chat-check-roll`로 렌더링한 보정 내역과 판정 결과가 담긴 주사위 카드*

## 설치

```sh
hearthroom component add community/chat-check-roll --dir my-card
hearthroom media manifest my-card
```

설치하면 `community/game-rng-kit`도 함께 설치되며 `official/game-core`에는 의존하지 않아요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `chat-check-roll`)을 붙여 두세요.

## 최소 예제

```js
const { createCheckRoller } = await import(url('chat-check-roll'));

const roller = createCheckRoller({
  seed: 'antiques-night-1',
  sdk,
  sfx,   // 선택: community/sfx-synth
  juice, // 선택: community/game-juice
});

roller.mount(container, {
  label: '자물쇠 따기',
  system: 'd20',
  stat: 3,
  statLabel: '민첩',
  modifiers: [{ label: '녹슨 픽', value: -1 }],
  dc: 14,
  firewall: true,
  triggers: {
    success: { effect: '자물쇠가 철컥 열려요', stateDelta: { doorOpen: true } },
    failure: { effect: '함정은 발동하지 않았어요' },
    critFailure: { effect: '독침 함정이 발동해요', stateDelta: { hpDelta: -4 } },
  },
}, {
  onRoll: ({ internal }) => applyLocalState(internal.stateDelta),
});

sdk.on('dispose', () => roller.destroy());
```

## API

### `createCheckRoller(options)`와 `mountCheckCard(options)`

`createCheckRoller`는 공유 결정적 난수 스트림, 공개 판정 기록, 마운트된 카드를 한곳에서 관리하며, `mountCheckCard`는 주사위 카드 한 장을 단독으로 마운트해요.

| 매개변수 | 대상 | 필수 | 설명 |
|---|---|---|---|
| `seed`, `rng` | 공통 | 아니오 | 재현 가능한 굴림에 쓰는 시드 문자열 또는 난수 인스턴스 |
| `sdk` | 공통 | 아니오 | 언어 감지, 입력창 초안 채우기, 클릭 시 동기 메시지 전송에 사용해요 |
| `sfx`, `juice` | 공통 | 아니오 | `community/sfx-synth`와 `community/game-juice`를 연결해 판정 단계별 효과음과 타격감을 재생해요 |
| `locale`, `copy` | 공통 | 아니오 | 언어를 지정하거나 `CHECK_ROLL_TEXT`의 문구를 덮어써요 |
| `maxHistory` | `createCheckRoller` | 아니오 | `roller.history`에 보관할 공개 판정 기록 최대 개수 |
| `container` | `mountCheckCard` | 예 | 주사위 카드를 마운트할 대상 DOM 요소 |
| `check`, `resolution` | `mountCheckCard` | 예 | 클릭 시 굴릴 판정 사양, 또는 이미 계산된 판정 결과 |
| `allowReroll`, `fillInput` | `mountCheckCard` | 아니오 | 다시 굴리기 허용 여부, 또는 즉시 전송 대신 `sdk.input`에 초안을 채울지 여부 |
| `onRoll`, `onSend`, `onFill` | `mountCheckCard` | 아니오 | `{ publicResult, promptText, internal }`를 받는 이벤트 콜백 |

### 순수 판정 엔진과 지원 규칙

`resolveCheck(spec, { rng?, seed?, locale?, copy? })`는 DOM을 건드리지 않고 판정을 계산해 `{ publicResult, promptText, internal }`를 반환해요. `formatCheckPrompt(resolution, { locale?, copy?, marginMode? })`는 채팅으로 보낼 다국어 결과 줄을 만들어요(`marginMode`: `'band'`, `'exact'`, `'none'`).

| `spec.system` | 내장 판정 규칙 |
|---|---|
| `'d20'` | `1d20`, 이점 `'advantage'`(`2d20kh1`), 불리 `'disadvantage'`(`2d20kl1`), 자연 20 / 1 대성공·대실패, 선택 `partialMargin` |
| `'d100'` | 하향 백면체 판정. `'regular'`, `'hard'`(1/2), `'extreme'`(1/5) 기준치, `bonusDice` / `penaltyDice`(`0`~`3`), 기능치 `<50`일 때 `96`~`100`·`>=50`일 때 `100` 대실패 |
| `'2d6'` | 구간 판정(`6-` 실패, `7`~`9` 부분 성공, `10+` 성공), 이점(`3d6kh2`), 불리(`3d6kl2`), 선택 `12+` / `2` 대성공·대실패 |
| `'opposed'` | 숨겨진 상대와의 대항 굴림(`opponentExpr` + `opponentStat`) 또는 사용자 지정 구간 표(`table`) |

### 반환 객체 멤버와 상수

| 멤버 / 내보내기 | 설명 |
|---|---|
| `roller.roll(spec)` | 공유 난수 스트림으로 판정을 계산하고 `publicResult`를 `roller.history`에 추가해요 |
| `roller.mount(container, spec, cardOptions?)` | 롤러에 연결된 주사위 카드를 마운트하고 `{ element, roll, result, destroy }`를 반환해요 |
| `roller.formatPrompt(resolution, options?)` | 현재 언어로 판정 결과 문자열을 포맷해요 |
| `roller.destroy()` | 롤러가 관리하는 모든 마운트된 카드를 정리해요 |
| `CHECK_SYSTEMS`, `CHECK_STANCES`, `CHECK_TIERS`, `CHECK_TIER_FEEDBACK`, `CHECK_ROLL_CSS_VARS`, `CHECK_ROLL_TEXT`, `checkRollLocale` | 규칙·결과 단계 상수(`'critSuccess'`, `'success'`, `'partial'`, `'failure'`, `'critFailure'`), 시청각 프리셋 매핑, CSS 변수, 언어 도우미 |

## 자주 묻는 질문

**굴림 합계와 채팅 결과 문구로 숨겨진 `dc` 난이도를 역산할 수 없나요?**
기본값인 `firewall: true`에서는 역산할 수 없어요. 숨겨진 `dc`, `threshold`, `opponentStat`, 사용자 지정 `table`, 발동하지 않은 `triggers`는 `internal`에만 남고(`publicResult`와 `promptText`에는 제외), `marginMode`도 정확한 차이(`'exact'`) 대신 구간 표현(`'band'`)을 써서 목표치를 계산해 낼 수 없어요.

**주사위가 구르는 애니메이션이 게임 난수를 소모해서 리플레이 결과를 바꾸지 않나요?**
바꾸지 않아요. 굴림 애니메이션은 분리된 시각 루프에서 돌아가며 게임 `rng`를 읽지 않아요. `official/game-core` 안에서 쓸 때는 커맨드에서 `resolveCheck(spec, { rng: ctx.rng })`로 먼저 계산한 뒤 `{ resolution }`을 `mountCheckCard`에 넘기세요.

**채팅 전송에 카드 내장 전송 버튼을 쓰는 게 좋은 이유는 무엇인가요?**
`sdk.message.send(promptText)`는 플레이어 클릭 제스처의 동기 흐름 안에서(중간에 `await` 없이) 호출해야 해요. 내장 버튼은 클릭 즉시 동기 호출을 수행하며, 플레이어가 문장을 덧붙인 뒤 보내게 하려면 `fillInput: true`를 넘기면 돼요.

**이 컴포넌트가 직접 AI를 호출하거나 카드의 비공개 설정을 읽나요?**
아니요. 모든 계산은 카드 로컬에서 이루어지며 자체 AI 호출을 하지 않고 비공개 카드 설정이나 Lorebook도 읽지 않아요.
