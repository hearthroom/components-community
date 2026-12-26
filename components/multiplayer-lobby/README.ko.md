# 온라인 멀티 대기실

친구와 함께 하는 카드에 필요한 게임 전후 화면이에요. 처음의 버튼 두 개, 자리와 초대가 있는 대기실, 재연결 안내, 돌아오기를 기다리는 카운트다운, 자리를 비운 동안 대신 한 행동을 보여줘요. 자리와 차례는 `community/multiplayer-seats`와 `community/multiplayer-turns`가 관리하고, 규칙과 게임 화면은 카드가 정해요.

**언제 쓰나요:** 여러 사람이 한 방에서 하는 카드에 써요. 혼자 하는 카드에는 필요 없어요.

![대기실의 세 가지 화면이에요. 방을 막 열었을 때, 네 명이 자리에 앉았을 때, 그리고 다시 연결하는 중일 때예요.](media/cover.webp)

*대기실의 세 가지 화면이에요. 방을 막 열었을 때, 네 명이 자리에 앉았을 때, 그리고 다시 연결하는 중일 때예요.*

## 설치

```sh
hearthroom component add community/multiplayer-lobby --dir my-card
hearthroom media manifest my-card
```

## 최소 예제

```js
const { createRoomSeats } = await use('multiplayer-seats');
const { createRoomUi } = await use('multiplayer-lobby');
const seats = createRoomSeats({ sdk, count: 6 });
const ui = createRoomUi({ sdk, seats, capacity: 6, sizes: [6, 8, 12] });
ui.mount(document.querySelector('#before'), { title: '내 게임', onAlone: startAlone });
ui.mountStrip(document.querySelector('#strip'));
ui.subscribe((view) => { if (view.phase === 'play') showGame(); });
```

`#before`에는 게임 전 화면이 모두 들어가고, 시작하면 스스로 숨어요. `mountHold`와 `mountRecap`에는 `community/multiplayer-turns`가 필요해요. 색과 모서리는 페이지를 따르며 `--hr-room-*` 변수로 바꿔요.

## 자주 묻는 질문

**연결이 끊긴 걸 누가 볼 수 있나요?** 처음 3초는 아무도 못 봐요. 그 뒤 본인 화면에 한 줄이 나오고, 친구에게는 프로필이 흐리게 보여요. 접속 상태를 숨기면 친구 화면은 전혀 바뀌지 않아요.

**자리 모양을 직접 그릴 수 있나요?** 네. `seatArt(seat, document)`가 자리마다 이미지 주소나 요소를 돌려주면 돼요.

**시작한 뒤에도 들어올 수 있나요?** `openSeats: true`와 직접 만든 `onStart`, `started`를 넘기세요.
