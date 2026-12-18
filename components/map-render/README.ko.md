# 인터랙티브 지역 지도

이 컴포넌트(`community/map-render`)는 국가, 주, 구역, 방처럼 이름이 붙은 영역 지도를 `<canvas>`에 그려 줘요. 플레이어는 드래그 이동, 핀치·휠 확대/축소, 탭 선택을 할 수 있고, 데스크톱에서는 마우스 호버 미리보기도 지원해요. 각 영역의 모양과 의미, 색상은 카드가 정하고, 카메라 이동, 터치·마우스 입력, 클릭 판정, 화면이 멈추지 않도록 하는 프레임 분할 그리기는 컴포넌트가 맡아요.

필요하면 검증된 일러스트 배경(확대할수록 선명한 타일과 강·호수 로드)을 아래에 깔거나, 같은 세력의 여러 영역을 하나의 외곽선으로 묶고, 서로 겹치지 않는 라벨 위치를 계산할 수도 있어요.

**언제 쓰나요**: 전략, 영토 점령, 여행, 지역 탐험처럼 많은 구역을 모바일에서도 매끄럽게 탭하고 살펴보는 카드에 잘 맞아요. 타일 격자나 스프라이트 게임은 `official/engine-phaser`나 `official/engine-three`를 쓰고, 정적인 이미지 한 장이라면 일반 `<img>`가 더 간단해요.

![community/map-render로 렌더링한 세력 색상, 선택 외곽선, 라벨이 포함된 인터랙티브 지역 지도](media/preview.webp)

*`community/map-render`로 렌더링한 세력 색상, 선택 외곽선, 라벨이 포함된 인터랙티브 지역 지도*

## 설치

```sh
hearthroom component add community/map-render --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않아 단독으로도, 다른 상태 관리와 함께도 쓸 수 있어요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `map-render`)을 붙여 두세요.

## 최소 예제

```js
const { createMap, regionLayer, createLOD } = await import(url('map-render'));

// 지역 데이터는 ensureResource()로 검증하며 불러올 수도 있어요
const data = await (await fetch(url('regions'))).json();
// data = { viewBox: [0, 0, 1000, 600], regions: [{ id: 'north', path: 'M0,0L500,0L500,300L0,300Z' }, ...] }

const owner = { north: 'red' };                       // 카드 상태(예: game-core)
const colours = { red: '#c0392b', blue: '#2e86c1' };

