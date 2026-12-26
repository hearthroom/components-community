# 온라인 멀티 좌석 관리

멀티플레이 방에서 좌석 배정, 시작 시 빈자리 채우기, 관전자 착석·다음 판 예약, 오프라인 시 대리와 다음 턴 복귀를 관리해요. 좌석 상태를 바꾸고 카드에 알려줄 뿐 모델은 호출하지 않아요. 대리 좌석의 행동은 카드가 정해요.

**언제 쓰나요**: 좌석이 있는 멀티플레이 카드, 빈자리 보충이나 관전자가 필요한 카드, 누가 나갔는지 숨겨야 하는 정체 은닉 카드(`hiddenInfo: true`)에 맞아요. 좌석 없는 단체 채팅방은 `community/multiplayer-chat`만 쓰면 돼요.

![6인 멀티플레이 방에서 방장 혼자 있을 때부터 친구들이 차례로 착석해 전원 모여 시작할 때까지의 좌석 상태](media/cover.webp)

*6인 멀티플레이 방에서 방장 혼자 있을 때부터 친구들이 차례로 착석해 전원 모여 시작할 때까지의 좌석 상태*

## 설치

```sh
hearthroom component add community/multiplayer-seats --dir my-game
hearthroom media manifest my-game
```

카드마다 한 번만 `rules.json`(`pageMode: "sandbox"` 및 `game-launch` 규칙), `welcome.md`(`⟦hearthroom-game-launch⟧`), `assets/game/main.mjs`를 연결한 뒤 아래 명령으로 미리 보기를 열어요:

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`hearthroom` CLI가 처음이라면 [설치 가이드](https://cli.hearthroom.club/guides/install/)를 참고해 주세요.

## 최소 예제

**1. 카드를 만들고 컴포넌트를 설치해요.**

```sh
hearthroom game init my-game --engine dom --language ko
hearthroom component add community/multiplayer-seats --dir my-game
```

**2. `my-game/assets/game/main.mjs`를 작성해요.**

```js
export async function start({ sdk, use }) {
  const { createRoomSeats } = await use('multiplayer-seats');

  const seats = createRoomSeats({
    sdk,
    count: 6,
    hiddenInfo: true,
    handback: 'next-turn',
  });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  seats.subscribe((snap) => {
    root.textContent = snap.seats
      .map((s) => `${s.seatId}: ${s.kind === 'human' ? s.name : s.kind}`)
      .join(' | ');
  });

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await seats.sit();
    await seats.lock({ aiFill: true });
  }
}
```

## API

### `createRoomSeats(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `sdk` | 필수 | 샌드박스 SDK(`protocol >= 2`, `capabilities().rooms === true`). |
| `count` / `seatIds` | `6` / `seat_1..N` | 좌석 수 또는 좌석 ID 목록. |
| `hiddenInfo` / `hideOffline` | `false` | 다른 플레이어의 `snapshot()`에서 오프라인·대리 상태를 숨겨요. |
| `aiFill` | `true` | `lock()` 시 빈자리를 대리 좌석(`kind: 'ai'`)으로 채워요. |
| `takeoverOnOffline` | `true` | 유예 시간 후 오프라인 좌석을 대리로 바꿔요. |
| `handback` | `'next-turn'` | `'next-turn'`은 `applyReturns()` 시점에 복귀, `'immediate'`는 즉시 복귀. |
| `keyPrefix` | `'seats'` | 방 데이터 키 접두사(`DEFAULT_KEY_PREFIX`). |

### 주요 메서드

| 메서드 | 호출 가능 | 설명 |
|---|---|---|
| `snapshot()` | 모두 | 플레이어 안전 스냅샷(`seats[]`, `spectators[]`, `selfTakeover`, `selfPendingReturn`, `rematch`). |
| `leadState()` | 리드만 | 실제 `control`을 포함한 리드 기기의 전체 좌석 상태(비리드는 `null`). |
| `sit(seatId?)` / `stand()` | 참가자 | 열린 로비에서 착석·이석해요. |
| `lock({ aiFill? })` / `unlock()` | 방장·리드 | 시작 시 좌석을 잠그거나 해제해요. |
| `applyReturns()` | 리드만 | 턴 경계에서 복귀 대기 중인 플레이어에게 조작을 돌려줘요. |
| `queueForNextRound(want)` | 관전자 | 다음 판 착석 대기를 예약·취소해요. |
| `wantRematch(want)` / `startRematch()` / `followRematch()` | 참가자·방장 | 재대결 희망 집계와 다음 방 이동을 처리해요. |
| `subscribe(fn)` / `destroy()` | 모두 | 상태 구독과 정리. |

## 오류 처리

| 코드 | 원인과 처리 |
|---|---|
| `NOT_IN_ROOM` | 방에 들어가기 전이거나 방이 끝났어요. `sdk.room.info()`를 먼저 확인해 주세요. |
| `NOT_ALLOWED` | 비리드가 `applyReturns()`를 호출하는 등 권한이 없어요. |
| `SEAT_TAKEN` / `SEAT_LOCKED` | 이미 찬 자리이거나 잠긴 테이블이에요. 최신 `snapshot()`으로 갱신해 주세요. |

## 제한 및 자주 묻는 질문

**`hideOffline: true`여도 본인에게는 대리 안내가 보이나요?**
네. `selfTakeover`와 `selfPendingReturn`은 본인 전용 키에만 기록되어 다른 참가자에게는 보이지 않아요.

**게임 도중 리드가 끊기면 좌석 상태가 초기화되나요?**
아니요. 새 리드가 `<keyPrefix>.lead`에서 그대로 이어받아요.

**관전자가 다음 판에 참여하고 싶으면 어떻게 하나요?**
관전자가 `queueForNextRound(true)`를 호출해 두면, 방장이 `startRematch()`로 다음 방을 열 때 대기 순서대로 우선 착석해요.
