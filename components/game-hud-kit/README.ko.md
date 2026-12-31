# 게임 상단 바

전체 화면 게임 위에 놓는 상단 바예요. 게임 이름, 현재 단계, 설정, 소리, 그리고 ‘컴포넌트’ 버튼이 있고, 버튼을 누르면 이 카드에 쓰인 컴포넌트가 나열돼요. 조작 도움말과 단계 배너도 보여줄 수 있어요.

점수나 체력은 표시하지 않고 소리도 재생하지 않아요. 소리 버튼을 누르면 음소거하라고 코드에 알려줘요.

**언제 쓰나요**: 상단 바를 통일하고 싶은 전체 화면 게임에 알맞아요. 타이틀, 일시정지, 결과 화면에는 `community/game-flow-shell`을 쓰세요.

![game-hud-kit으로 표시한 게임 상단 바와 열린 컴포넌트 목록](media/cover.webp)

*game-hud-kit으로 표시한 게임 상단 바와 열린 컴포넌트 목록*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/game-hud-kit --dir my-game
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
hearthroom component add community/game-hud-kit --dir my-game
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
  const { createGameHud } = await use('game-hud-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);

  const hud = createGameHud({
    container: root,
    sdk,
    title: '스타포트 조종 훈련장',
    audio: { muted: false, onToggle: (muted) => console.log(muted) },
    components: [
      { id: 'community/game-hud-kit', name: '게임 상단 바', role: '이 상단 바와 컴포넌트 목록이에요.' },
    ],
  });
  hud.setPhase('1차 웨이브');
  hud.showTip('오른쪽 위의 ‘컴포넌트’ 버튼을 눌러 보세요', { autoHideMs: 0 });
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 위쪽 상단 바에 게임 이름과 ‘1차 웨이브’ 표시가 있고, 그 아래에 도움말이 하나 보여요. ‘컴포넌트’ 버튼을 누르면 목록이 열리고, 항목마다 설치 명령을 복사할 수 있어요.

## API

### `createGameHud(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `container` | 필수 | 상단 바는 이 요소의 맨 위에 놓이고 컴포넌트 목록은 전체를 덮으니 높이가 있어야 해요. |
| `title` | 빈칸 | 게임 이름이에요. |
| `components` | `[]` | 직접 작성하는 컴포넌트 목록: `{ id, name, role }`. `id` 값은 `community/game-hud-kit`처럼 전체를 써야 해요. |
| `barrier` | 없음 | `community/game-barrier`의 `createBarrier()`로 만든 객체예요. 넘겨야 뒤로 가기 버튼이 나와요. |
| `field` | `container`와 같음 | 도움말과 배너를 보여줄 요소예요. |
| `settingsAction` | 없음 | `{ onClick, label }`. 넘겨야 설정 버튼이 나와요. |
| `audio` | 없음 | `{ muted, onToggle(muted) }`. 넘겨야 소리 버튼이 나와요. |
| `drawerToggle` | 없음 | 목록 맨 위의 스위치: `{ label, checked, onChange }`. |
| `header`, `buttons` | 모두 표시 | `header` 옵션을 `false`로 두면 바 전체를 숨기고, `{ sound: false }`처럼 쓰면 특정 버튼만 숨겨요. |
| `icons` | 내장 | 아이콘을 바꿔요. SVG 문자열이나 요소를 쓸 수 있어요. |
| `sdk`, `locale`, `copy` | 플레이어의 언어 | 화면 언어와 문구예요. `sdk`, `locale` 둘 다 없으면 영어예요. |

| 멤버 | 설명 |
|---|---|
| `setTitle(text)`, `setPhase(text)` | 이름과 단계를 바꿔요. 단계를 비우면 숨겨져요. |
| `setMuted(on)` | 소리 버튼의 모양을 갱신해요. |
| `showTip(text, { autoHideMs, dismissOnAction, inline, host })` | 도움말을 보여줘요. 한 번에 하나, 최대 두 줄이에요. 기본은 5초 뒤에 닫히고, 0이면 자동으로 닫히지 않아요. |
| `hideTip()`, `playerActed()` | 도움말을 닫아요. 플레이어가 행동할 때 `playerActed()` 함수를 호출하면 도움말이 알아서 닫혀요. |
| `showBanner(text, subtitle?, ms?)` | 배너를 보여줘요. 기본은 1.2초예요. |
| `openComponentsDrawer()`, `closeComponentsDrawer()`, `drawerOpen` | 목록을 열고 닫고, 지금 열려 있는지 확인해요. |
| `statusSlot` | 상단 바 아래의 빈 자리예요. `community/game-turn-ux` 같은 나만의 상태 표시줄을 넣을 수 있어요. |
| `destroy()` | 제거해요. |

`guardPointerClick`, `placeCallout`, `installCommand(id)`, `componentUrl(id, options)`, `guideUrl(options)`, `drawerItems`, `copyText`, `siteOf`, `headerButtons`, `iconSource`, `hudLocale`, 그리고 `HUD_TEXT`, `HUD_BUTTONS`, `HUD_CSS_VARS`(`--hr-hud-bg`처럼 바꿀 수 있는 색상 변수)도 내보내요.

### `guardPointerClick(root, surface?, signal?)`

버튼 A를 눌렀을 때 같은 자리에 새 대화 상자나 버튼 B가 바로 겹쳐 나타나는 상황에서, 한 번의 탭이나 클릭이 새 버튼 B까지 눌러 버리는 일을 막아 줘요. 키보드, 스크린 리더, 프로그램 호출(`detail === 0`)은 두 방식 모두 그대로 동작해요.

두 가지 방식이 있어요.

- **인자 하나(`guardPointerClick(root)` 또는 `guardPointerClick(root, signal)`)**: 일반 `click` 버튼이 있는 화면용 안전한 기본 모드예요. 터치와 마우스 모두 일반 버튼은 그대로 눌리고, 누른 대상 A와 달리 새로 나타난 대상 B로 넘어간 `click`(`detail > 0`)만 막아요.
- **`surface` 명시(`guardPointerClick(root, surface, signal?)`)**: 버튼이 `pointerup`에서 바로 확정되는 영역용이에요. `surface` 안의 주 버튼 `pointerup` 뒤에 따라오는 합성 `click`(`detail > 0`)을 모두 막고, 영역 밖 클릭에는 영향을 주지 않아요.

상단 바나 스타일을 불러오지 않고 이 함수 하나만 따로 가져다 쓸 수 있어요.

```js
const { guardPointerClick } = await use('game-hud-kit', 'dist/guard-pointer-click.mjs');
// 인자 하나: 일반 click 버튼은 유지하고 A -> B 관통만 차단
const dispose = guardPointerClick(stageRoot, abortController.signal);
// pointerup에서 확정되는 영역을 명시할 때:
// const dispose = guardPointerClick(stageRoot, hudLayer, abortController.signal);
```

| 매개변수 | 기본값 | 설명 |
|---|---|---|
| `root` | 필수 | 캡처 단계에서 `pointerdown`, `pointercancel`, `click`을 받는 바깥 요소예요. |
| `surface` | 생략(대상 전환 모드) | `pointerup`으로 버튼을 확정하는 영역이에요. 생략할 때는 `AbortSignal`을 바로 넘길 수 있어요. |
| `signal` | 없음 | 선택 사항인 `AbortSignal`이에요. 중단되면 리스너를 자동으로 떼어요. |

여러 번 불러도 안전한 `dispose()` 정리 함수를 돌려줘요.

### `createAndroidFullscreen(options?)`

Android 휴대전화와 태블릿(데스크톱 사이트를 켠 Android 태블릿 포함)에서 플레이어의 첫 탭에 호스트의 전체 화면 버튼(`[data-lt="fullscreen"]`)을 자동으로 눌러, 플랫폼 대화 상자가 전체 화면 안에 머물게 해요. iOS, 데스크톱 브라우저, 홈 화면 PWA 실행에서는 동작하지 않아요. 플레이어가 직접 전체 화면을 나가면 설정을 기억해 다시 강제하지 않으며, 앱 전환·화면 잠금·헤더 다시 그리기는 종료로 오인하지 않아요.

상단 바나 스타일을 불러오지 않고 이 모듈만 따로 가져다 쓸 수 있어요.

```js
const { createAndroidFullscreen, fullscreenLabel } = await use('game-hud-kit', 'dist/android-fullscreen.mjs');
const fs = createAndroidFullscreen({ target: stageRoot, onChange: (s) => renderToggle(s) });
// fs.supported()가 true일 때만 설정 토글을 보여주고, 라벨은 fullscreenLabel(locale)을 써요
```

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `target` | `doc` | 플레이어의 첫 탭을 감지할 요소예요. |
| `storageKey` | `'lt.android.fullscreen.v1'` | 플레이어의 종료 선택을 저장할 `localStorage` 키예요. |
| `selector` | `'[data-lt="fullscreen"]'` | 호스트 전체 화면 버튼 선택자예요. |
| `onChange` | 없음 | 상태가 바뀔 때 `{ supported, enabled, active }`로 불려요. |
| `signal` | 없음 | 선택 사항인 `AbortSignal`이에요. 중단되면 자동으로 정리해요. |

`{ supported(), enabled, isActive(), setEnabled(on), sync(), dispose() }`를 돌려줘요. 같은 모듈에서 `isAndroidDevice(win?)`, `isStandaloneDisplay(win?)`, `fullscreenLabel(locale?)`, `FULLSCREEN_LABELS`도 내보내요(`dist/index.mjs`에서도 함께 내보내요).

### `placeCallout(input)`

얼굴, 조작 영역, 이미 배치한 상자를 피해 말풍선 상자 하나를 놓을 위치를 계산해요. 순수 함수라서 DOM을 읽지 않고 글자를 재지 않으며 누가 먼저 말할지 정하지 않아요. 상자 크기는 직접 잰 값을 넘기고, 상자 하나마다 한 번 호출하세요.

상단 바나 스타일을 불러오지 않고 이 함수 하나만 따로 가져다 쓸 수 있어요.

```js
const { placeCallout } = await use('game-hud-kit', 'dist/place-callout.mjs');
```

| 입력 | 기본값 | 설명 |
|---|---|---|
| `bounds` | 필수 | 같은 화면 좌표계의 사용 가능한 사각형 `{ x, y, width, height }`. |
| `anchor` | `null` | 상자가 누구의 것인지 정해요. 얼굴 같은 사각형 `{ x, y, width, height }`, 점 `{ x, y }` 또는 `null`. 화면 밖이면 보이지 않는 것으로 보고, 사각형이 일부만 보이면 보이는 부분으로 계산해요. |
| `size` | 필수 | 직접 잰 상자 크기 `{ width, height }`. |
| `avoid` | `[]` | 얼굴과 조작 영역처럼 피할 사각형. |
| `placed` | `[]` | 화면에 이미 놓인 상자. |
| `order` | `['top', 'bottom', 'left', 'right']` | 시도할 방향 순서. |

`order` 순서대로 위, 아래, 왼쪽, 오른쪽을 시도하며 상자를 화면 가장자리 안쪽으로 당긴 뒤, 상자나 꼬리가 `avoid` 또는 `placed`에 닿는 방향은 버려요. 상자는 고른 방향에서 기준점과 8픽셀 떨어져요. 사각형을 넘기면 변에서부터 재므로 같은 얼굴 사각형을 `anchor`와 `avoid`에 함께 넘길 수 있어요. 위에 자리가 없으면 상자가 얼굴 아래나 옆으로 옮겨 가요.

놓을 수 있으면 `{ ok: true, side, box, from, tail }`을 돌려줘요. `box`는 `{ x, y, width, height }`이고 `from`은 꼬리가 기준점에서 나오는 위치, `tail`은 꼬리가 상자 가장자리에 붙는 끝점이라 `from`에서 `tail`로 그으면 돼요. `anchor`가 `null`이거나 화면 밖이면 `from`과 `tail`이 모두 `null`이라 화면 밖 사람을 가리키지 않아요. 어느 방향도 안 되면 `{ ok: false, side: null, box: null, from: null, tail: null, bounds }`와 사용 가능한 범위를 돌려줘요.

**추리 게임의 증언.** 증언은 증인 얼굴 위에 배치하고, 낮은 가로 화면에서 위가 안 들어가면 얼굴 아래로, 둘 다 안 되면 옆으로 보냅니다. 증인이 화면 밖이면 꼬리를 그리지 않아요. 전부 안 들어갈 때는 예약해 둔 읽기 영역에서 스크롤로 읽게 하고 필수 내용은 사라지지 않게 하세요.

```js
const pos = placeCallout({
  bounds: readingArea,
  anchor: speakerVisible ? faceRect : null,
  size: measuredLineSize,
  avoid: [faceRect, ...otherFaces, controlsRect],
  placed: placedTestimonies,
});
if (pos.ok) drawCallout(pos.box, pos.from, pos.tail); // pos.tail === null이면 꼬리를 그리지 않아요
else showReservedReadingArea(pos.bounds); // 예약한 읽기 영역을 스크롤해 필수 내용을 보여줘요
```

**실시간 전술 게임의 경보.** 고정한 목표의 경보를 먼저 배치한 뒤 그 상자를 `placed`에 넣고 아군의 짧은 대사를 배치해요. 대사가 안 들어가면 잠시 숨기고 경보나 지령을 가리지 않게 하세요.

```js
const alert = placeCallout({ bounds: safeArea, anchor: targetPoint, size: alertSize, avoid: [commandBar] });
const chatter = placeCallout({
  bounds: safeArea, anchor: allyPoint, size: chatterSize,
  avoid: [commandBar], placed: alert.ok ? [alert.box] : [],
});
if (alert.ok) drawCallout(alert.box, alert.from, alert.tail);
if (chatter.ok) drawCallout(chatter.box, chatter.from, chatter.tail);
else hideChatter();
```

## 오류 처리

| 메시지 또는 상황 | 원인과 해결 |
|---|---|
| `createGameHud needs a container` | 컨테이너가 없어요. |
| `guardPointerClick needs a root target` / `guardPointerClick needs a surface target` | 올바른 DOM 요소나 `EventTarget`을 넘기세요. |
| `placeCallout needs ...` | 올바른 `bounds`, `size`, `anchor`(또는 `null`), 그리고 `top`, `bottom`, `left`, `right`로 이루어진 `order`를 넘기세요. |
| `Component ids look like official/<name>` | 어떤 컴포넌트의 `id` 값에 `official/` 또는 `community/` 접두어가 빠졌어요. 이 오류는 ‘컴포넌트’ 버튼을 눌러야 나타나니, 먼저 직접 한 번 눌러 보세요. |
| `components must be an array` | `components` 값이 배열이 아니에요. 이 오류도 ‘컴포넌트’ 버튼을 눌러야 나타나요. |
| 복사 실패 | 오류를 던지지 않고, 화면이 선택할 수 있는 텍스트로 바뀌어요. |

## 제한과 자주 묻는 질문

**뒤로 가기 버튼은 왜 없나요?**
뒤로 가기 버튼은 `community/game-barrier`에서 제공해요. 이 컴포넌트를 설치하면 함께 설치되니, 만든 다음 `barrier` 옵션에 넘기세요.

**목록이 카드에 설치된 컴포넌트를 자동으로 찾나요?**
아니요. `components` 항목을 직접 채우세요.

**목록이 열려 있으면 게임이 멈추나요?**
아니요. 게임 루프에서 `hud.drawerOpen` 값을 확인하세요.

**중간에 언어를 바꿀 수 있나요?**
먼저 `destroy()`를 호출한 다음, 새 `locale` 값으로 다시 만드세요.
