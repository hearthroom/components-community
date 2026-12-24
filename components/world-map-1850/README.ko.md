# 1850년 세계 지도

코드 열 줄 남짓이면 끌어서 옮기고, 확대·축소하고, 눌러 고르고, 주인까지 바꿀 수 있는 1850년 세계 지도를 카드에 넣을 수 있어요. 컴포넌트에는 255개 지역, 129개 세력, 363개 도시와 지형, 강과 호수, 육지·해상 인접 정보가 들어 있어요. 지역, 세력, 도시 이름은 중국어 번체, 중국어 간체, 영어, 일본어, 한국어 5개 언어를 지원하며 플레이어 언어에 따라 자동으로 바뀌어요. 이 컴포넌트는 `community/map-render`(인터랙티브 지도)를 바탕으로 만들어졌고, 설치할 때 함께 설치돼요.

**언제 쓰나요**: 전략 게임, 역사 시나리오, 외교·전쟁 시뮬레이션, 출신 국가 선택 화면에 알맞아요. 현대 배경이나 정확한 국경이 필요한 교육·연구, 거리 단위의 지도에는 맞지 않아요. 직접 지도를 그리려면 `community/map-render`를 쓰세요. 턴, 경제, AI, 저장 기능은 카드 쪽에서 직접 구현해야 해요.

휴대폰에서 처음 불러올 때는 약 600 KB이고, 휴대폰 시뮬레이션 환경(CPU 4배 감속, 네트워크 10 Mbps)에서 측정했을 때 약 3초 만에 그리기가 끝나요. 플레이어가 지도를 확대하면 그때 약 750 KB의 강·호수 데이터와 더 세밀한 지형을 내려받아요. 지형 파일을 불러오지 못해도 지역, 색, 이름은 그대로 보이고 누를 수도 있어요. 컴포넌트 파일이 약 250개라서, 제작자가 처음 `hearthroom card push`를 실행할 때는 몇 분이 걸릴 수 있어요. 중간에 끊기면 다시 실행하세요. 남은 파일만 올라가요.

지도 이름은 1850년 전후에 통용되던 명칭을 따랐고, 경계는 1850년 당시의 실효 지배와 종번 관계를 기준으로 통일했어요. 게임을 위해 단순화한 것으로, 많은 경계선이 당시 위치와 대략적으로만 맞고, 직선으로 나눈 곳도 있어요. 역사적 국경 고증 자료로 쓸 수 없으며 어떠한 현대적 입장도 대변하지 않아요.

![서유럽을 확대한 1850년 세계 지도. 프랑스 남부가 선택돼 있어요](media/preview.en.webp)

*서유럽을 확대한 1850년 세계 지도. 프랑스 남부가 선택돼 있어요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/world-map-1850 --dir my-game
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
hearthroom component add community/world-map-1850 --dir my-game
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
  const { createWorldMap } = await use('world-map-1850');

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<canvas style="display:block;width:100%;height:80vh;touch-action:none"></canvas><p style="margin:8px 12px">지역을 눌러 보세요</p>';
  const [canvas, note] = root.children;

  const map = await createWorldMap({
    canvas, manifest, url, use, sdk,
    onPick(region, power) {
      map.select(region?.id);
      note.textContent = region ? `${region.name}(${power?.name ?? '주인 없음'})` : '바다';
    },
  });
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. `manifest`, `url`, `use`는 `createWorldMap`에 그대로 넘겨 지도 데이터와 인터랙티브 지도 컴포넌트를 불러오게 해요.

`<canvas>`에는 너비와 높이를 꼭 지정하고, 휴대폰에서 끌 수 있도록 `touch-action:none`도 넣으세요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 1850년 세계 지도가 보여요. 아무 지역이나 누르면 선택 테두리가 생기고 아래에 지역 이름과 소속 세력이 표시돼요. 바다를 누르면 아래에 '바다'가 표시돼요. 끌어서 옮길 수 있고, 마우스 휠이나 두 손가락으로 확대·축소할 수 있어요.

## API

### `createWorldMap(options)`

