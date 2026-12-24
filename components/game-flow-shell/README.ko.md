# 타이틀과 결과 화면

미니 게임에 늘 필요한 네 가지 화면이에요. 타이틀, 일시정지, 결과, 로딩 화면이 있어요. 버튼, 난이도 선택, 플레이 방법 설명, 저장 코드 내보내기와 불러오기, 결과 복사까지 만들어져 있어요.

화면만 맡아요. 게임을 어떻게 플레이하고 점수를 매길지, 언제 일시정지할지는 코드에서 정하세요.

**언제 쓰나요**: 시작과 결말이 있는 전체 화면 게임에 알맞아요. 게임 중에 상단 바를 보여주려면 `community/game-hud-kit`을 함께 쓰세요. 채팅만 하는 카드에는 필요 없어요.

![난이도, 플레이 방법, 시작 버튼이 있는, game-flow-shell로 표시한 게임 타이틀 화면](media/cover.webp)

*난이도, 플레이 방법, 시작 버튼이 있는, game-flow-shell로 표시한 게임 타이틀 화면*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/game-flow-shell --dir my-game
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
hearthroom component add community/game-flow-shell --dir my-game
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
  const { createFlowShell } = await use('game-flow-shell');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.height = '100dvh';
  sdk.stage.el().append(root);
  root.innerHTML = '<p></p><button data-act="pause" style="min-height:44px">일시정지</button> <button data-act="end" style="min-height:44px">이번 판 끝내기</button>';
  const score = root.querySelector('p');

  let points = 0;
  const play = () => {
    points = Math.ceil(Math.random() * 100);
    score.textContent = `점수 ${points}`;
  };

  const shell = createFlowShell({
    container: root,
    sdk,
    title: '등대 방어전',
    subtitle: '날이 밝을 때까지 지켜라',
    rules: ['턴마다 두 번 행동할 수 있어요.'],
    onStart: play,
    onRestart: play,
  });

  root.querySelector('[data-act=pause]').onclick = () => shell.openPause();
  root.querySelector('[data-act=end]').onclick = () => shell.showResult({
    outcome: 'victory',
    stats: [{ label: '점수', value: points }],
  });
  shell.showTitle();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 타이틀 화면이 보여요. ‘게임 시작’ 버튼을 누르면 점수가 나오고, ‘일시정지’ 버튼으로 일시정지 메뉴를 열고, ‘이번 판 끝내기’ 버튼을 누르면 결과가 나와서 다시 플레이할 수 있어요.

## API

### `createFlowShell(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `container` | 필수 | 화면이 이 요소를 가득 덮어요. 높이가 있어야 해요. |
| `onStart({ mode, difficulty })` | 필수 | 플레이어가 시작을 누르면 호출돼요. `mode` 값은 `'new'` 또는 `'continue'`예요. 처리가 끝나면 화면이 자동으로 닫혀요. |
| `onRestart()` | 필수 | 플레이어가 다시 시작이나 다시 플레이를 누르면 호출돼요. |
| `title`, `subtitle` | 빈칸 | 게임 이름과 부제예요. |
| `rules` | `[]` | 플레이 방법 설명이에요. 최대 세 개까지 보여줘요. |
| `difficulties`, `defaultDifficulty` | 없음, 첫 번째 | 난이도: `[{ id, label }]`. |
| `game` | 없음 | `game-core` 게임이에요. 넘겨야 ‘이어하기’ 버튼과 저장 코드를 쓸 수 있어요. |
| `sdk`, `locale`, `copy` | 플레이어의 언어 | 화면 언어와 문구예요. `sdk`, `locale` 둘 다 없으면 영어예요. |
| `canContinue` | 저장 데이터가 있는지 확인 | ‘이어하기’ 버튼을 보여줄지 직접 정할 수 있어요. |
| `autoRestore` | `true` | ‘이어하기’ 버튼을 누르면 먼저 저장 데이터를 불러와요. |
| `confirmRestart` | `true` | 다시 시작하기 전에 한 번 물어봐요. |
| `showSaveTransfer`, `showBackToTitle` | `true` | 저장 코드와 타이틀로 돌아가기를 제공할지 정해요. |
| `onPauseChange(paused)` | 없음 | 일시정지 메뉴가 열리거나 닫히면 호출돼요. |
| `onOpenSettings()` | 없음 | 넘겨야 설정 버튼이 나와요. |
| `onSaveImport()` | 없음 | 저장 코드를 불러온 뒤에 호출돼요. |

