# 터치 조이스틱과 키

터치, 키보드, 마우스, 게임패드에서 같은 동작을 사용하고 버튼을 바꿀 수 있어요.

**언제 쓰나요**: 이동, 점프, 사격처럼 실시간 조작이 필요한 게임에 알맞아요. 메뉴와 버튼만 있는 카드에는 필요 없어요.

![같은 게임: 휴대폰에서는 조이스틱과 버튼, 컴퓨터에서는 키 안내](media/cover.webp)

*같은 게임: 휴대폰에서는 조이스틱과 버튼, 컴퓨터에서는 키 안내*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/virtual-input --dir my-game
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
hearthroom component add community/virtual-input --dir my-game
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

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, use }) {
  const { createVirtualInput } = await use('virtual-input');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <div id="field" style="position:relative;height:100dvh;overflow:hidden;background:#1b2440">
      <button id="keys" style="position:absolute;top:12px;right:12px;min-height:44px">조작 설정</button>
      <div id="ship" style="position:absolute;left:50%;top:40%;font-size:32px">▲</div>
    </div>`;
  const field = root.querySelector('#field');
  const ship = root.querySelector('#ship');

  const input = createVirtualInput({
    container: field,
    storageKey: 'my-game-controls',
    sdk,
    actions: {
      move: {
        type: 'axis2d', label: '이동', touch: 'joystick',
        keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' },
        altKeys: { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' },
      },
      boost: { type: 'button', label: '가속', keys: ['Space'], touch: { kind: 'button', slot: 'primary' } },
    },
  });
  root.querySelector('#keys').onclick = () => input.openSettings();

  let x = 0;
  let y = 0;
  let frame = 0;
  const step = () => {
    const speed = input.pressed('boost') ? 6 : 3;
    const move = input.axis('move');
    x += move.x * speed;
    y += move.y * speed;
    ship.style.transform = `translate(${x}px, ${y}px)`;
    frame = requestAnimationFrame(step);
  };
  step();

  sdk.on('dispose', () => {
    cancelAnimationFrame(frame);
    input.destroy();
  });
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 화면 가운데에 삼각형이 있어요. 휴대폰에서는 왼쪽 아래 조이스틱으로 움직이고, ‘가속’ 버튼을 누르고 있으면 빨라져요. 컴퓨터에서는 WASD나 방향키로 움직이고 스페이스 바를 누르고 있으면 가속하며, 구석에 키 안내가 보여요. ‘조작 설정’ 버튼을 누르면 키를 바꿀 수 있어요.

## API

### `createVirtualInput(options)`

| 옵션 | 필수 | 설명 |
|---|---|---|
| `container` | 예 | 게임 화면 요소이며, 조이스틱과 버튼이 이 안에 놓여요. `position: relative`를 설정해야 해요. |
| `storageKey` | 예 | 플레이어가 바꾼 키를 저장하는 이름이에요. 게임마다 다르게 쓰세요. |
| `actions` | 예 | 게임의 동작이에요. 아래 표를 보세요. |
| `touchLayout` | 아니요 | 터치 배치예요: `joystickMode`(`floating`은 손가락을 따라가고 `fixed`는 고정), `handedness`(`left-stick`, `right-stick`), `radiusPx`(52), `deadzone`(0.14), `safeBottomPx`(16). `dragStick`을 설정하면 탭으로 선택하고 드래그할 때만 움직여요. 마지막 절을 참고하세요. |
| `gamepad` | 아니요 | 게임패드를 켜요. 항목은 아래 표를 참고하세요. |
| `showKeyHints` | 아니요 | 컴퓨터에서 키 안내를 보여줄지 정해요. 기본값은 보여주기예요. |
| `autoOnly` | 아니요 | 마지막으로 사용한 입력을 항상 따라가고 모드 전환을 숨겨요. 키는 그대로 바꿀 수 있어요. 기본값은 꺼짐이에요. |
| `acceptKey` | 아니요 | 키 이벤트를 받는 함수예요. `true`를 반환하면 그 키를 처리하고, `false`를 반환하면 게임이나 브라우저에 맡겨요. 키를 놓으면 누른 상태는 항상 풀려요. |
| `sdk`, `locale`, `copy` | 아니요 | 화면 언어와 문구예요. `sdk` 값을 주면 플레이어의 언어를 써요. |
| `storage` | 아니요 | 직접 만든 저장 방식 `{ get, set }`이에요. 기본값은 브라우저에 저장하기예요. |

### `gamepad` 항목

| 항목 | 설명 |
|---|---|
| `axis` | 왼쪽 스틱과 십자 키로 움직일 `axis2d` 동작의 이름이에요. |
| `buttons` | 동작마다 쓸 버튼이에요. `{ 동작: 버튼 }` 형태로 `'accept'`, `'cancel'` 또는 표준 번호 0~11을 넣으세요. 같은 버튼은 한 번만 쓸 수 있어요. |
| `deadzone` | 스틱을 얼마나 기울여야 입력으로 볼지 정해요. 0 이상 1 미만이고 기본값은 0.2예요. |
| `back` | 입력창에 글을 쓰는 중에 입력창에서 빠져나오는 동작이에요. 생략하면 게임패드의 원래 뒤로 버튼을 써요. |
| `accept` | 함수예요. `false`를 반환하면 게임패드를 읽지 않아요. 직접 만든 메뉴가 게임을 덮고 있을 때 쓰세요. |

### 동작 종류

모든 동작에는 `type`, `label` 값이 있어야 해요.

| `type` | 용도 | 설정 |
|---|---|---|
| `axis2d` | 이동 | `keys: { up, down, left, right }`에 키 코드를 하나씩 넣고, 두 번째 묶음은 `altKeys`에 넣어요. `touch: 'joystick'`. |
| `button` | 한 번 누르거나 길게 누르기 | `keys` 값은 키 코드 배열이에요. `mouse: 'left'` 또는 `'right'`, `touch: { kind: 'button', slot: 'primary' }`. |
| `pointer2d` | 조준, 위치 선택 | 키를 설정하지 않아도 돼요. |
| `swipe4` | 상하좌우로 밀기 | `on('swipe', …)` 호출로 받아요. |

키 코드는 `KeyW`, `Space`, `ArrowUp` 같은 브라우저의 `KeyboardEvent.code` 값이에요.

### 반환되는 객체

| 멤버 | 설명 |
|---|---|
| `axis(name)` | 이동 방향 `{ x, y }`이며 각각 -1에서 1 사이예요. 아래쪽이 양수예요. |
| `pressed(name)` | 버튼을 누르고 있는지 알려줘요. |
| `pointer(name)` | 포인터 위치 `{ x, y, nx, ny, down }`이에요. `nx`, `ny` 값은 0에서 1 사이의 비율이에요. |
| `scheme` | `touch` / `kbm` / `gamepad` |
| `padHint(action)` | 버튼 이름과 아이콘을 반환해요. 지정하지 않으면 null이에요. |
| `bindings()` | 현재 키보드와 마우스 설정의 복사본이에요. `bindings:change`가 발생하면 다시 읽으세요. |
| `padBindings()` | 현재 게임패드 버튼 설정의 복사본이에요. |
| `rebindPad(action, index)` | 기종별로 버튼을 맞바꿔요. 잘못된 값이거나 고정된 버튼이면 false를 반환해요. |
| `customized()` | 키나 버튼이 기본 설정과 다르면 true예요. |
| `on(event, fn)` | `action`, `axis`, `swipe`, `navigate`, `gamepad:change`, `scheme:change`, `bindings:change`, `settings` 이벤트를 듣고, 해제 함수를 돌려줘요. |
| `openSettings()`, `closeSettings()` | 조작 설정을 열고 닫아요. 열려 있는 동안 게임은 조작을 받지 않아요. |
| `resetBindings()` | 기본 키로 되돌려요. |
| `setEnabled(on)` | 스토리를 재생할 때처럼 모든 조작을 잠시 멈추거나 다시 켜요. |
| `showMonitor(on)`, `subscribeDebug(fn)` | 현재 입력값을 보여줘요. 디버깅용이에요. |
| `destroy()` | 모든 요소와 이벤트 감시를 제거해요. |

화면이 없는 `createInputCore`와 `keyLabel`, `shapeStick`, `isTextTarget`, `inputLocale`, `VIRTUAL_INPUT_TEXT`도 따로 내보내요.

## 오류 처리

설정이 잘못되면 `createVirtualInput` 함수에서 `TypeError`가 발생해요.

| 메시지 | 원인과 해결 |
|---|---|
| `container must be an element` | 요소가 아직 페이지에 없거나 선택자가 틀렸어요. |
| `storageKey is required` | `storageKey` 값을 넣지 않았어요. |
| `actions must name at least one action` | `actions` 객체가 비어 있어요. |
| `action "…" needs a type and a label` | 이 동작에 `label` 값이 없어요. |
| `action "…" keys need up, down, left and right` | `axis2d`의 네 방향을 모두 적고, 쓰지 않는 방향에는 `null` 값을 넣으세요. |
| `action "…" keys must be a list of key codes` | `button`의 `keys` 값은 `['Space']` 같은 배열이어야 해요. |

브라우저에 저장할 수 없어도 오류는 나지 않고, 새로고침하면 기본 키로 돌아갈 뿐이에요.

## 제한과 자주 묻는 질문

**조이스틱이 화면 밖으로 나가거나 위치가 이상해요.**
`container` 요소에 `position: relative`가 없거나 높이가 없어요.

**매 프레임마다 읽어야 하나요?**
이동이나 길게 누르기 같은 조작은 그래요. 게임 루프에서 `axis()`, `pressed()` 값을 읽으세요. 한 번 눌렀는지만 알면 될 때는 `on('action', …)` 호출을 쓰세요.

**플레이어가 입력창에 글을 칠 때 캐릭터가 움직이나요?**
아니요. 입력창에 포커스가 있으면 키 입력은 게임 조작으로 치지 않아요.

**게임패드를 지원하나요?**
네. 게임에 포커스를 두고 버튼을 누르세요. 브라우저에서 표준 배열로 인식하는 Xbox, PlayStation, Nintendo Switch Pro 컨트롤러를 지원해요. 기종을 모르면 버튼 위치로 표시해요.

왼쪽 스틱과 방향 패드로 이동해요. 확인과 취소는 기종에 따라 A/B 또는 ×/○예요. 자동 모드에서는 마지막으로 사용한 기기에 맞춰 안내가 바뀌어요. 조작 설정에서 동작을 고른 다음 새 버튼을 누르면 두 버튼이 서로 바뀌고 기종별로 저장돼요.

브라우저에서 접근을 막거나 표준 배열을 제공하지 않아도 터치와 키보드, 마우스를 쓸 수 있어요.

```js
const input = createVirtualInput({
  container: field, storageKey: 'my-controls', autoOnly: true,
  actions: {
    move: { type: 'axis2d', label: 'Move', touch: 'joystick',
      keys: { up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD' } },
    use: { type: 'button', label: 'Use', keys: ['Space'] },
    back: { type: 'button', label: 'Back', keys: ['Escape'] }
  },
  gamepad: { axis: 'move', buttons: { use: 'accept', back: 'cancel' }, back: 'back' }
})
input.on('gamepad:change', () => { field.title = input.padHint('use').label })
```

## 탭으로 선택하고 드래그로 이동하기

`touchLayout.dragStick`을 설정하면 드래그할 때만 스틱이 나타나요. 탭은 그대로 게임에 전달돼요.

| 항목 | 설명 |
|---|---|
| `region` | 드래그를 시작할 수 있는 범위예요. `'half'`는 스틱 쪽 절반, `'all'`은 화면 전체예요. 기본값은 `'half'`예요. |
| `thresholdPx` | 손가락이 얼마나 움직여야 드래그로 볼지 정해요. 단위는 CSS 픽셀이고 기본값은 10이에요. |
| `accept` | `(start, event)`. 그 거리에 닿으면 한 번 호출돼요. `true`를 반환하면 스틱이, `false`를 반환하면 게임이 동작을 받아요. 생략하면 항상 스틱이 받아요. |

```js
const pad = createVirtualInput({
  container: field, storageKey: 'controls', autoOnly: true,
  actions: { move: { type: 'axis2d', label: 'Move', touch: 'joystick',
    keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD' } } },
  touchLayout: { dragStick: { region: 'all', thresholdPx: 10,
    accept: (start, event) => start.target === field && event.isPrimary } },
  acceptKey: event => !event.isComposing && !event.ctrlKey && !event.metaKey,
})
const refresh = () => { field.title = pad.bindings().move.up.filter(Boolean).join(' / ') }
refresh()
pad.on('bindings:change', refresh)
```