`createWorldMap(options)`는 비동기(`async`) 함수이므로 호출할 때 `await`를 붙여야 해요. 완료되면 지도 객체를 돌려줘요.

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `canvas` | 필수 | 지도를 그릴 `<canvas>` 요소예요. |
| `manifest`, `url`, `use` | 필수 | `start()`에서 받은 인자를 그대로 넘기세요. |
| `sdk` | 없음 | 플레이어 언어를 자동으로 따를 때 써요. |
| `language` | `sdk` 또는 브라우저 설정 따름 | 표시 언어를 지정해요. `'zh-Hant'`, `'zh-Hans'`, `'en'`, `'ja'`, `'ko'`를 쓸 수 있어요. `sdk`도 없고 이 옵션도 지정하지 않으면 브라우저 언어를 따라가요. |
| `owners` | 없음 | 시작할 때부터 주인을 바꿀 지역이에요. `{ 지역ID: 세력ID }` 형식으로 쓰며, 저장한 데이터를 불러올 때도 써요. |
| `powers` | 없음 | 세력을 새로 추가하거나 덮어써요. `{ ID: { name, color, capital } }` 형식이에요. `name`은 문자열이거나 `{ 'zh-Hant': …, en: … }` 객체로 줄 수 있어요. |
| `layers` | 모두 켜짐 | 처음에 꺼 둘 레이어예요. 예: `{ cities: false }`. `powers`(세력 색), `terrain`(지형), `water`(강과 호수), `cities`(도시), `names`(이름)를 쓸 수 있어요. |
| `view` | `'fill'` | 처음에 보여줄 위치예요. `'fill'`은 세로 화면에서 높이를 꽉 채우고, 가로 화면에서는 전체 지도를 보여줘요. `'all'`, 세력 ID, 지역 ID, 지역 ID 배열도 넣을 수 있어요. |
| `insets()` | 없음 | 네 변이 다른 화면 요소에 가려지는 픽셀 수를 `{ top, right, bottom, left }` 형식으로 돌려줘요. |
| `font` | 세리프 글꼴 | 지명에 쓸 글꼴이에요. CSS의 `font-family`와 같은 형식으로 써요. |
| `onPick(region, power, { x, y, city, hits })` | 없음 | 플레이어가 지도를 눌렀을 때 호출돼요. 바다를 누르면 `region`과 `power`가 `null`이고, 도시 근처를 누르면 `city`에 값이 들어와요. `hits`는 누른 자리에 있는 직접 만든 표시의 ID예요. `draw` 안에서 `view.hit(ID, x, y)`로 등록해요. |
| `draw(view)` | 없음 | 가장 위에 군대나 경로처럼 직접 만든 요소를 그려요. `view` 사용법은 인터랙티브 지도의 '직접 그리는 레이어'를 참고하세요. |
| `era` | 없음 | 다른 시대의 세력 데이터로 바꿔요. 형식은 `data/powers-1850.json`과 같아요. |
| `mapRender` | 없음 | `use`를 쓰지 않을 때 인터랙티브 지도 모듈을 직접 넘겨요. |

| 멤버 | 설명 |
|---|---|
| `region(ID)` | `{ id, name, owner, indirect, areaKm2, land, sea, cities }`를 돌려줘요. `indirect`는 빗금을 그리는지 여부이고, `land`와 `sea`는 육지와 해상으로 인접한 지역 ID 목록이에요. |
| `power(ID)` | `{ id, name, color, kind, relation, suzerain, capital, regions }`를 돌려줘요. `kind`는 `'state'` 또는 `'group'`, `relation`은 `'dependency'`, `'tributary'`, `null` 중 하나예요. |
| `city(ID)` | `{ id, name, region, rank, port }`를 돌려줘요. |
| `regionIds()`, `powerIds()` | 모든 지역 ID 또는 세력 ID를 돌려줘요. |
| `neighbors(지역ID, { sea })` | 인접한 지역 ID를 돌려줘요. `{ sea: false }`로 주면 육지만 포함해요. |
| `owner(지역ID)` | 소속 세력 ID를 돌려줘요. 주인이 없으면 `null`이에요. |
| `setOwner(지역, 세력ID)` | 주인을 바꾸고 다시 그려요. 지역에는 ID 하나나 ID 배열을 넣거나, `setOwner({ 지역: 세력 })`처럼 객체로 넘길 수 있어요. 세력에 `null`을 넣으면 주인이 없어져요. |
| `changes()` | 시작할 때와 달라진 지역만 돌려줘요. 그대로 저장했다가 다음에 `owners`로 넘기면 돼요. |
| `select(지역ID 또는 배열)` | 선택 테두리를 그려요. 인자를 비우면 선택이 해제돼요. |
| `show({ names: false })` | 레이어를 켜고 꺼요. |
| `setLanguage('ja')` | 언어를 바꿔요. 비동기(`async`) 함수예요. |
| `fit(대상)` | `'all'`, `'fill'`, 세력, 지역, 지역 배열에 맞춰 카메라를 옮겨요. 세력에 해외 영토가 있으면 함께 들어오게 맞춰요. |
| `render()` | 지도를 다시 그려요. `draw`에서 쓰는 데이터가 바뀌었을 때 호출하세요. |
| `map` | 내부의 인터랙티브 지도 객체예요. `zoom`, `getCamera` 같은 기능이 필요할 때 쓰세요. |
| `destroy()` | 리스너를 제거해요. |