| 멤버 | 설명 |
|---|---|
| `showTitle()` | 타이틀을 보여줘요. |
| `openPause()`, `closePause()` | 일시정지 메뉴를 열고 닫아요. |
| `showResult({ outcome, headline, grade, stats, summary, shareText })` | 결과를 보여줘요. `outcome` 값은 필수이며 `'victory'`, `'defeat'`, `'complete'` 중 하나예요. `stats` 형식은 `[{ label, value }]`이고, `shareText` 값이 있어야 복사 버튼이 나와요. |
| `showLoading({ tip, progress })` | 로딩 화면을 보여줘요. `progress` 값은 0부터 100까지이고, `null` 값은 진행률을 모른다는 뜻이에요. |
| `await loadAssetGroup(group, options?)` | 에셋 묶음을 불러오면서 진행률을 보여줘요. 옵션은 `tips`, `tipIntervalMs`, `loader(report)`, `onLoaded()`, `waitForRetry`가 있어요. |
| `hideAll()` | 화면을 닫아요. |
| `setGame(game)`, `setLocale(locale)` | 게임이나 언어를 바꿔요. |
| `screen`, `paused`, `difficulty` | 지금 어느 화면인지, 일시정지 상태인지, 어떤 난이도를 골랐는지 알려줘요. |
| `destroy()` | 제거해요. |

도우미 함수 `normalizeProgress`, `sanitizeOutcome`, `hasAvailableSave`, `formatResultStats`, `copyPlainText`, `flowLocale`, 그리고 `FLOW_TEXT`, `OUTCOMES`, `FLOW_CSS_VARS`(바꿀 수 있는 색상 변수)도 내보내요.

## 오류 처리

| 메시지 또는 상황 | 원인과 해결 |
|---|---|
| `createFlowShell requires a container element` | 컨테이너가 없어요. 페이지에 이미 있는지 먼저 확인하세요. |
| `createFlowShell requires an onStart callback`, `… onRestart callback` | 필수 함수가 빠졌어요. |
| `showResult outcome must be one of victory, defeat, complete` | `outcome` 값을 잘못 썼어요. |
| `loadAssetGroup` 실패 | 화면에는 ‘다시 불러오기’ 버튼이 나오지만, `await`에서는 바로 오류가 발생해요. `waitForRetry: true` 옵션을 더하면 플레이어의 재시도가 성공할 때까지 기다렸다가 다음으로 넘어가요. |
| `onStart`, `onRestart`에서 오류 발생 | 오류는 밖으로 던져지지 않고, 화면에 ‘요청을 끝내지 못했어요. 다시 시도해 주세요.’라고 나와요. |

저장 코드가 틀렸거나 저장 데이터를 찾지 못하면 화면에서 플레이어에게 바로 알려줘요.

## 제한과 자주 묻는 질문

**일시정지 메뉴를 열었는데 게임이 계속 돌아가나요?**
`onPauseChange` 안에서 게임을 멈추세요. 타이틀이나 결과를 열 때는 호출되지 않으니 `shell.screen !== 'none'` 조건도 함께 확인하세요.

**Esc 키로 일시정지를 열 수 있나요?**
Esc 키는 일시정지 메뉴를 닫기만 해요. 키로 열려면 직접 키 입력을 받아 `openPause()` 함수를 호출하세요.

**`onStart`에서 에셋을 불러왔더니 화면이 닫히지 않아요.**
로딩 화면을 한 번 띄우면 자동으로 닫히지 않아요. 다 불러온 뒤에 `hideAll()` 함수를 호출하세요.

**화면이 나타나지 않아요.**
컨테이너에 높이가 없거나 `sdk.stage.el()`을 그대로 썼어요. 예제처럼 그 안에 요소를 하나 더 넣고 높이를 지정하세요.
