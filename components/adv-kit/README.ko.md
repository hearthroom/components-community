# 비주얼 노벨 키트

비주얼 노벨을 만들 때 쓰는 기능이에요. 장면을 바꿀 때의 페이드와 암전, 눈을 깜빡이며 말하는 스탠딩, 배경 음악 전환, 갤러리 해금, 저장과 되감기가 있고, 하나씩 따로 쓸 수 있어요.

언제 어떤 그림으로 바꿀지를 맡고, 화면은 카드에서 보여줘요. 배경 그림, 대화창, 저장 화면, 그림과 음악은 직접 준비해야 해요.

**언제 쓰나요**: 장면, 스탠딩, 갤러리가 있는 스토리 카드에 알맞아요. AI 답변을 한 문장씩 보는 대화창으로 만들려면 `community/beat-pager` 컴포넌트와 함께 쓰세요. 일반 채팅에 그림 한 장만 넣고 싶다면 필요 없어요.

![adv-kit으로 장면을 바꾸는 비주얼 노벨 화면. 배경, 스탠딩, 대사가 보여요](media/cover.webp)

*adv-kit으로 장면을 바꾸는 비주얼 노벨 화면. 배경, 스탠딩, 대사가 보여요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/adv-kit --dir my-game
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
hearthroom component add community/adv-kit --dir my-game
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
  const { createSceneTable, createSceneDirector } = await use('adv-kit');

  sdk.stage.open('full');
  const root = document.createElement('div');
  root.style.cssText = 'position:relative;height:100dvh;color:#fff;transition:background-color .6s';
  sdk.stage.el().append(root);
  root.innerHTML = '<p id="line" style="padding:24px;font-size:20px"></p>'
    + '<strong id="caption" style="position:absolute;left:24px;bottom:96px;z-index:2;font-size:28px"></strong>'
    + '<div id="black" style="position:absolute;inset:0;background:#000;opacity:0;pointer-events:none"></div>'
    + '<button id="next" style="position:absolute;left:24px;bottom:24px;z-index:3;min-height:44px">다음 장면</button>';
  const [line, caption, black, next] = ['line', 'caption', 'black', 'next'].map((id) => root.querySelector('#' + id));

  const director = createSceneDirector({
    table: createSceneTable({
      places: ['cafe', 'park'],
      backgrounds: { 'cafe@day': '#b5793c', 'cafe@night': '#3b2a55', park: '#2f6b40' },
    }),
    paint: (color) => { root.style.backgroundColor = color; },
    veil: (on, ms) => { black.style.transition = `opacity ${ms}ms`; black.style.opacity = on ? 1 : 0; },
    card: (text) => { caption.textContent = text || ''; },
    later: (fn, ms) => setTimeout(fn, ms),
    cancelLater: (id) => clearTimeout(id),
  });

  const pages = [
    { key: 'cafe', place: '카페', time: '14:00', text: '한낮이 지난 카페. 손님은 많지 않다.' },
    { key: 'cafe', place: '카페', time: '20:00', text: '같은 가게. 어느새 날이 저물었다.' },
    { key: 'park', place: '공원', time: '21:00', text: '당신들은 공원까지 걸어왔다.' },
  ];
  let i = 0;
  const show = () => {
    const page = pages[i++ % pages.length];
    director.step(
      { pre: [{ t: 'head', head: { day: 1, place: page.place, time: page.time } }, { t: 'scene', key: page.key }] },
      () => { line.textContent = page.text; },
    );
  };
  next.onclick = show;
  show();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. `paint`, `veil`, `card`는 직접 만들어 넘기는 함수 세 개로, 각각 배경 바꾸기, 검은 막 덮기, 장소 이름 보여주기를 맡아요. 여기서는 배경 그림 대신 색을 썼어요. 그림을 쓰려면 `backgrounds`의 값을 이미지 URL로 바꾸고, `paint`에서 배경 이미지를 설정하세요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 갈색 배경과 첫 문장이 보여요. ‘다음 장면’을 누르면 같은 가게의 배경이 보라색으로 서서히 바뀌어요. 한 번 더 누르면 화면이 까매지면서 ‘공원’이 표시되고, 이어서 초록색으로 밝아져요.

## API

### 장면

