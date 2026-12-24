# 뒤로 가기와 오류 안내

전체 화면 게임은 대화 페이지 전체를 덮어서 사이트의 뒤로 가기 버튼도 보이지 않아요. 이 컴포넌트는 플레이어에게 필요한 것을 채워 줘요. 대화로 돌아가는 버튼, 닫은 뒤에 게임으로 다시 들어가는 ‘게임으로’ 입구, AI가 끝내지 못했을 때의 안내, 저장 데이터를 못 찾았을 때의 선택지예요. 다섯 가지 언어가 모두 들어 있고, 색은 대화 페이지를 따라가요.

게임 규칙은 다루지 않고, AI가 생각하는 동안의 진행 표시도 보여주지 않아요.

**언제 쓰나요**: 전체 화면으로 펼쳐지는 게임 카드에 알맞아요. 메시지 안에 작은 카드만 보여주고 전체 화면으로 펼치지 않는 카드에는 필요 없어요.

![전체 화면 게임을 닫은 뒤 입력창 위에 나타나는 ‘게임으로’ 입구](media/back-to-game.webp)

*전체 화면 게임을 닫은 뒤 입력창 위에 나타나는 ‘게임으로’ 입구*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/game-barrier --dir my-game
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
hearthroom component add community/game-barrier --dir my-game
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
export async function start({ sdk, manifest, url, use }) {
  const { createGame } = await use('game-core');
  const { createBarrier } = await use('game-barrier');
  const { default: definition } = await import(url('game/definition.mjs'));
  const game = createGame(definition, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const stage = sdk.stage.el();
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;padding:12px';
  stage.replaceChildren(root);

  const view = document.createElement('div');
  view.innerHTML = '<p></p><button style="min-height:44px">모으기</button>';
  const [count, button] = view.children;
  const draw = () => {
    count.textContent = game.state.count + ' / 5';
    button.disabled = game.state.count === 5;
  };
  button.onclick = () => {
    if (game.dispatch('collect', {}).ok) game.save.checkpoint();
  };
  game.on('state:change', draw);

  const barrier = createBarrier({
    sdk,
    game,
    root,
    mount: () => { root.append(view); draw(); },
    unmount: () => view.remove(),
    onNewGame: () => game.save.startNew(undefined, { replace: true }),
  });
  root.append(barrier.closeButton());

  if (!(await game.save.restore())) game.save.startNew();
  await barrier.whenPlayable();
  root.append(view);
  draw();
  barrier.mounted();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 왼쪽 위에 뒤로 가기 버튼이 있고, 아래에 ‘0 / 5’와 ‘모으기’가 보여요. 뒤로 가기 버튼을 누르면 대화로 돌아가고 입력창 위에 ‘게임으로’ 버튼이 나타나요. 누르면 이어서 할 수 있어요.

## API

### `createBarrier(options)`

| 옵션 | 필수 | 설명 |
|---|---|---|
| `sdk`, `game` | 예 | 플랫폼 인터페이스와 `game-core`로 만든 게임이에요. |
| `root` | 예 | 게임 화면의 바깥 요소예요. 안내 화면이 이 위를 덮어요. `position: relative`나 `absolute`를 지정하세요. |
| `mount()`, `unmount()` | 예 | 게임 화면을 올리고 치워요. 플레이어가 ‘게임으로’를 눌러 돌아오면 `mount()`를 다시 호출해요. |
| `onNewGame()` | 아니요 | 새 판을 시작해요. 이 함수를 넘겨야 저장 데이터를 못 찾았을 때 ‘대화 기록에서 복원’과 ‘새 판 시작’이 나타나요. 시작할 수 없으면 `false`를 돌려주세요. |
| `onRetry()` | 아니요 | 일반 대화의 AI 답변이 전달되지 않은 것이 확실할 때 ‘다시 시도’ 버튼이 추가돼요. |
| `needs` | 아니요 | 게임에 꼭 필요한 기능이에요. 기본값은 `['contexts']`예요. 일반 대화만 쓰고 AI를 따로 호출하지 않는 카드는 `[]` 값을 넘기세요. |
| `canRestore()` | 아니요 | `false`를 돌려주면 복원 선택지를 잠시 보여주지 않아요. |
| `onStripChange(height)` | 아니요 | 위쪽의 복원 띠가 나타나거나 사라질 때 호출돼요. `height`는 띠의 높이예요. |
| `text` | 아니요 | `BARRIER_TEXT`의 문구를 덮어써요. |
| `errorPrefix` | 아니요 | 오류 코드의 앞부분이에요. 기본값은 `HR`이에요. |

### 반환되는 객체

| 멤버 | 설명 |
|---|---|
| `closeButton({ className, onClose })` | 대화로 돌아가는 버튼이에요. 누르면 `onClose`를 먼저 실행한 다음 게임을 치워요. |
| `await whenPlayable()` | 플레이할 수 있을 때까지 기다렸다가 진행해요. 플레이할 수 없으면 여기서 멈추고 안내를 보여줘요. |
| `mounted()` | 게임 화면을 올렸다고 컴포넌트에 알려요. |
| `offerRestore()`, `offerHistoryRestore()` | 복원 창을 직접 열거나, 위쪽의 복원 띠를 보여줘요. |
| `blocked`, `restoreOffered` | 지금 안내 화면이 게임을 덮고 있는지, 복원할지 묻고 있는지를 알려줘요. |

순서가 중요해요. `createBarrier`는 `game.save.restore()`보다 먼저 호출해야 새로고침한 뒤에 끝나지 않은 단계를 이어받을 수 있어요.

## 오류 처리

다음 상황은 컴포넌트가 처리하니 화면을 직접 만들지 않아도 돼요.

| 상황 | 플레이어에게 보이는 것 |
|---|---|
| 이 카드나 대화에서는 AI를 호출할 수 없어요 | 전체 화면 안내와 대화로 돌아가는 버튼이에요. `whenPlayable()`은 계속 기다려요. |
| 일반 대화의 AI 답변이 실패했거나 결과가 확실하지 않아요 | 포인트가 차감됐는지에 대한 설명과 ‘게임으로’ 버튼이에요. 전달되지 않은 것이 확실하고 `onRetry`를 넘겼다면 ‘다시 시도’ 버튼도 나와요. |
| 이 대화의 저장 데이터를 찾지 못해요 | ‘대화 기록에서 복원’과 ‘새 판 시작’이 나와요. `game-core` 1.9.12 이상에서는 다시 이을 수 있는지 먼저 확인한 뒤에 복원 버튼을 보여줘요. `onNewGame`을 넘겨야 나와요. |
| 대화 기록에 이전 진행 상황이 있을 수 있어요 | 위쪽에 안내 띠가 나타나요. 게임은 끊기지 않아요. |

모든 안내에는 `HR-NO-CREDITS` 같은 짧은 코드가 붙어요. 플레이어가 문제를 알릴 때 함께 적을 수 있어요.

다음 두 가지는 직접 처리해야 해요.

- `game.locked`에 값이 있으면, 페이지를 새로고침해 달라고 글로 안내하세요.
- 게임 단계에서 AI 호출이 실패해도(`game.turn.run`의 결과가 `applied`가 아닐 때) 안내 화면은 뜨지 않아요. 화면에 직접 표시하거나 `community/game-turn-ux`를 함께 쓰세요.

## 제한과 자주 묻는 질문

**안내 화면의 위치가 이상하거나 화면을 다 덮지 않나요?**
`root`에 `position: relative`나 `absolute`가 있는지, 높이가 게임 화면 전체인지 확인하세요.

**게임을 닫았는데 ‘게임으로’가 나타나지 않나요?**
`sdk.stage.close()`로 닫았기 때문이에요. 대신 `closeButton()`을 쓰세요. 화면을 정리하고 입구를 올려 줘요.

**복원 띠가 게임 위쪽의 제목을 가리나요?**
`root`에 CSS 변수 `--hr-game-strip-top`을 설정하고, 값을 제목의 높이로 하세요.

**‘대화 기록에서 복원’이 왜 나타나지 않나요?**
이 대화의 기록만으로는 전체 진행 상황을 계산해 낼 수 없기 때문이에요. 모든 AI 단계에 `replay: 'none'`을 지정한 게임(예: `community/multi-context-table`을 쓰는 게임)에서는 나타나지 않아요.

**`onNewGame`을 넘겨도 ‘저장 없음’ 화면을 직접 만들어야 하나요?**
아니요. 뒤에서 자동으로 복원하지도 마세요. 컴포넌트가 보여주는 선택지와 충돌해요.
