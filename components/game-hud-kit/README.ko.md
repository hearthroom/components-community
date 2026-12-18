# 게임 헤더와 컴포넌트 서랍

이 컴포넌트(`community/game-hud-kit`)는 전체 화면 게임 카드에 전용 헤더를 달아 줘요. 뒤로 가기 버튼, 게임 제목, 필요할 때 넣는 조작 설정·소리 버튼, 그리고 **컴포넌트** 버튼이 있어요. 누르면 서랍이 열리고 카드가 쓰는 공식 컴포넌트가 나열돼요. 줄마다 한 번에 복사하는 설치 명령과 컴포넌트 페이지 링크가 있어서, 플레이어가 작가이기도 하다면 방금 써 본 기능을 바로 자기 카드에 쓸 수 있어요. 그 밖에 턴 상태 줄 자리, 플레이 화면 위 한 줄 안내, 짧은 단계 배너도 제공해요.

모든 UI 문구는 5개 언어(번체·간체·영·일·한)를 기본 내장하며, 색상은 대화 페이지 테마를 따라 라이트·다크 모드 모두에 맞춰져요.

**언제 쓰나요**: 전체 화면 게임 카드, 특히 다른 작가에게 컴포넌트를 보여 줄 만한 데모 카드나 템플릿 카드에 잘 맞아요. 카드가 이미 자기 헤더를 그리거나, 전체 화면 없이 대화 안에서만 돌아간다면 필요 없어요.

![community/game-hud-kit으로 표시한 전체 화면 게임 상단 바와 컴포넌트 서랍](media/preview.webp)

*`community/game-hud-kit`으로 표시한 전체 화면 게임 상단 바와 컴포넌트 서랍*

## 설치

```sh
hearthroom component add community/game-hud-kit --dir my-game
hearthroom media manifest my-game
```

`community/game-barrier`가 필요해요(헤더의 뒤로 가기 버튼이 배리어의 닫기 버튼이에요). 두 번째 명령을 실행한 뒤 소재 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `game-hud-kit`)을 붙여 주세요.

## 최소 예제

```js
const { createGameHud } = await import(url('game-hud-kit'));

const hud = createGameHud({
  container: root,          // 스테이지 안 카드의 루트 요소
  barrier,                  // community/game-barrier에서 가져온 것
  sdk,
  field: playArea,          // 안내와 배너는 이 요소 위에 겹쳐져요
  title: '스타포트 조종장',
  components: [
    { id: 'community/virtual-input', name: '가상 입력', role: '하나의 동작 정의로 조이스틱·대시·키 설정을 함께 처리해요.' },
    { id: 'official/game-core', name: '게임 코어', role: '입력을 기록해 판이 끝난 뒤 궤적을 다시 보여 줘요.' },
  ],
  settingsAction: { onClick: () => input.openSettings() },
  audio: { muted: false, onToggle: (muted) => adapter.setMuted(muted) },
});

hud.showTip('WASD로 우주선을 움직여 빛나는 코어를 먹으세요', { autoHideMs: 0 });
// 플레이어가 처음 조작했을 때:
hud.playerActed();
// 서랍이 열려 있는 동안 게임 루프를 멈춰요:
if (hud.drawerOpen) return;
```

## API

### `createGameHud(options)`

`container` 맨 위에 헤더와 상태 줄 자리를 넣고 제어 객체를 돌려줘요. `container`가 없으면 `TypeError`를 던져요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `container` | 예 | — | 카드의 루트 요소. 맨 위에 헤더와 `statusSlot`을 두고, 서랍은 요소 전체를 덮어요 |
| `title` | 아니요 | `''` | 헤더에 보이는 게임 제목 |
| `components` | 아니요 | `[]` | `[{ id, name, role, installCmd? }]`: 카탈로그 ID와 플레이어 언어로 된 이름, 이 카드에서 맡은 일을 한 문장으로 |
| `barrier` | 아니요 | — | `community/game-barrier` 제어 객체. 그 닫기 버튼이 헤더의 뒤로 가기 버튼이 돼요 |
| `field` | 아니요 | `container` | 플레이 화면 요소. 안내와 배너가 그 위에 겹쳐져요 |
| `settingsAction` | 아니요 | — | `{ onClick, label? }`: ⚙ 버튼을 보여 줘요. 보통 조작 설정을 열어요 |
| `audio` | 아니요 | — | `{ muted, onToggle(muted) }`: 소리 버튼을 보여 줘요 |
| `drawerToggle` | 아니요 | — | `{ label, checked, onChange(on) }`: 서랍 맨 위의 스위치 하나 |
| `header` | 아니요 | `true` | `false`면 헤더를 그리지 않아요. `barrier.closeButton()`과 `openComponentsDrawer()`를 부르는 버튼을 직접 두세요 |
| `buttons` | 아니요 | `{}` | `{ settings?, sound?, components? }`: `false`면 그 버튼을 숨겨요(뒤로 가기는 숨길 수 없음) |
| `icons` | 아니요 | `{}` | `{ settings?, sound?, muted?, components? }`: 기본 아이콘 대신 쓸 SVG 문자열이나 요소 |
| `sdk`, `locale`, `copy` | 아니요 | 자동 감지 | 언어 출처, 언어 지정, 또는 `HUD_TEXT`의 아무 문구 덮어쓰기 |
| `hostname` | 아니요 | `location.hostname` | 컴포넌트 페이지와 안내 링크에 쓰는 사이트 |

