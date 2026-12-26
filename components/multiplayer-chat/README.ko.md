# 온라인 멀티 채팅 기록

멀티플레이 방의 채팅 기록을 순서대로 중복 없이 유지하고, 재연결·늦은 입장 시 누락된 메시지를 자동 보충하며, 안 읽은 메시지 구분선(`firstUnreadSeq`), 리드 검증 대리 메시지 구분, 플랫폼 규칙과 동일한 안전 URL 분리를 제공해요.

메시지 상태만 관리하며 화면은 그리지 않아요. `snapshot().messages`로 원하는 채팅 화면을 그려 주세요.

**언제 쓰나요**: 단체 채팅, 대기실 채팅, 플레이어 대화가 있는 멀티플레이 카드(`multiplayer-seats`, `multiplayer-turns` 없이 단독 사용 가능). 싱글플레이 대화 변수 동기화는 `community/chat-state-sync`를 써 주세요.

![멀티플레이 방의 그룹 채팅 화면: 캐릭터와 각 플레이어의 대화를 순서대로 보여 주고, 개인 힌트와 입력 중 상태도 표시돼요](media/cover.webp)

*멀티플레이 방의 그룹 채팅 화면: 캐릭터와 각 플레이어의 대화를 순서대로 보여 주고, 개인 힌트와 입력 중 상태도 표시돼요*

## 설치

```sh
hearthroom component add community/multiplayer-chat --dir my-game
hearthroom media manifest my-game
```

카드마다 한 번만 `rules.json`(`pageMode: "sandbox"`, `game-launch`), `welcome.md`(`⟦hearthroom-game-launch⟧`), `assets/game/main.mjs`를 연결해 주세요. 처음이라면 [설치 가이드](https://cli.hearthroom.club/guides/install/)를 참고하세요.

## 최소 예제

```js
export async function start({ sdk, use }) {
  const { createRoomChat, tokenizePlainTextLinks } = await use('multiplayer-chat');

  const chat = createRoomChat({ sdk, persist: false });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  chat.subscribe((snap) => {
    root.textContent = snap.messages
      .map((m) => `#${m.seq} ${m.speaker}: ${m.text}`)
      .join('\n');
  });

  if (sdk.capabilities?.().rooms && sdk.room.info()) {
    await chat.send('안녕하세요!');
    console.log(tokenizePlainTextLinks('https://sukisuki.ai/guide', ['sukisuki.ai']));
  }
}
```

## API

### `createRoomChat(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `sdk` | 필수 | 샌드박스 SDK(`protocol >= 2`, `capabilities().rooms === true`). |
| `namespace` | `'chat'` | 메시지 네임스페이스(`DEFAULT_NAMESPACE`). |
| `persist` | `true` | 멀티플레이 방 안에서는 개인 저장 보호를 위해 `sdk.save` 쓰기가 차단되므로 `false`로 넘겨 주세요. |
| `maxMessages` | `500` | 메모리 보관 최대 개수. |
| `isBlocked` / `filter` | — | 차단 판별 및 사용자 지정 필터. |

### 주요 내보내기 및 메서드

| 이름 | 설명 |
|---|---|
| `snapshot()` | `{ roomCode, selfId, messages[], lastSeq, readSeq, unreadCount, firstUnreadSeq, roomEnded }`. |
| `send(text, opts?)` | `sdk.room.send({ text })`로 전송해 플랫폼 검열·신고·차단을 적용해요. |
| `sendAsLead(text, opts?)` | 리드 전용 시스템·대리 메시지(서버 `m.lead === true` 검증, `aiTakeover: true`일 때 `reportableHuman: false`). |
| `catchUp()` / `markRead(seq?)` | 재연결 시 누락 메시지 보충 및 미읽음 구분선 해제. |
| `tokenizePlainTextLinks(text, ownHosts?)` / `extractUrlSpans(text, ownHosts?)` | 플랫폼 방 텍스트 규칙과 동일한 경계로 URL을 분리해요. |
| `subscribe(fn)` / `destroy()` | 구독과 정리. |

## 오류 처리

| 코드 | 원인과 처리 |
|---|---|
| `NOT_IN_ROOM` | 방 밖에서 호출했어요. |
| `NOT_ALLOWED` | 비리드가 `sendAsLead()`를 호출했어요. |
| `RATE_LIMITED` / `CONTENT_BLOCKED` | 속도 제한 또는 검열 차단. 입력창 초안을 유지해 수정·재시도할 수 있게 해 주세요. |

## 제한 및 자주 묻는 질문

**`to: 'lead'` 비공개 명령이 채팅 목록에 섞이나요?**
아니요. 리드 기기에서도 `to === 'lead'` 게임 동작이나 다른 컴포넌트의 내부 데이터(`data.$part`)는 채팅 목록에 섞이지 않아요.

**방 안에서 `sdk.save`에 채팅을 저장할 수 있나요?**
아니요. 방에 들어간 페이지에서는 방 내용이 개인 싱글플레이 저장에 섞이거나 덮어쓰지 않도록 `sdk.save` 쓰기가 막혀 있어요. `persist: false`를 전달해 주세요.

**평소 온라인 채팅 중에 `firstUnreadSeq`가 `null`인 이유는 무엇인가요?**
재연결이나 늦은 입장으로 놓친 메시지를 채워 넣었을 때만 첫 안 읽은 메시지를 가리켜 구분선을 그릴 수 있게 해 줘요. `markRead()`를 호출하면 지워져요.
