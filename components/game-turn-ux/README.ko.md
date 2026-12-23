# AI 턴 상태 표시줄

이 컴포넌트(`community/game-turn-ux`)는 AI 턴의 모든 상태(생각 중, 입력 부족, 대기 카운트다운, 포인트 부족, 도구 미지원 모델, 진행 확인, 진행 잠금, 실패)를 콘텐츠 맨 위 상태 표시줄로 보여 줘요. 대기 상태(`ready`)에서는 숨겨지고, 활성화되면 한 문장으로 현재 상황을 알리며 상황에 맞는 버튼(수동 확인 시 “진행 확인”, 재시도 가능한 실패 시 “다시 시도”, 모델 변경 경로가 있을 때 “모델 변경”, `onSkip`을 넘기면 “건너뛰기”)을 자동으로 띄워요.

표시줄에는 금액을 적지 않고 실제 차감 내역은 화면 위쪽 ‘기록’에서 확인해요. 5개 언어가 기본 내장돼 있으며 색상은 대화 페이지 테마를 자동으로 따라가요.

**언제 쓰나요**: AI 단계가 있고 진행 중, 카운트다운, 실패 안내를 깔끔하게 보여 주고 싶은 게임 카드에 잘 맞아요. `official/game-core`와 함께 쓰며 AI 호출이 없는 카드에는 필요 없어요.

![community/game-turn-ux로 콘텐츠 상단에 표시한 AI 턴 상태 표시줄](media/preview.webp)

*`community/game-turn-ux`로 콘텐츠 상단에 표시한 AI 턴 상태 표시줄*

## 설치

```sh
hearthroom component add community/game-turn-ux --dir my-game
hearthroom media manifest my-game
```

설치하면 `official/game-core`도 함께 들어가요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `turn-ux`)을 붙여 두세요.

## 최소 예제

```js
const { createTurnUx } = await import(url('turn-ux'));

const turnUx = createTurnUx({
  game,
  sdk,
  barrier: true,                                      // community/game-barrier와 함께 쓸 때 잠금 표시 중복 방지
  onStatusChange: (state) => {
    playButton.disabled = ['running', 'needs_reconcile', 'locked', 'rate_limited'].includes(state.status);
  },
  onSwitchModel: () => roster.pickModel(currentSeatId), // 선택: 실패한 좌석 모델만 변경
  onSkip: () => playRulebookFallback(currentSeatId),    // 선택: 생략하면 “건너뛰기” 버튼 숨김
});

const removeBanner = turnUx.renderBanner(document.querySelector('#content'));

playButton.onclick = async () => {
  await turnUx.execute(steps).catch(() => {});
};

// 나갈 때 정리: removeBanner(); turnUx.dispose();
```

## API

### `createTurnUx(options)`

턴 상태 컨트롤러를 만들고 동결 객체를 반환해요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `game` | 예 | — | `official/game-core`로 만든 게임 인스턴스 |
| `sdk` | 아니오 | `null` | 플레이어 언어 감지에 사용 |
| `barrier` | 아니오 | `false` | `community/game-barrier`와 함께 쓸 때 `true`로 두면 잠금·초기 확인을 중복 표시하지 않아요 |
| `onStatusChange(state)` | 아니오 | — | 상태가 바뀔 때마다 호출(카드 기본 버튼 활성/비활성 전환용) |
| `onSwitchModel(state)` | 아니오 | — | “모델 변경” 클릭 시 호출(예: `community/ai-player-roster`의 `roster.pickModel(seatId)`) |
| `onSkip(state)` | 아니오 | — | 실패 상태의 “건너뛰기” 버튼 훅. 넘기지 않으면 버튼이 표시되지 않으며, `false`를 반환하면 실패 안내를 유지해요 |
| `onOpenSlots()` | 아니요 | — | 저장 칸 사용 시 빈 칸이 1칸 이하가 되면 턴 사이에 상태 표시줄로 한 번 알리고, "저장 보기" 버튼이 이 함수를 호출합니다. 여기서 저장 화면을 여세요. 칸이 모두 차서 멈춘 턴에도 같은 버튼이 나옵니다 |
| `autoRetry` | 아니요 | `2` | AI 단계가 실패했을 때 플레이어에게 묻기 전에 자동으로 다시 시도하는 횟수(1초, 3초 뒤)예요. `{ attempts, delaysMs }`도 받고, `0`이면 꺼져요. 포인트 부족, 도구 미지원 모델, 거절된 단계는 자동으로 다시 시도하지 않아요 |
| `autoCheck` | 아니요 | `true` | 페이지를 열거나 화면으로 돌아오거나 연결이 복구됐을 때 확인을 기다리는 단계가 있으면, 표시줄이 스스로 확인하고 그 턴을 끝까지 이어 가요. 다음 턴은 시작하지 않아요. `false`면 플레이어가 직접 눌러요. game-core 1.9.8이 필요해요 |
| `dismissible` | 아니오 | `true` | 자동 진행 테이블 카드는 `false`로 닫기 버튼을 숨길 수 있어요 |
| `locale`, `copy` | 아니오 | 자동 감지 | 언어 지정 또는 `TURN_TEXT` 문구 일부 덮어쓰기 |
| `errorPrefix` | 아니오 | `'HR'` | 오류 코드 접두사. `'WG'`이면 `WG-SAVE-FULL`로 표시 |

