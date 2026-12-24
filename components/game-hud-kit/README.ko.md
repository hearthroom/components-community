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

`installCommand(id)`, `componentUrl(id, options)`, `guideUrl(options)`, `drawerItems`, `copyText`, `siteOf`, `headerButtons`, `iconSource`, `hudLocale`, 그리고 `HUD_TEXT`, `HUD_BUTTONS`, `HUD_CSS_VARS`(`--hr-hud-bg`처럼 바꿀 수 있는 색상 변수)도 내보내요.

## 오류 처리

| 메시지 또는 상황 | 원인과 해결 |
|---|---|
| `createGameHud needs a container` | 컨테이너가 없어요. |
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
