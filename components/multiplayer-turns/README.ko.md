# 온라인 멀티 턴과 카운트다운

멀티플레이 방의 순차 턴과 동시 선택을 공유 마감 시간(`sdk.room.now()`), 시간 초과 기본 동작, 리드 교대 시 중복 실행 방지, 오프라인 개인 요약(`myMissedSteps`), 무인 유휴 자동 일시정지와 함께 관리해요.

턴 진행과 정산만 담당하며 화면은 그리지 않아요. 대기 막대나 오프라인 요약 화면이 필요하면 `community/multiplayer-lobby`와 함께 쓰거나 `snapshot()`으로 직접 그려 주세요.

**언제 쓰나요**: 제한 시간 발언, 동시 투표, 비밀 선택이 있거나 아무도 조작하지 않을 때 진행을 멈춰야 하는 멀티플레이 카드에 맞아요. 턴이 없는 일반 채팅방에는 필요 없어요.

![멀티플레이 밤 턴 화면: 역할별 시점에서 내 차례 안내와 시간 초과 시 자동 선택되기까지의 남은 초를 보여 줘요](media/cover.webp)

*멀티플레이 밤 턴 화면: 역할별 시점에서 내 차례 안내와 시간 초과 시 자동 선택되기까지의 남은 초를 보여 줘요*

## 설치

```sh
hearthroom component add community/multiplayer-turns --dir my-game
hearthroom media manifest my-game
```

카드마다 한 번만 `rules.json`(`pageMode: "sandbox"`, `game-launch`), `welcome.md`(`⟦hearthroom-game-launch⟧`), `assets/game/main.mjs`를 연결하고 미리 보기를 열어요:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`hearthroom` CLI가 처음이라면 [설치 가이드](https://cli.hearthroom.club/guides/install/)를 참고해 주세요.

## 최소 예제

```js
export async function start({ sdk, use }) {
  const { createRoomTurns } = await use('multiplayer-turns');

  const turns = createRoomTurns({
    sdk,
    secretPicks: true,
    defaultAction: () => ({ choice: 'pass' }),
    onStepComplete: (res) => console.log('정산 완료:', res),
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  turns.subscribe((snap) => {
    const sec = Math.ceil((snap.remainingMs?.() ?? 0) / 1000);
    root.textContent = `Step ${snap.stepId ?? '-'} · ${snap.status} · ${sec}초 남음 · 놓친 턴 ${snap.myMissedSteps.length}`;
  });

  if (sdk.capabilities?.().rooms && sdk.room.info() && sdk.room.lead.get()?.self) {
    await turns.startStep({
      mode: 'simultaneous',
      actors: [{ id: 'p1', memberId: sdk.room.info().self }, { id: 'p2', memberId: null }],
      durationMs: 30_000,
    });
  }
}
```

## API

### `createRoomTurns(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `sdk` | 필수 | 샌드박스 SDK(`protocol >= 2`, `capabilities().rooms === true`). |
| `hiddenInfo` | `false` | `hideOffline: true`를 켜서 시간 초과나 대리 여부를 공개 상태에서 숨겨요. |
| `secretPicks` | `false` | 정산 전까지 제출된 선택을 숨겨요. |
| `defaultAction` | `() => null` | 시간 초과 시 리드가 적용하는 기본 동작. |
| `idleRoundsBeforePause` | `1` | 사람 조작이 0건인 라운드가 연속될 때 일시정지하는 기준(`null`/`0`이면 끔). |
| `idlePromptMs` | `15000` | 일시정지 전 안내 유지 시간(ms). |
| `onStepComplete` | — | 스텝 정산 완료 콜백. |
| `keyPrefix` | `'turns'` | 방 데이터 키 접두사(`DEFAULT_KEY_PREFIX`). |

### 주요 메서드

| 메서드 | 호출 가능 | 설명 |
|---|---|---|
| `snapshot()` | 모두 | 플레이어 안전 스냅샷(`stepId`, `status`, `deadlineAt`, `remainingMs(at?)`, `myMissedSteps`, `idleStatus`, `paused`, `canResume`). |
| `leadState()` | 리드만 | 실제 `sources`를 포함한 리드 기기의 전체 상태(비리드는 `null`). |
| `startStep(spec)` | 리드만 | `'sequential'` 또는 `'simultaneous'` 스텝 시작(일시정지 중에는 `ROOM_PAUSED`). |
| `submit(action, opts?)` | 행동자 | `to: 'lead'`로 본인 선택 전송. |
| `submitForAi(actorId, action, opts?)` | 리드만 | 대리 좌석의 선택 전송(일시정지 중에는 `ROOM_PAUSED`). |
| `completeRound()` / `updateActorOwner()` | 리드만 | 라운드 종료 유휴 평가 및 스텝 도중 담당 변경. |
| `resume()` | 참가자 모두 | 누가 눌렀는지 알리지 않고 일시정지를 해제해요. |
| `clearRecap()` / `reset()` / `tick()` / `subscribe(fn)` / `destroy()` | 각 기능별 | 요약 초기화, 리셋, 틱, 구독, 정리. |

## 오류 처리

| 코드 | 원인과 처리 |
|---|---|---|
| `NOT_IN_ROOM` | 방 밖에서 호출했어요. `sdk.room.info()`를 먼저 확인해 주세요. |
| `NOT_ALLOWED` | 비리드가 `startStep()`이나 `submitForAi()`를 호출했어요. |
| `ROOM_PAUSED` | 일시정지 상태에서 시작/대리 제출을 시도했어요. `resume()`을 기다려 주세요. |

## 제한 및 자주 묻는 질문

**마감 직전에 리드가 끊기면 타이머가 다시 시작되나요?**
아니요. 새 리드가 공유 데이터에 저장된 동일한 `deadlineAt`을 이어받아 `ifVersion`으로 한 번만 정산해요.

**제출하는 순간 연결이 끊겨 마감이 지난 뒤에 돌아오면 어떻게 되나요?**
그 스텝은 이미 시간 초과나 대리로 정산되며, 리드가 본인 전용 `myMissedSteps`에 `{ reason: 'missed-deadline', lateSubmit: true, attemptedAction }`을 기록해 늦게 도착했음을 화면에 알릴 수 있어요.

**사람 입력을 `turns.submit` 대신 `sdk.room.send`로 직접 보낸다면?**
`idleRoundsBeforePause: null`을 넘겨 자동 일시정지를 꺼 주세요.