### 반환 객체와 기타 내보내기

| 멤버 | 설명 |
|---|---|
| `renderBanner(container)` | `container` 맨 위에 상태 표시줄을 붙이고 제거 함수를 반환해요 |
| `renderSlots(container, { onClose, label })` | `{ slots: true }`로 만든 게임용입니다. 저장 화면(목록, 저장, 불러오기, 새 게임, 삭제. 바꾸거나 지우기 전에 확인)을 `container`에 그리고 제거 함수를 반환합니다 |
| `execute(steps)` | AI 단계를 실행하고 진행과 결과에 따라 표시줄을 자동 갱신해요. `game.turn.run`이 예외를 던지면 표시줄을 먼저 갱신한 뒤 예외를 다시 던져요 |
| `stop()` | 카드에 직접 만든 중지 버튼용이에요(game-core 1.7.0 이상 필요). 보내는 중인 호출, 자동 재시도 전 대기, 카운트다운을 멈춰요. 정산이 끝날 때까지 표시줄에 "중지하는 중…"이 나와요. 플레이어가 조작하기 전에는 아무것도 보내지 않아요. 기본 동작으로 단계가 끝난 경우가 아니면 "다시 시도"를 보여 줘요. 진행 중인 것이 없으면 `false`를 돌려줘요 |
| `retry()` | `game.turn.retry()`로 같은 턴의 실패 단계를 안전하게 재시도해요 |
| `switchModel()` | `onSwitchModel(state)` 또는 호스트 모델 선택기를 열어요 |
| `skip()` | 실패 상태에서 `onSkip(state)`를 호출하고 `false`가 아니면 표시줄을 닫아요 |
| `recheck()` | 결과를 알 수 없는 단계(`state.canRecheck`)에서만 동작해요. 게임이 갖고 있는 단계는 확인하고, 보관된 실패 턴에서는 “다시 시도”를 보여 줘요. 그 밖의 경우에는 표시줄을 `ready`로 되돌리니, 카드는 평소처럼 다음 턴을 시작하면 돼요. game-core는 보내기 전에 좌석을 먼저 확인해요. 결과를 알 수 없는 단계에는 “건너뛰기”를 띄우지 않아요 |
| `saveAgain()` | `state.unsaved`(`{ reason: 'full' \| 'write', saving? }`, 어떤 상태에도 붙을 수 있어요)일 때: 방금 턴은 유효하지만 아직 저장되지 않았어요. 게임이 자동으로 다시 저장하고, 상태 표시줄은 턴 사이에 안내와 "다시 저장"을 보여 줘요. 저장되면 `true`를 반환해요. 저장되기 전에 플레이어가 시작한 다음 단계는 보내지 않을 수 있어요. 상태 표시줄이 알려 주고, 저장된 뒤 플레이어가 다시 시도할 수 있어요. `state.savesWaiting`은 쓰기가 플랫폼의 횟수 제한을 기다리는 중이라는 뜻이에요. game-core 1.10.0이 필요해요 |
| `reconcile()` | 미확인 단계를 네트워크로 확인(“진행 확인” 버튼을 눌렀을 때 호출. 표시줄이 스스로 하기도 해요. `autoCheck` 참고). 확인되면 같은 턴에서 확실히 보내지 않은 다음 단계들이 이어서 진행되고 평소처럼 차감돼요. 하나라도 불확실하면 멈추고 “다시 시도”를 보여 줘요 |
| `refresh()` | 네트워크 요청 없이 로컬 게임 상태로 표시줄을 다시 계산해요 |
| `setInvalid(message?)`, `clearInvalid()` | 카드 자체 입력 부족 안내 표시 또는 해제 |
| `dismiss()` | 실패 안내를 닫고 `ready`로 돌아가요 |
| `getState()`, `getRunLog()` | 현재 상태 객체 또는 실행 기록 반환 |
| `dispose()` | 카운트다운 타이머 중지 및 리스너 해제 |
| `reportText()` | 현재 실패의 오류 보고서 텍스트(실패가 없으면 빈 문자열). 카드 자체 보고 양식에 넣을 수 있어요 |
| `createTurnUxCore`, `STATUSES`, `chargeOf`, `TURN_TEXT`, `turnLocale`, `TURN_ERRORS`, `errorCode`, `VERSION` | UI 없는 코어와 보조 함수 |