const map = createMap({
  canvas: document.querySelector('#map'),
  data,
  lod: createLOD([{ enter: 2, leave: 1.6 }]),
  layers: [regionLayer({ fill: (r) => colours[owner[r.id]] ?? null, stroke: '#333' })],
  onPick: (ids) => { if (ids[0]) showRegionPanel(ids[0]); },
});
// 이후 갱신: owner.north = 'blue'; map.render();   나갈 때 정리: map.destroy();
```

## API

### `createMap(options)`

캔버스 지도를 만들고 포인터·휠 이벤트를 연결한 뒤 프레임 분할로 지오메트리를 구축해요. `canvas`, `data.viewBox`, `data.regions`가 빠지면 `TypeError`를 던져요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `canvas` | 예 | — | 대상 `<canvas>` 요소. CSS 크기를 자동으로 측정해요 |
| `data` | 예 | — | `{ viewBox: [x,y,w,h], regions: [{ id, path, label? }], reference?, adjacency? }`. `adjacency`는 `boundaries` 사용 시에만 필요 |
| `assetUrl` | 아니오 | — | `(key, purpose) => string`. `artwork` 사용 시 필수(없으면 `artwork` 무시) |
| `artwork` | 아니오 | `null` | 일러스트 배경 설정 `{ descriptor: { key, sha256 }, layout: { bases, scales }, limits?, water? }` |
| `layers` | 아니오 | `['artwork', 'water']` | 그리기 순서. `'artwork'`, `'water'` 또는 `{ draw(view) }` 레이어. `draw`가 `false`를 반환하면 다음 프레임에 이어서 그려요 |
| `background` | 아니오 | `'#e7e2d6'` | 캔버스 배경색 |
| `insets` | 아니오 | 모두 `0` | `() => { top, right, bottom, left }`. 카드 UI가 가리는 여백(CSS px) |
| `lod` | 아니오 | 레벨 `0` | `(zoom, previous) => level`. `createLOD()` 반환값을 넘기세요 |
| `zoomRange` | 아니오 | `[0.5, 30]` | 전체 맞춤 배율 기준 최소·최대 확대 범위 |
| `fitPadding` | 아니오 | `1.35` | `fit()` 호출 시 여백 계수 |
| `initialView` | 아니오 | `'all'` | 초기 시점. `'all'` 또는 지역 ID 배열 |
| `maxDpr` | 아니오 | `2` | 기기 픽셀 비율 상한 |
| `maxPixels` | 아니오 | 배경 시 180만 / 그 외 무제한 | 캔버스 픽셀 예산 상한 |
| `boundaries` | 아니오 | `false` | `true`면 그룹 외곽선 인덱스를 `view.boundaries`에 준비해요 |
| `onPick` | 아니오 | — | `(ids, { x, y }) => void`. 탭 선택 시 호출 |
| `onHover` | 아니오 | — | `(ids, { x, y } \| null) => void`. 마우스 300 ms 정지 시 호출, 벗어나면 `([], null)` |

### 반환 객체와 레이어 `view`

| 멤버 | 설명 |
|---|---|
| `setCamera(c)`, `getCamera()` | 현재 카메라 위치와 배율을 설정하거나 읽어요 |
| `fit(target)` | `'all'` 또는 지정한 지역 ID 배열에 시점을 맞춰요(수동 호출 후 자동 맞춤 중단) |
| `zoom(factor, x?, y?)` | 카메라를 확대/축소해요(`factor < 1`이면 확대) |
| `resize(size?)` | 캔버스 크기를 다시 재거나 직접 지정해요 |
| `pick(x, y)` | 지정한 캔버스 좌표에서 적중한 ID 배열을 반환해요 |
| `render()` | 다시 그리기를 요청해요 |
| `getState()` | 카메라, 크기, DPR, LOD, 지오메트리 준비 여부, 배경 상태를 읽어요 |
| `destroy()` | 리스너를 제거하고 리소스를 정리해요 |

커스텀 레이어 `draw(view)`의 `view`는 `ctx`, `camera`, `scale`, `dpr`, `width`, `height`, `viewport`, `lod`, `frame`, `artwork`(배경이 그려졌는지 여부), `regions`, `paths`, `boxes`, `boundaries`, `visible(id)`, `toScreen([x, y])`, `world()`, `screen()`, `clipBounds()`, 그리고 `hit(id, x, y)`(반경 22 CSS px 마커 판정 등록, 지역 판정보다 우선)를 제공해요.

### 보조 함수와 기본 상수

| 내보내기 | 설명 |
|---|---|
| `regionLayer(options)` | 지역 채우기·테두리 레이어를 만들어요. `fill(region, view)`가 색이나 `null`(건너뜀)을 반환해요. 배경 위 기본 블렌드는 `multiply`(알파 `0.64`), 불투명 채우기는 `blend: null` |
| `createLOD(steps)` | 오름차순 `{ enter, leave }` 임계값으로 히스테리시스 LOD 함수를 만들어요 |
| `createLabelLayout(options)` | 보이는 그룹의 라벨 위치(영역 내부 또는 최대 33 px 지시선)를 계산해요. 실제 그리기는 카드가 담당해요 |
| `createTextMeasure(ctx, font)` | 글자 크기를 재고 캐시해요. `(text, size)`를 반환하므로 `place()`에는 `(s) => m(name, s)`로 감싸 넘기세요 |
| `createBoundaries(options)` | 인접 정보를 바탕으로 같은 그룹의 내부 경계를 지워 하나의 외곽선으로 묶어요 |
| `ensureResource(identity, options)`, `sameResource(a, b)` | 에셋 키로 지역 JSON을 불러와 신원과 SHA-256을 검증해요(최대 1 MiB, 동시 요청 공유) |
| `createCoordinateTransform(metadata, { proj })` | 주입한 투영 엔진으로 경위도와 지도 좌표를 상호 변환해요 |
| `ringsOf`, `pointInRing`, `regionContains`, `crossesBox` | 다각형·선분 지오메트리 보조 함수 |
| `DEFAULT_WATER_STYLE`, `DEFAULT_LIMITS`, `DEFAULT_LABEL_THRESHOLD` | 수계 스타일, 배경 예산 상한, 라벨 임계값 기본 상수 |

## 자주 묻는 질문

**지역 경로에 곡선(베지어 곡선, 원호)을 쓸 수 있나요?**
안 돼요. `path` 문자열은 절대 좌표 `M`/`L` 직선과 `Z` 닫기(쉼표 구분 `x,y`)만 파싱해요. 곡선은 그려지더라도 클릭 판정, 라벨 배치, 그룹 외곽선 계산이 틀어져요.

**지도를 열자마자 잠시 빈 화면이 나와요.**
페이지가 멈추지 않도록 지오메트리 인덱싱과 그리기를 약 6 ms 단위로 나눠 처리해요. 모든 지역 인덱싱과 폰트 로딩이 끝나고 캔버스 크기가 0보다 커질 때까지 빈 화면이 유지돼요.

**일러스트 배경 로딩에 실패하면 지도 전체가 깨지나요?**
아니요. 해시 불일치, 크기 오류, 네트워크 실패가 나도 예외를 던지지 않고 `getState().artwork.status`만 `'unavailable'`로 바뀌며, 벡터 지역은 정상적으로 그려져요.

**타일 배경의 메모리 제한은 어떻게 되나요?**
기본 상한은 상주 타일 최대 6장(코어 512 px + 여백 2 px), 매니페스트 96 KiB, 초기 로드 1.5 MB, 타일 세트 1 MB, 캔버스 180만 픽셀(초과 시 DPR 자동 하향)이에요. 타일은 카메라가 90 ms 멈춘 뒤 하나씩 불러와요.

**더블 탭 확대를 했는데 `onPick`도 함께 호출돼요.**
300 ms 안의 더블 탭은 화면을 확대하지만, 첫 번째 탭 시점에 `onPick`이 먼저 발생해요. 또한 `view.hit()`으로 등록한 마커 판정은 다시 그릴 때마다 초기화되므로 레이어 `draw(view)` 안에서 매번 다시 등록하세요.