| 함수 | 설명 |
|---|---|
| `createSceneTable({ places, backgrounds, … })` | 장소와 배경을 등록해요. `backgrounds`의 이름은 `장소` 또는 `장소@시간대` 형식으로 쓰고, 시간대는 `dawn`, `day`, `dusk`, `night` 중 하나예요. `places`는 영어 소문자로 써요. |
| `createSceneDirector({ table, paint, veil, card, later, cancelLater, … })` | 장면을 어떻게 바꿀지 정해요. 앞의 여섯 항목은 필수예요. |

`createSceneTable`의 선택 항목: `specials`(특별 장면), `timeWords`(‘저녁’ 같은 시간대 표현을 알아봐요. 예: `[['dusk', /저녁/]]`), `skipOf`(어떤 문장이 시간 건너뛰기인지 판단해요).

`createSceneDirector`의 선택 항목: `load(file)` 함수는 그림을 미리 불러오고, `cardText(plan)` 함수는 타이틀 카드에 쓸 글자를 정해요. `reduced()`, `fast()` 함수가 `true` 값을 돌려주면 전환이 짧아져요. `fallbackFile`은 첫 배경부터 찾지 못할 때 쓰는 대체 그림이에요.

`createSceneDirector`가 돌려주는 객체의 메서드: `step({ pre, b }, body)` 메서드는 다음 문장으로 넘어가고, 글자를 보여주기 알맞은 때에 `body` 함수를 불러요. `snap()` 메서드는 전환을 바로 끝내요. 그 밖에 `reset()`, `state()`, `detail()`, `dispose()`가 있어요.

| 바뀐 것 | 전환 |
|---|---|
| 같은 장소에서 시간대나 배경이 다름 | 바로 페이드, 0.6초 |
| 장소가 바뀜 | 암전했다가 밝아짐, 약 1.3초. 장소 이름 표시 |
| 더 뒤의 날짜로 넘어가거나 시간을 건너뜀 | 암전했다가 밝아짐, 약 2.6초 |

### 덮개 전환

| 함수 | 설명 |
|---|---|
| `createCoverTransition({ root, label, … })` | 화면 전체를 덮고, 다 덮였을 때 내용을 바꿔요. `label`은 ‘건너뛰기’ 버튼의 글자를 돌려주는 함수예요. `run(kind, commitAction)` 메서드로 재생해요. `kind` 값이 `'fade'` 또는 `'none'`이면 애니메이션이 없어요. |
| `transitionCss(config?)` | 덮개의 CSS 문자열을 돌려줘요. 직접 `<style>`에 넣으세요. |

### 스탠딩, 배경 음악, 갤러리

| 함수 | 설명 |
|---|---|
| `createSpriteDiff({ layers })` | 스탠딩 위에 눈 깜빡임과 입 벌린 그림을 겹쳐요. `bind(el, img, key)` 호출로 연결하고, `talk(el, true)` 호출로 말하기를 시작하고 `talk(el, false)` 호출로 멈춰요. |
| `createMusicBinding({ scenes, fallback, … })` | 장면 키에 배경 음악을 연결해요. `connect(load)` 메서드로 플레이어를 붙이는데, 플레이어에는 `unlock()`, `music(scene, mix)` 메서드가 있어야 해요. |
| `createGallery(store, allowedEntries, { key })` | 어떤 그림이 해금됐는지 기록해요. `store`에는 `sdk.save`를 그대로 쓸 수 있고, `allowedEntries`는 `[{ id, actor }]` 형식이에요. |
| `createSwitch({ has, load, commit, clear })` | 스탠딩이나 의상을 바꿔요. 연달아 바꾸면 마지막에 고른 것이 적용돼요. |

### 저장과 되감기

| 함수 | 설명 |
|---|---|
| `createRewindHost({ on, isAllowed, archive })` | 지금이 어느 대화의 어느 문장인지 기억해서 갤러리와 저장에 써요. |
| `createViewSync({ read, producer, getContext })` | 지금 화면을 `createRewindHost`에 넘겨요. |
| `startIdentitySeed({ archive, producer, host })` | 페이지를 열 때 지금 대화의 ID를 채워 넣어요. |
| `createArchiveSession(host, { isActive })` | 플랫폼 저장 기능이에요: `list()`, `prepare(동작, 대상)`, `confirm(ticket)`. |
| `createHistoryReader({ history, reduce })` | 전체 대화 기록을 읽고 지금의 진행 상황을 계산해요. |
| `createSlotMeta(store, { key })` | 저장 칸의 설명 글이에요: 날짜, 장소, 마지막 문장. |
| `createShardStore({ save, prefix, hash, runOf, turnOf })` | 턴마다의 상태를 나눠서 `sdk.save`에 저장해요. |
| `createReadPosition({ store, hash })` | 몇 번째 문장까지 읽었는지 기억해요. |
| `logRows(list, parse, { decodeUser })`, `latestOf(list, parse)` | 다시 보기 목록을 만들고, 마지막 문장을 찾아요. |
| `onLeave(document, window, fn)` | 플레이어가 페이지를 벗어날 때 `fn` 함수를 불러요. 연달아 두 번 부를 수도 있어요. |