## 오류 코드

실패하면 상태 바에 "오류 코드 HR-…" 줄이 추가되고, 펼치면 오류 상세와 "오류 보고서 복사"가 나와요. 보고서에는 코드, 실패한 단계와 좌석 라벨, 플랫폼이 돌려준 코드, 예외 메시지(줄임), 대화 모델 이름, 컴포넌트 버전과 시간만 들어가고 게임 상태·입력·모델 답변은 들어가지 않아요. `errorPrefix`로 `HR`을 직접 정한 접두사(A–Z, 0–9, 최대 8자)로 바꿀 수 있어요. `community/game-barrier` 패널도 같은 코드를 써요. 실패를 표시하는 동안 `getState().error`는 `{ key, code, step, actorLabel, raw, reason, sent, name, message, attempts }`예요.

| 코드 | 의미 | 다시 시도 버튼 |
|---|---|---|
| `HR-SAVE-FULL` | 이 게임의 저장 공간에 다음 단계가 들어가지 않음 | 없음 |
| `HR-SAVE-WRITE` | 보내기 전 저장 실패(빈도 제한, 네트워크) | 있음 |
| `HR-SLOTS-FULL` | 저장 칸이 모두 사용 중 | 있음("저장 보기"도 표시, 하나를 지우면 자동으로 한 번 다시 시도) |
| `HR-SLOT-BUSY` | 이 칸에 정산을 기다리는 단계가 있음 | 없음 |
| `HR-SLOT-UNREADABLE` | 칸을 읽을 수 없음(손상, 또는 더 새로운 버전에서 저장) | 없음 |
| `HR-SAVE-OFF` | 저장 기능을 쓸 수 없음 | 있음 |
| `HR-AI-OFF` | AI 기능(contexts)을 쓸 수 없음 | 있음 |
| `HR-NOT-READY` | 게임을 아직 불러오지 않았거나 끝나지 않은 턴이 먼저 | 있음 |
| `HR-BUSY` | 다른 턴이나 복원이 진행 중 | 있음 |
| `HR-SWITCHED` | 보내기 전에 대화가 바뀜 | 없음 |
| `HR-NOT-SENT` | 다른 이유로 보내기 전에 멈춤 | 있음 |
| `HR-NO-CREDITS` | 포인트 부족 | 있음 |
| `HR-STEP-COST` | 카드의 턴당 설정보다 포인트가 더 필요함 | 없음 |
| `HR-CHATS-FULL` | 이 대화의 AI 캐릭터 또는 기록이 가득 참 | 있음 |
| `HR-CONTEXT-FULL` | AI 자리의 기록이 선택한 모델이 읽을 수 있는 길이를 넘음(이벤트 스트림 기록) | 없음("모델 변경"과, 새로 시작할 수 있는 "저장 보기" 표시) |
| `HR-RATE` | 호출이 너무 잦음(카운트다운 후 재시도) | 있음 |
| `HR-MODEL-TOOLS` | 현재 모델이 도구를 지원하지 않음 | 있음 |
| `HR-AI-UNAVAILABLE` | 이 AI 컨텍스트를 찾을 수 없거나 꺼져 있음 | 있음 |
| `HR-CONFLICT` | 이 단계가 플랫폼의 기록과 맞지 않음 | 있음 |
| `HR-EXPIRED` | 이번 라운드 배치가 닫히거나 만료됨 | 있음 |
| `HR-SIGNED-OUT` | 로그인 만료 | 없음 |
| `HR-MSG-NOT-SENT` | 메인 대화 단계를 보내지 못함 | 있음 |
| `HR-AI-NO-MOVE` | 모델이 지정한 도구를 부르지 않음 | 있음 |
| `HR-AI-BAD-MOVE` | 도구 이름·인수·규칙 검사 실패 | 있음 |
| `HR-AI-TOO-LONG` | 출력이 길이에 도달해 잘림 | 있음 |
| `HR-AI-FAILED` | 아무 내용도 받지 못한 채 호출이 끝남(시간 초과인지는 알 수 없음) | 있음 |
| `HR-LINE-DOWN` | AI 모델의 회선을 지금은 쓸 수 없고 아무 내용도 받지 못함. “모델 변경”이 맨 앞에 표시됨 | 있음 |
| `HR-AI-CUT-OFF` | 답변 일부를 받은 뒤 호출이 끊김 | 있음 |
| `HR-AI-STOPPED` | 호출이 중지됨: 플레이어가 AI 호출 패널에서 중지했거나, 대화를 되돌리거나 분기할 때 플랫폼이 중지함. 자동으로 다시 보내지 않음 | 있음 |
| `HR-AI-BLOCKED` | 콘텐츠 규정으로 중단 | 있음 |
| `HR-NO-RECORD` | 이 단계의 기록이 없음(보낸 증거 없음) | 있음 |
| `HR-NETWORK` | 서버가 응답하지 않음. 다시 시도는 먼저 이 단계를 확인하고, 끝나지 않았을 때만 다시 보냄 | 있음 |
| `HR-UNKNOWN` | 보냈지만 결과를 모름 | 있음 |
| `HR-CARD-UPDATED` | 실패 후 카드가 이 단계를 바꿈 | 없음 |
| `HR-CARD-ERROR` | 카드의 계획이나 인수가 거부됨 | 없음 |
| `HR-NEWER-SAVE` | 다른 페이지에 더 새 진행이 있음 | 없음 |
| `HR-SAVE-UNCHECKED` | 진행을 확인할 수 없음 | 없음 |
| `HR-SLOT-CHANGED` | 읽은 뒤 다른 페이지가 이 칸에 저장함 | 없음 |
| `HR-UNSAVED` | 마지막 저장 이후의 유료 턴을 되돌릴 수 없음 | 없음(대신 "저장한 곳부터 계속") |
| `HR-OTHER` | 표에 없는 코드(보고서에 원래 코드 포함) | 있음 |

