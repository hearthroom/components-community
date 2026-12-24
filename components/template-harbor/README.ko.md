# 항구 미니게임 템플릿

바로 플레이할 수 있고, 고쳐서 나만의 게임으로 만들 수도 있는 완성된 작은 게임이에요. 플레이어는 6×6 바다에서 배를 몰아 화물 상자를 줍고 부두로 돌아와 팔아요. 연료가 떨어지기 전에 코인 10개를 벌면 이겨요. 도중에 AI가 연기하는 항만장에게 다음 날씨를 정해 달라고 할 수 있어요.

규칙만 들어 있고 화면은 직접 만들어야 해요. 배우기 위한 템플릿이라서, 그대로 올릴 수 있는 작품은 아니에요.

**언제 쓰나요**: 게임 카드를 처음 만들면서 규칙, 랜덤, 이벤트, AI 단계를 어떻게 함께 쓰는지 보고 싶을 때 알맞아요. 이미 만든 규칙이 있다면 필요 없어요.

![항만장의 날씨 예보가 적용되어 바다에 폭풍이 친 화면](media/forecast.webp)

*항만장의 날씨 예보가 적용되어 바다에 폭풍이 친 화면*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/template-harbor --dir my-game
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
hearthroom component add community/template-harbor --dir my-game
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

설치하면 항만장의 AI 설정(`contexts/harbormaster.json`)과 `card.json`의 `weather` 도구도 함께 추가되니 직접 복사하지 않아도 돼요.

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { harbor, SIZE, DOCK, GOAL, crateCells } = await use('template-harbor', 'dist/harbor.mjs');
  const game = createGame(harbor, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = `
    <pre style="font-size:22px;line-height:1.5"></pre>
    <p id="info"></p>
    <button data-dir="n">↑</button> <button data-dir="s">↓</button> <button data-dir="w">←</button> <button data-dir="e">→</button>
    <button id="dock">부두에서 팔기</button> <button id="ask">항만장에게 날씨 묻기</button>
    <p id="line"></p>`;
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const { boat, coins, cargo, fuel, weather, over } = game.state;
    const crates = crateCells(game.state).map(([x, y]) => x + ',' + y);
    let map = '';
    for (let y = 0; y < SIZE; y += 1) {
      for (let x = 0; x < SIZE; x += 1) {
        if (x === boat.x && y === boat.y) map += '⛵';
        else if (crates.includes(x + ',' + y)) map += '📦';
        else map += x === DOCK.x && y === DOCK.y ? '⚓' : '🌊';
      }
      map += '\n';
    }
    $('pre').textContent = map;
    $('#info').textContent = `코인 ${coins}/${GOAL}  화물 ${cargo}  연료 ${fuel}  날씨 ${weather}  ${over ?? ''}`;
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('[data-dir]')) {
    button.onclick = () => game.dispatch('move', { dir: button.dataset.dir });
  }
  $('#dock').onclick = () => {
    if (game.dispatch('dock', {}).ok) game.save.checkpoint();
  };
  game.on('weather:changed', (event) => { $('#line').textContent = event.line || event.kind; });
  $('#ask').onclick = async () => {
    $('#ask').disabled = true;
    try {
      await game.turn.run([{ step: 'forecast' }]);
    } catch (err) {
      $('#line').textContent = '항만장이 대답하지 않았어요 ' + (err.code ?? '');
    }
    $('#ask').disabled = false;
  };

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('start', {});
  }
  draw();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 아이콘으로 그린 바다, 코인과 연료 숫자, 방향 버튼이 보여요. 방향 버튼으로 화물 상자 위에 가면 상자를 주워요. 닻이 있는 곳으로 돌아와 ‘부두에서 팔기’를 누르면 코인으로 바뀌어요. ‘항만장에게 날씨 묻기’를 누르면 날씨와 항만장의 말이 바뀌어요. 팔 때와 날씨를 물을 때 저장되고, 새로고침하면 그 시점으로 돌아가요. 화물 상자의 위치는 판마다 달라요. 미리보기의 AI는 모의 AI라서 포인트를 쓰지 않아요.

## API

### `dist/harbor.mjs`에서 내보내는 것

| 이름 | 설명 |
|---|---|
| `harbor` | `createGame`에 넘기는 게임 규칙 |
| `SIZE`, `DOCK`, `GOAL` | 바다 한 변의 길이 6, 부두 좌표 `{ x, y }`, 클리어에 필요한 코인 10 |
| `crateCells(state)` | 화물 상자 위치, `[[x, y], …]` |

### 명령

| 명령 | 쓸 수 있는 주체 | 설명 |
|---|---|---|
| `start` | 플레이어, 시스템 | 첫 화물 상자를 놓아요. 새 판을 시작한 뒤 한 번 호출하세요. |
| `move` | 플레이어 | `{ dir }` 값으로 `n`, `s`, `e`, `w`를 받아요. 한 칸에 연료 1을 쓰고, 폭풍일 때는 2를 써요. 안개가 끼면 상자를 두 개까지만 실어요. |
| `dock` | 플레이어 | 부두에서 화물을 팔고 연료 4를 보충해요. 잔잔한 날씨(`calm`)에는 가격이 두 배예요. |
| `weather` | AI, 시스템 | `{ kind, line }` 값이에요. `kind`는 `calm`, `fog`, `storm` 중 하나이고, `line`은 항만장의 한마디예요. |

AI 단계의 이름은 `forecast`예요. `game.turn.run([{ step: 'forecast' }])`로 실행하세요.

### 이벤트

`harbor:started`, `boat:moved`, `crate:picked`, `cargo:sold`, `weather:changed`, `harbor:over`(`result`는 `won` 또는 `lost`).

## 오류 처리

명령이 규칙에 맞지 않으면 `game.dispatch`가 `{ ok: false, error }`를 돌려줘요.

| `error` | 원인 |
|---|---|
| `not started`, `not playing` | 아직 `start`를 호출하지 않았거나 이번 판이 이미 끝났어요. |
| `already started` | `start`를 두 번 호출했어요. 저장을 불러왔을 때는 다시 호출하지 마세요. |
| `off the map` | 바다 밖으로 나가려고 했어요. |
| `not at the dock`, `no cargo` | 부두에 있지 않거나 배에 화물이 없어요. |
| `game over` | 이번 판은 이미 끝났어요. 새 판을 시작하세요. |

항만장의 대답이 형식에 맞지 않으면 게임이 코인 수에 따라 날씨를 골라서 멈추지 않아요. 호출 전체가 실패하면 `game.turn.run`이 오류를 던지니, 예제처럼 `try`로 잡으세요.

## 제한과 자주 묻는 질문

**2D나 3D 화면으로 바꾸고 싶나요?**
`community/engine-phaser`나 `community/engine-three`를 추가로 설치하세요. 두 컴포넌트의 `dist/templates/harbor.mjs`에는 이 게임에 맞는 장면 `harborScene`이 있고, 이 규칙도 이미 들어 있어요.

**나만의 게임으로 바꾸려면 어떻게 하나요?**
[규칙의 소스 코드](https://github.com/hearthroom/components-community/blob/main/components/template-harbor/src/harbor.mjs)를 내 파일로 복사한 다음 고치고, `id` 값도 꼭 바꾸세요. 설치된 파일을 직접 고치면 업데이트할 때 덮어써져요.

**날씨를 물으면 포인트가 드나요?**
실제 카드에서는 들어요. 호출할 때마다 실제 사용량만큼 계산돼요. 플레이어가 버튼을 누를 때만 호출해요.