그 밖에 `clockHour(text)`(`20:00`에서 시를 읽어요)와 `DURATIONS`(기본 전환 시간)도 내보내요.

### 플레이어가 본 그림을 갤러리에 기록하기

다음 순서로 등록해야 그림이 기록돼요.

1. `createRewindHost`로 `host`와 `producer`를 만들고, `startIdentitySeed`를 호출해요.
2. `host.on('performed', (event) => gallery.recordPerformed(event, host.getContext()))`.
3. 한 문장을 보여줄 때 `createViewSync`의 `await captureBeat()`를 호출해서 `beat` 값을 받아요.
4. 먼저 `producer.watch(beat, { image, actor, itemId, isVisible })` 메서드를 호출한 다음 그림의 `src`를 설정해요. 순서가 반대면 기록되지 않아요.

## 오류 처리

필수 항목이 빠지면 생성 함수가 `TypeError`를 던져요.

| 메시지 | 원인과 해결 |
|---|---|
| `scene table` | `createSceneTable`에 `places`나 `backgrounds`가 없어요. |
| `scene director ports` | `createSceneDirector`의 필수 항목 여섯 개 중 하나가 빠졌어요. |
| `transition ports`, `transition:kind`, `transition:commit` | 덮개 전환에 `root`나 `label`이 없거나, `run()`에 넘긴 값이 잘못됐어요. |
| `gallery permission entry` | 갤러리 ID는 영어 소문자로 시작하고, 영어 소문자, 숫자, 하이픈만 쓸 수 있어요. |
| `rewind host ports`, `view sync ports`, `archive session ports` 등 | 해당 함수의 필수 항목이 다 채워지지 않았어요. |

저장 동작은 오류를 던지지 않고 `{ status, code }` 객체를 돌려줘요.

| `code` | 해결 |
|---|---|
| `LIMIT_REACHED` | 플랫폼 저장 칸이 가득 찼어요. 플레이어에게 하나를 지워 달라고 하세요. |
| `BUSY` | 답변을 아직 생성 중이거나 이전 동작이 끝나지 않았어요. 잠시 후에 다시 누르세요. |
| `RATE_LIMITED` | 동작이 너무 잦아요. 잠시 후 다시 시도하세요. |
| `INVALID_TARGET` | 열기, 이름 바꾸기, 삭제를 하기 전에 `list()`를 먼저 호출하세요. |

## 제한과 자주 묻는 질문

**장소를 바꾼 뒤 화면이 계속 까매요.**
`cancelLater`는 `(id) => clearTimeout(id)` 형태로 써야 해요. `clearTimeout`을 그대로 넘기면 브라우저가 실행을 거부해요.

**같은 장소에 낮 그림과 밤 그림이 있는데, 왜 항상 같은 그림이 나오나요?**
`cafe`처럼 시간대가 없는 배경이 있으면 그것을 먼저 써요. `cafe@day`, `cafe@night`만 등록하세요.

**배경 그림을 찾지 못하면 어떻게 되나요?**
지금 배경이 유지돼요. 첫 그림부터 찾지 못할 때만 `fallbackFile`을 써요.

**플레이어가 ‘동작 줄이기’를 켜면 전환이 짧아지나요?**
`reduced: () => matchMedia('(prefers-reduced-motion: reduce)').matches` 옵션을 직접 넘겨야 해요. 덮개 전환 `createCoverTransition`은 자동으로 처리해요.

**`createShardStore`는 저장 키를 몇 개 쓰나요?**
기본 6개예요. 카드 한 장에 최대 10개까지인데 다른 컴포넌트도 써야 하니 미리 계산하세요.

**나갈 때는 무엇을 해야 하나요?**
`dispose()`가 있는 객체는 모두 호출하세요. `createShardStore`와 `createReadPosition`은 나가기 전에 `flush()`를 먼저 호출해요.