## 자주 묻는 질문

**페이지를 열자마자 자동으로 네트워크에 연결해 미완료 턴을 확인하나요?**
페이지를 떠날 때 답변을 기다리던 단계가 있으면 확인해요. 확인 자체는 차감되지 않아요. 그 단계가 끝났다면 같은 턴에서 아직 보내지 않은 단계가 이어지고 평소처럼 차감돼요. 결과가 여전히 불확실하거나, 단계가 실패·중지됐거나, 다음 단계가 메인 채팅 메시지이거나, 같은 브라우저의 다른 탭이 그 턴을 진행 중이거나, 다른 기기에서 시작한 턴이면 플레이어에게 맡겨요. `autoCheck: false`로 끌 수 있어요.

**`community/game-barrier`와 함께 쓰면 표시줄이 겹치지 않나요?**
겹치지 않아요. `barrier: true`를 넘기면 잠금 표시가 중복되지 않으며, 상태 표시줄 컨테이너가 `game-barrier`의 `root` 안에 있으면 `game-barrier` 안내 바가 뜰 때 자동으로 아래로 내려가요.

**실패 안내는 자동으로 사라지나요?**
사라지지 않아요. 플레이어가 닫기 버튼을 누르거나 다음 행동을 시작할 때까지 유지돼요.

**“건너뛰기”를 누르면 상태 표시줄이 AI 대신 자동으로 수를 두나요?**
아니요. 컴포넌트는 대신 두지 않아요. `onSkip`을 넘기지 않으면 버튼 자체가 보이지 않으며, 넘겼을 때 카드가 직접 규칙 대리나 턴 건너뛰기를 처리해요.

**차감 포인트 금액을 표시줄에 보여 주지 않는 이유는 무엇인가요?**
실제 차감 내역은 상단 ‘기록’ 한 곳에서만 안내해요. 표시줄은 차감되지 않은 게 확실할 때만 그 사실을 알리고, 그 외에는 상단 ‘기록’을 안내해요.

**AI가 실패하면 자동으로 다시 시도하나요?**
네. 업스트림 오류, 시간 초과, 연결 끊김, 수정 후에도 도구 호출이 없을 때 상태 표시줄에 "다시 시도 중(1번째)…"을 보여 주고 자동으로 다시 시도해요(기본 최대 2번). 그래도 실패하면 그때 "다시 시도" "모델 변경" "건너뛰기"를 보여 줘요. `game.turn.retry()`를 쓰기 때문에 이미 반영된 결과가 두 번 반영되지 않고, 시도마다 실제 사용량대로 과금돼요. `autoRetry: 0`으로 끌 수 있어요. 플레이어가 중지한 호출은 자동으로 다시 시도하지 않아요. 수정 중에 누른 중지는 game-core 1.6.0부터 인식해요.