### 주인 변경과 저장

게임 도중 영토 소유권을 바꾼 뒤 `changes()`를 호출하면 시작할 때와 달라진 지역 목록을 얻을 수 있어요. 이 데이터를 저장해 두었다가 다음에 지도를 만들 때 `owners`로 넘기면 진행 상태가 그대로 복원돼요.

```js
map.setOwner(['korea', 'ryukyu'], 'japan');

const saved = map.changes();

map.destroy();
const restored = await createWorldMap({
  canvas, manifest, url, use, sdk,
  owners: saved,
});
```

## 다른 시대로 바꾸기

내장 지리 데이터에는 연도 정보가 없어요. 다른 시대를 만들려면 새 세력 데이터만 준비해서 `era` 옵션으로 넘기면 돼요. 형식은 `data/powers-1850.json`과 같아요.

```json
{
  "version": 1,
  "year": 1900,
  "powers": [
    {
      "id": "example",
      "name": "예시 세력",
      "color": "#4a7fc1",
      "kind": "state",
      "capital": "city-id",
      "relation": null,
      "suzerain": null
    }
  ],
  "owners": { "region-id": "example" },
  "dependencies": { "region-id": "suzerain-id" }
}
```

`owners`에는 모든 지역의 주인을 지정해야 하고, `dependencies`에 넣을 내용이 없으면 `{}`로 비워 두세요. `powers`의 `capital`, `relation`, `suzerain`은 생략할 수 있어요. 지역과 도시 이름은 1850년 당시 명칭이 그대로 쓰여요.

## 오류 처리

| 상황 | 원인과 해결 |
|---|---|
| `… is not in the card's asset list` | 에셋 목록이 아직 갱신되지 않았어요. `hearthroom media manifest`를 실행하세요. |
| `there is no region` / `no power` | ID를 잘못 입력해 해당 변경 전체가 적용되지 않았어요. 직접 추가한 새 세력이라면 `powers`에 먼저 등록하세요. |
| `could not be downloaded` | 파일 다운로드에 실패해 오류가 발생했어요. 다시 호출해 보세요. |
| `pass use from start()…` | `createWorldMap`을 호출할 때 `use`를 넘기지 않았어요. |
| `map.map.getState().artwork.status` 값이 `'unavailable'` | 지형 파일을 불러오지 못했어요. 나머지 지역, 색, 이름은 그대로 보여요. |
| 지도가 하얗게 비어 있음 | `<canvas>`에 높이가 지정되지 않았어요. |

## 자주 묻는 질문

**왜 어떤 곳에는 빗금이 있나요?**
전 세계 공통으로 '한 국가가 직접 통치하지 않는' 지역을 같은 빗금으로 표시해요. 여러 민족·정체가 혼재된 지역, 속국, 조공국, 번속 형태로 지배하는 지역이 여기에 해당해요. 속국은 종주국의 색을 쓰고, 조공국은 자기 색을 써요. 지역의 주인이 바뀌면 번속 빗금은 사라져요.

**왜 어떤 도시는 이름이 보이지 않나요?**
지도를 확대하면 나타나요. 화면이 너무 좁을 때는 수도를 우선해서 보여줘요.

**세력 색을 바꿀 수 있나요?**
네. 지도를 만들 때 `powers`에서 새 색을 지정하면 돼요. 예: `powers: { qing: { color: '#…' } }`.

**지역과 세력 ID는 어디서 찾나요?**
`regionIds()`와 `powerIds()`를 호출해 출력해 보거나, 컴포넌트 안의 `data/names.ko.json`과 `data/powers-1850.json`을 직접 확인하세요.

**지도의 데이터 출처는 무엇인가요?**
자연 지리는 Natural Earth 퍼블릭 도메인 데이터를, 지형은 NOAA ETOPO 2022(CC0)를 썼고, 도시의 사료 출처는 `SOURCES.md`에 정리돼 있어요. 이 지도는 항해 용도로 쓸 수 없으며 정확성을 보증하지 않아요.
