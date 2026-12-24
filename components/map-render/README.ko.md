# 인터랙티브 지도

`<canvas>`에 지도를 그려요. 플레이어는 끌어서 옮기고, 확대·축소하고, 지역을 눌러 고를 수 있어요. 각 지역의 모양과 색은 직접 정해요. 세밀한 지형이 필요하면 아래에 직접 만든 바탕 그림을 깔 수도 있어요.

지도 데이터는 들어 있지 않고 지명을 대신 써 주지도 않지만, 지명을 어디에 두면 가장 잘 보이는지 계산해 주는 함수가 있어요.

**언제 쓰나요**: 세력도, 마을 지도, 스테이지 선택 지도처럼 지역을 눌러 고르는 화면에 알맞아요. 고정된 버튼 몇 개만 있는 장면 그림이라면 일반 웹 버튼이면 충분해요. 움직이는 캐릭터와 충돌 처리가 필요하면 `official/engine-phaser`를 쓰세요.

![map-render로 그린 세력 지도. 선택한 지역에 테두리가 있어요](media/cover.webp)

*map-render로 그린 세력 지도. 선택한 지역에 테두리가 있어요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/map-render --dir my-game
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
hearthroom component add community/map-render --dir my-game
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
  const { createMap, regionLayer } = await use('map-render');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:60vh;touch-action:none"></canvas><p>지역을 눌러 보세요</p>';
  const [canvas, note] = root.children;

  const names = { north: '서리바위 성채', west: '푸른숲 평원', east: '금모래 곶' };
  const colors = { north: '#4a7fc1', west: '#2f9d77', east: '#d9793a' };

  createMap({
    canvas,
    background: '#14233c',
    data: {
      viewBox: [0, 0, 200, 120],
      regions: [
        { id: 'north', path: 'M20,10L180,10L150,50L50,50Z' },
        { id: 'west', path: 'M50,50L100,50L100,110L20,110Z' },
        { id: 'east', path: 'M100,50L150,50L180,110L100,110Z' },
      ],
    },
    layers: [regionLayer({ fill: (region) => colors[region.id], stroke: '#fff', width: 1.5 })],
    onPick: (ids) => { note.textContent = names[ids[0]] ?? '지역을 눌러 보세요'; },
  });
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. `viewBox`는 지도 전체의 범위이고, `path`는 지역의 외곽선으로 `Mx,yLx,y…Z`처럼 써요. 좌표는 쉼표로 나누고, 모든 점 앞에 `L`을 붙여야 해요. 글자와 숫자 사이에는 공백을 넣으면 안 돼요. 이웃한 두 지역에 같은 좌표를 쓰면 경계가 딱 맞아요.

`<canvas>`에는 너비와 높이를 꼭 지정하고, 휴대폰에서 끌 수 있도록 `touch-action:none`도 넣으세요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 색이 다른 지역 세 곳이 보여요. 하나를 누르면 아래에 이름이 표시돼요. 끌어서 옮길 수 있고, 마우스 휠이나 두 손가락으로 확대·축소할 수 있어요.

## API

### `createMap(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `canvas` | 필수 | 그림을 그릴 `<canvas>` 요소예요. |
| `data` | 필수 | `{ viewBox: [x, y, 너비, 높이], regions: [{ id, path, label }] }`. `label`은 지명을 둘 추천 위치이고 생략할 수 있어요. |
| `layers` | 바탕 그림만 | 아래부터 위로 그릴 레이어예요. 지역 색칠은 `regionLayer()`를 쓰고, `{ draw(view) }` 객체를 넣어 직접 그릴 수도 있어요. |
| `onPick(ids, { x, y })` | 없음 | 플레이어가 지도를 눌렀을 때예요. 빈 곳을 누르면 `ids`가 빈 배열이에요. |
| `onHover(ids, point)` | 없음 | 마우스가 지역 위에 머물 때예요. |
| `background` | `'#e7e2d6'` | 지역 바깥의 바탕색이에요. |
| `initialView` | `'all'` | 처음에 보여줄 곳이에요. 지역 ID 묶음을 넣을 수 있어요. |
| `zoomRange` | `[0.5, 30]` | 확대·축소할 수 있는 범위예요. 1은 지도 전체가 딱 맞게 들어오는 크기예요. |
| `fitPadding` | `1.35` | 특정 지역에 맞출 때의 여백이에요. |
| `insets()` | 0 | 네 변이 다른 화면 요소에 가려지는 너비를 `{ top, right, bottom, left }` 형식으로 돌려줘요. |
| `lod(zoom, previous)` | 항상 0 | 확대 정도에 따라 세밀도 단계를 정해요. `createLOD()`로 만들어요. |
| `boundaries` | `false` | 여러 지역을 묶은 공통 외곽선을 그리려면 `true`로 설정해요. |
| `artwork`, `assetUrl` | 없음 | 직접 준비한 바탕 그림과 타일이에요. |
| `maxDpr`, `maxPixels` | `2`, 제한 없음(바탕 그림이 있으면 약 180만 픽셀) | 캔버스 해상도를 제한해요. 휴대폰에서 버거우면 낮추세요. |

| 멤버 | 설명 |
|---|---|
| `fit('all' 또는 지역 ID 배열)` | 딱 보이도록 카메라를 옮겨요. |
| `zoom(배율, x?, y?)` | 확대·축소해요. `zoom(0.5)`는 두 배로 확대하고, `zoom(2)`는 절반으로 축소해요. |
| `getCamera()`, `setCamera({ x, y, w })` | 카메라 위치를 읽고 써요. |
| `pick(x, y)` | 이 위치가 어느 지역인지 ID 배열로 돌려줘요. |
| `render()` | 다시 그려요. 색이 바뀌면 직접 호출해야 해요. |
| `resize({ width, height })` | 크기를 지정해요. 평소에는 요소 크기를 자동으로 따라가요. |
| `getState()`, `destroy()` | 지금 상태, 리스너 제거. |

