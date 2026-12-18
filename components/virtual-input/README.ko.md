# 터치·키보드 조작

이 컴포넌트(`community/virtual-input`)는 하나의 동작 정의로 모바일 터치와 PC 키보드·마우스 입력을 함께 처리해요. 이동 스틱, 액션 버튼, 스와이프, 포인터 동작을 선언하면 모바일에는 가상 조이스틱과 버튼을, PC에는 접을 수 있는 키 안내 카드를 띄우고, 조작 설정 화면(방식 전환, 플로팅·고정 스틱, 주로 쓰는 손, 키 변경과 충돌 맞바꾸기)까지 제공해요.

모든 UI 문구는 5개 언어(번체·간체·영·일·한)를 기본 내장하며 색상은 대화 페이지 테마에 자동으로 맞춰져요.

**언제 쓰나요**: 모바일과 PC에서 모두 플레이하며 조이스틱, 액션 버튼, 키보드 단축키가 필요한 액션·실시간·보드게임 카드에 잘 맞아요. 일반 버튼 클릭만으로 끝나는 게임에는 필요 없어요.

![community/virtual-input으로 표시한 가상 조이스틱과 터치 액션 버튼](media/preview.webp)

*`community/virtual-input`으로 표시한 가상 조이스틱과 터치 액션 버튼*

## 설치

```sh
hearthroom component add community/virtual-input --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않아요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `virtual-input`)을 붙여 두세요.

## 최소 예제

```js
const { createVirtualInput } = await import(url('virtual-input'));

const input = createVirtualInput({
  container: document.querySelector('#stage'),
  storageKey: 'my-game-controls',
  sdk,
  actions: {
    move: {
      type: 'axis2d', label: '이동', touch: 'joystick',
      keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
      altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
    },
    fire: { type: 'button', label: '발사', touch: { kind: 'button', slot: 'primary' }, keys: ['Space'] },
  },
});

// 게임 루프에서 읽기:
const { x, y } = input.axis('move');
if (input.pressed('fire')) shoot();

// 조작 설정 열기(보통 상단 바 설정 버튼에 연결):
settingsButton.onclick = () => input.openSettings();
// 나갈 때 정리: input.destroy();
```

## API

### `createVirtualInput(options)`

입력 레이어를 만들고 터치 컨트롤과 키 안내 카드를 붙인 뒤 제어 객체를 반환해요. `container`나 `storageKey`가 빠지면 `TypeError`를 던져요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `container` | 예 | — | 터치 UI, 키 안내, 설정 화면이 붙을 게임 컨테이너 요소 |
| `storageKey` | 예 | — | 플레이어의 키 변경과 터치 설정을 저장할 키 이름 |
| `actions` | 예 | — | 동작 정의: `axis2d`(`keys` 각 방향은 단일 키 코드 문자열, 보조 키는 `altKeys`), `button`(`keys`는 배열이며 `mouse: 'left' \| 'right'`와 `hint: { group?, hidden? }` 지원), `swipe4`, `pointer2d` |
| `touchLayout` | 아니오 | `{}` | 터치 레이아웃 옵션: `joystickMode`(`'floating' \| 'fixed'`), `handedness`(`'left-stick' \| 'right-stick'`), `radiusPx`(`52`), `deadzone`(`0.14`), `safeBottomPx` |
| `showKeyHints` | 아니오 | `true` | 키보드 모드에서 오른쪽 아래 키 안내 카드 표시 여부 |
| `sdk` | 아니오 | `null` | 선택. 플레이어 언어 감지에 사용 |
| `locale`, `copy` | 아니오 | 자동 감지 | 언어 지정 또는 `VIRTUAL_INPUT_TEXT` 문구 일부 덮어쓰기 |
| `storage` | 아니오 | `localStorage` | 사용자 지정 `{ get(key), set(key, value) }` 저장소 |

### 반환 객체와 기타 내보내기

| 멤버 | 설명 |
|---|---|
| `scheme` | 현재 활성 입력 방식(`'touch'` 또는 `'kbm'`) |
| `axis(name)` | `axis2d` 동작의 현재 `{ x, y }` 값 |
| `pressed(name)` | `button` 동작이 현재 눌려 있는지 여부 |
| `pointer(name)` | `pointer2d` 동작의 `{ x, y, nx, ny, down }` 값 |
| `on(event, cb)` | `'action'`, `'axis'`, `'swipe'`, `'scheme:change'`, `'bindings:change'`, `'settings'` 구독(해제 함수 반환) |
| `openSettings()`, `closeSettings()` | 조작 설정 화면 열기·닫기(열려 있는 동안 게임 입력 일시 정지) |
| `resetBindings()` | 모든 키를 기본값으로 복원 |
| `setEnabled(on)` | 전체 입력 활성화 또는 일시 정지 |
| `showMonitor(on)`, `subscribeDebug(cb)` | 한 줄 디버그 바 표시 또는 실시간 입력 스냅샷 구독 |
| `destroy()` | 모든 리스너와 생성한 DOM 제거 |
| `createInputCore`, `keyLabel`, `shapeStick`, `isTextTarget`, `VIRTUAL_INPUT_TEXT`, `inputLocale` | UI 없는 코어와 보조 함수 |

## 자주 묻는 질문

**AZERTY 등 비 QWERTY 키보드에서도 키캡이 W / A / S / D로 표시되나요?**
물리 키 위치(`KeyboardEvent.code`)를 기준으로 바인딩하며, 키캡 표기는 QWERTY 기준으로 통일해 배열이 달라도 같은 손가락 위치로 조작할 수 있게 해요.

**게임패드나 포인터 잠금(Pointer Lock)을 지원하나요?**
지원하지 않아요. 게임 환경에서 제공하지 않는 API이므로 터치, 키보드, 일반 포인터만 처리해요.

**입력창에 글자를 치는 동안 단축키가 눌리지 않나요?**
텍스트 입력창에 포커스가 들어가면 단일 키 동작이 자동으로 멈추고, 포커스가 빠져나오면 다시 동작해요.

**터치 조작 없이 키보드 단축키만 쓰는 카드에서는 어떻게 되나요?**
`actions`에 `touch` 필드가 하나도 없으면 터치 UI는 전혀 그려지지 않아요.

**고정 조이스틱이나 오른쪽 스틱 배치 시 왼쪽 아래 상태 캡슐과 겹치지 않나요?**
겹치지 않아요. 고정 스틱이나 오른손 전환으로 조작 버튼이 왼쪽 아래에 놓이면 컴포넌트가 하단 여백을 자동으로 144px 이상 올려 피하게 해요.