### 반환 객체와 기타 내보내기

| 멤버 | 설명 |
|---|---|
| `statusSlot` | 헤더 아래의 빈 요소. 턴 상태 줄(`community/game-turn-ux`)을 넣어요 |
| `setTitle(text)`, `setPhase(text)` | 제목을 바꾸거나 제목 뒤에 짧은 단계 이름을 보여 줘요 |
| `setMuted(on)` | `onToggle`을 부르지 않고 소리 버튼만 바꿔요 |
| `showTip(text, { autoHideMs?, dismissOnAction?, inline?, host? })` | 플레이 화면 위에 한 줄 안내를 띄워요(기본 5초, `0`이면 자동으로 사라지지 않음). `inline`이면 `host` 맨 위에 둬요 |
| `hideTip()`, `playerActed()` | 안내를 닫아요. `playerActed`는 `dismissOnAction: false`로 띄운 것만 빼고 닫아요 |
| `showBanner(text, subtitle?, ms?)` | 가운데 단계 배너를 `ms`밀리초(기본 1200) 동안 보여 줘요. 동작 줄이기 설정에서는 정지한 채 사라져요 |
| `openComponentsDrawer()`, `closeComponentsDrawer()`, `drawerOpen` | 서랍을 열고 닫거나, 게임을 덮고 있는지 확인해요 |
| `destroy()` | 추가한 모든 요소와 리스너를 없애요 |
| `HUD_CSS_VARS`, `headerButtons`, `iconSource`, `HUD_BUTTONS` | 테마 변수 이름과 `buttons`, `icons`를 처리하는 보조 함수 |
| `siteOf`, `componentUrl`, `guideUrl`, `drawerItems`, `installCommand`, `copyText`, `HUD_TEXT`, `hudLocale` | 서랍이 쓰는 링크 생성기와 보조 함수 |

### 모양과 버튼 바꾸기

CSS 사용자 정의 속성으로 모양을 바꿀 수 있어요. 값은 페이지 캐스케이드로 읽히기 때문에 카드의 라이트·다크 선택자마다 다른 값을 줄 수 있어요.

```css
/* Set on the card root or any ancestor; anything left unset follows the chat theme. */
.my-game {
  --hr-hud-bg: #10192b;        /* header background */
  --hr-hud-fg: #f4f1e8;        /* header text and icons */
  --hr-hud-muted: #9aa6bd;     /* phase text, muted sound button */
  --hr-hud-border: #2b3954;    /* header line and button borders */
  --hr-hud-surface: #18233a;   /* header buttons */
  --hr-hud-accent: #ffb547;    /* focus rings, drawer links and switch */
  --hr-hud-font: "Noto Sans TC", system-ui, sans-serif;
  --hr-hud-radius: 8px;        /* header buttons */
  --hr-hud-height: 48px;       /* keep 44px or more for touch */
}
```

`buttons`로 오른쪽 버튼을 하나씩 끄거나, `icons`로 아이콘을 바꿀 수 있어요(`settings`, `sound`, `muted`, `components`). 뒤로 가기 버튼은 `community/game-barrier`의 것이라 헤더가 보이는 동안 항상 남아요. `header: false`로 두면 헤더를 그리지 않고, 상태 줄 자리·안내·배너·서랍은 그대로 쓸 수 있어요.

```js
createGameHud({
  container: root, barrier, sdk, title, components,
  audio: { muted: false, onToggle },
  buttons: { sound: false },                       // hide one right-hand button
  icons: { components: '<svg viewBox="0 0 18 18">…</svg>' },  // SVG markup or an element
});

// No header at all: place your own entry points.
const hud = createGameHud({ container: root, sdk, components, header: false });
myBar.append(barrier.closeButton());
myMenuItem.onclick = () => hud.openComponentsDrawer();
```

## 자주 묻는 질문

**헤더에 모델, 포인트, 녹화 버튼이 없는 이유는?**
카드 위쪽 호스트 조작 줄에 이미 나와 있기 때문이에요. 헤더에도 넣으면 서로 다를 수 있는 곳이 두 군데가 돼요.

**컴포넌트 링크는 어디로 열리나요?**
카드를 플레이 중인 사이트의 컴포넌트 페이지를 플레이어 언어로 열어요. 로컬 미리보기에서는 공개 사이트로 열어요.

**클립보드가 막혀 있으면 어떻게 되나요?**
그 줄에 읽기 전용 칸이 나타나고 설치 명령이 선택된 상태라서 직접 복사할 수 있어요.

**서랍이 열려 있을 때 Esc가 게임에 전달되나요?**
아니요. Esc로 서랍이 닫히고 키는 거기서 멈추기 때문에, 입력 레이어에서 Esc에 묶은 동작이 동시에 실행되지 않아요. 같은 대상의 리스너는 등록 순서대로 실행되니, 입력 컴포넌트보다 헤더를 먼저 만들거나 직접 만든 Esc 처리에서 `hud.drawerOpen`을 먼저 확인하세요.