### `regionLayer(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `fill(region, view)` | 없음 | 이 지역의 색을 돌려줘요. 돌려주지 않으면 칠하지 않아요. |
| `stroke`, `width` | 없음, `0.55` | 외곽선 색과 굵기예요. |
| `blend` | 반투명 겹치기 | 바탕 그림과 섞는 방식이에요. `null`이면 완전히 덮어요. |

### 직접 그리는 레이어

`draw(view)` 함수는 `ctx`, `camera`, `scale`, `width`, `height`, `lod`, `regions`, `paths`, `boundaries` 값과 다음 함수들을 받아요.

| 함수 | 설명 |
|---|---|
| `view.toScreen([x, y])` | 지도 좌표를 화면 위치로 바꿔요. |
| `view.screen()`, `view.world()` | 화면 좌표로 그릴지 지도 좌표로 그릴지 바꿔요. |
| `view.visible(id)` | 이 지역이 지금 보이는지 알려줘요. |
| `view.hit(id, x, y)` | 누를 수 있는 표시를 등록해요. 반지름은 22픽셀이에요. |
| `view.boundaries.update(groupOf).outline(id)` | 지역 묶음의 외곽선을 `{ path }` 묶음으로 가져와요. 하나씩 `ctx.stroke(path)`로 그리세요. 먼저 `boundaries` 옵션을 켜야 해요. |

### 그 밖의 함수

| 함수 | 설명 |
|---|---|
| `createLOD([{ enter, leave }])` | `lod` 옵션을 만들어요. |
| `createLabelLayout(options?)` | 지명을 둘 곳을 계산해요. 먼저 `prepare()`를 부르고, 묶음마다 `place()`를 호출해요. 자리가 없으면 이유를 알려줘요. |
| `createTextMeasure(ctx, font)` | 위에서 쓸 글자 크기를 재요. `font`에는 `(size) => size + 'px sans-serif'` 같은 함수를 넣어요. |
| `createBoundaries(options?)` | 공통 외곽선만 따로 계산해요. |
| `ringsOf`, `pointInRing`, `regionContains`, `crossesBox` | 도형 계산이에요. |
| `createCoordinateTransform(meta, { proj })` | 경위도를 지도 좌표로 바꿔요. `mproj`는 직접 준비해야 해요. |
| `ensureResource(identity, options)`, `sameResource(a, b)` | 큰 지도 데이터를 내려받고 대조해요. |

바탕 그림 관련으로는 `createArtwork`, `validateManifest`, `selectTiles`, `unpackHydro`, `viewportFor`와 기본값 `DEFAULT_LIMITS`, `DEFAULT_LABEL_THRESHOLD`, `DEFAULT_WATER_STYLE`도 있어요.

## 오류 처리

| 상황 | 원인과 해결 |
|---|---|
| `createMap: canvas and data { viewBox, regions } are required` | 캔버스, 범위, 지역 중 하나가 없어요. `<canvas>`가 페이지에 있는지 먼저 확인하세요. |
| 지역이 나타나지 않음 | `path`의 좌표를 쉼표가 아닌 공백으로 나눴거나, 색을 칠하는 레이어가 없어요. |
| 보이는데 눌리지 않음 | `path`에서 `L`을 생략했거나, 글자 뒤에 공백을 넣었거나, `H`, `V`, 소문자를 썼어요. 모든 점을 `Lx,y` 형식으로 쓰세요. |
| `getState().artwork.status` 값이 `'unavailable'` | 바탕 그림 목록이나 첫 바탕 그림을 불러오지 못했어요. 지역은 그대로 보이고 누를 수 있어요. |
| `ensureResource`에서 `MAP_MISMATCH`, `MAP_NETWORK`, `MAP_STALE` 발생 | 순서대로, 내용이 등록한 것과 달라요. 다운로드에 실패했어요. 다 불러왔을 때는 이미 필요 없어졌어요. |

`draw`, `fill` 안에서 난 오류는 그대로 밖으로 전달되고, 그때의 그리기는 끝까지 되지 않아요.

## 제한과 자주 묻는 질문

**곡선을 쓸 수 있나요?**
아니요, 직선만 돼요. 그림 편집 프로그램에서 곡선을 점이 더 많은 꺾은선으로 먼저 바꾸세요.

**휴대폰을 가로로 돌렸는데 왜 다시 맞춰지지 않나요?**
처음 한 번만 자동으로 맞추고, 그 뒤에는 플레이어가 보던 위치를 유지해요. 전체 지도를 다시 보려면 방향이 바뀔 때 `fit('all')` 메서드를 호출하세요.

**`layers`를 넘겼더니 바탕 그림이 사라졌어요.**
`layers`는 기본값을 통째로 바꿔요. 바탕 그림을 남기려면 `['artwork', 'water', regionLayer(…)]` 형태로 쓰세요.

**바탕 그림에 크기 제한이 있나요?**
타일은 한 번에 최대 6장을 쓰고, 목록, 바탕 그림, 수면 파일, 타일을 합쳐 1.5 MB 이내여야 하고, 그중 타일은 1 MB 이내여야 해요. 넘으면 바탕 그림이 표시되지 않아요.

**나갈 때는 무엇을 해야 하나요?**
`destroy()`를 호출하세요.
