# 한 문장씩 보는 대화창

AI 답변을 한 문장씩 나눠 비주얼 노벨식 대화창으로 보여줘요. 이름표, 표정 태그, 앞의 몇 문장, 이전 컷·다음 컷·자동 넘김 버튼이 있어요. 플레이어가 한 번 누르면 지금 문장이 끝까지 나오고, 한 번 더 누르면 다음 문장이 보여요.

대화창만 맡아요. 배경, 스탠딩, 선택지, 효과음은 카드에서 정하고, 어디까지 읽었는지도 기억하지 않아요.

**언제 쓰나요**: 답변이 꽤 길어서 플레이어가 한 문장씩 읽게 하고 싶은 스토리 카드에 알맞아요. 배경과 스탠딩을 바꾸려면 `community/adv-kit` 컴포넌트와 함께 쓰세요. 플레이어가 글 전체를 한 번에 읽는 데 익숙하다면 필요 없어요.

![beat-pager로 대사를 한 문장씩 보여주는 화면. 이름표, 표정, 넘김 버튼이 있어요](media/cover.webp)

*beat-pager로 대사를 한 문장씩 보여주는 화면. 이름표, 표정, 넘김 버튼이 있어요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/beat-pager --dir my-game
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
hearthroom component add community/beat-pager --dir my-game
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
  const { createBeatPager } = await use('beat-pager');
  const pager = createBeatPager({
    sdk,
    parser: {
      speakers: ['하린'],
      expressions: ['normal', 'smile'],
      expressionAliases: { '미소': 'smile' },
    },
    onEnd: () => console.log('last line'),
  });

  sdk.stage.open('content');
  pager.mount(sdk.stage.el());

  pager.setPage('demo', [
    '비는 아직 그치지 않았다.',
    '하린（미소）：「와 줬구나.」',
    '그녀가 따뜻한 차 한 잔을 당신 앞에 내려놓는다.',
  ].join('\n'));
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. AI 답변을 자동으로 받게 하려면 마지막의 `pager.setPage(...)` 줄을 `pager.bindSdk(sdk)` 호출로 바꾸세요.

AI가 아래 형식으로 답해야 컴포넌트가 누가 말하는지 알아봐요. 이 형식을 `my-game/definition.md`에 붙여 넣으세요.

| 쓰는 형식 | 보이는 모습 |
|---|---|
| `하린 (미소): “와 줬구나.”`, `하린: “와 줬구나.”` | 하린의 대사. ‘미소’는 표정 태그가 돼요 |
| `[scene] 찻집 \| 20:00` | 장면 머리글. 따로 한 문장이 되지 않고, 정보는 다음 문장의 `beat.pre`에 담겨요 |
| `【system】…` | 시스템 메시지 |
| 그 밖의 글 | 지문 |

답변에서 `[status]` 또는 `[choices]` 표시로 시작하는 부분부터는 표시되지 않아요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 대화창에 먼저 “비는 아직 그치지 않았다.” 문장이 한 글자씩 나오고, 아래에 1 / 3 표시가 보여요. 다 나온 뒤에 누르면 하린의 이름표, ‘미소’ 태그, 대사가 나타나요.

## API

### `createBeatPager(options)`

모든 옵션은 생략할 수 있어요.

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `sdk` | 없음 | 플레이어의 언어를 읽는 데 써요. 답변을 받으려면 `bindSdk(sdk)`도 따로 호출해야 해요. |
| `locale` | 플레이어의 언어 | 화면 언어예요. `sdk`와 `locale`이 모두 없으면 번체 중국어예요. |
| `parser` | `{}` | 어떤 인물과 표정을 알아볼지 정해요. 아래 표를 보세요. |
| `speakerColors` | `{}` | 이름표 색이에요. 예: `{ '하린': '#e88' }`. |
| `showExpressionTag` | `true` | 표정 태그를 보여줄지 정해요. |
| `backlogLines` | `2` | 위에 남겨 둘 이전 문장 수예요. 0이면 보이지 않아요. |
| `charsPerSecond` | `72` | 1초에 나오는 글자 수예요. |
| `autoPlayDelayMs` | `1400` | 자동 넘김에서 문장마다 머무는 시간이에요. |
| `streamBuffer` | `1` | 답변이 생성되는 동안 마지막 몇 문장은 보여주지 않고 남겨 둬요. |
| `keyboard` | `true` | 스페이스, Enter, →는 앞으로, ←는 뒤로 가요. |
| `reducedMotion` | `'auto'` | 시스템에서 ‘동작 줄이기’를 켜면 타이핑 효과를 쓰지 않아요. |
| `copy` | `{}` | 버튼 글자를 바꿔요: `prev`, `next`, `finish`, `autoOn`, `autoOff` 등. |
| `onBeat(beat, meta)` | 없음 | 문장이 바뀔 때마다 호출돼요. 스탠딩이나 효과음을 바꿀 때 써요. `meta.isHistory` 값이 `true`면 지난 답변이에요. |
| `onEnd(meta)` | 없음 | 마지막 문장이 나온 뒤 플레이어가 한 번 더 누르면 호출돼요. 이때 선택지를 열면 좋아요. |
| `onFinish(beat, meta)`, `onTypeTick(visible, full, beat)`, `onStateChange(state)` | 없음 | 문장이 다 나왔을 때, 글자가 몇 개 나올 때마다, 상태가 바뀔 때 호출돼요. |

`parser`에서 자주 쓰는 항목:

| 항목 | 설명 |
|---|---|
| `speakers` | 인물 목록이에요. 채워 두면 지문을 대사로 잘못 알아보는 일이 줄어요. |
| `speakerAliases` | 다른 이름이에요. 예: `{ '하린이': '하린' }`. |
| `expressions`, `expressionAliases` | 준비한 표정과, AI가 쓸 만한 표현이에요. 목록에 없으면 `defaultExpression` 값(기본 `'normal'`)을 써요. |
| `sceneKeys` | 장소 이름을 장면 키에 연결해서 `adv-kit`에 넘겨 써요. |
| `maxLineLength` | 지문을 나누는 기준 길이예요. 기본값은 110이에요. |

`createBeatPager`가 돌려주는 객체:

| 멤버 | 설명 |
|---|---|
| `mount(container)` | 대화창을 그리고, 제거하는 함수를 돌려줘요. |
| `bindSdk(sdk, options?)` | AI 답변을 받기 시작하고, 받기를 멈추는 함수를 돌려줘요. |
| `setPage(key, text, { complete, startAt, history })` | 글을 직접 넣어요. `key` 값이 바뀌어야 처음부터 시작해요. |
| `next()`, `prev()`, `goTo(index)`, `skipToEnd()` | 페이지를 넘겨요. |
| `finishTyping()`, `setAutoPlay(on)`, `toggleAutoPlay()` | 바로 끝까지 보여주기, 자동 넘김. |
| `getState()`, `getBeats()` | 지금 읽는 위치, 전체 문장. |
| `reset()`, `dispose()` | 비우기, 사용 중지. |

### 그 밖의 함수

| 함수 | 설명 |
|---|---|
| `parseBeatScript(text, options?)` | 화면을 그리지 않고 문장만 나눠 `{ beats, tail, sceneHint }` 객체를 돌려줘요. 옵션은 `parser`와 같아요. |
| `toAdvKitStep(beat)` | 한 문장을 `adv-kit` 장면 디렉터가 받는 형식으로 바꿔요. 장면 머리글과 장면 키만 담아요. |
| `createBeatPagerCore(options)` | 화면이 없는 버전이에요. 대화창을 직접 그리고 싶을 때 써요. |

## 오류 처리

이 컴포넌트에는 자체 오류 코드가 없어요. 알아볼 수 없는 글은 지문으로 처리하고, 중간에 멈추지 않아요.

| 상황 | 해결 |
|---|---|
| `mount()`에서 `TypeError` 발생 | 넘긴 요소가 없어요. 컨테이너가 페이지에 있는지 먼저 확인하세요. |
| 대사가 지문으로 나옴 | 대사에는 따옴표가 있어야 해요. 이름에 공백이나 `-` 기호가 있으면 알아보지 못하니, 공백 없는 이름을 쓰세요. |
| `onBeat` 안에서 던진 오류 | 그대로 밖으로 전달돼요. `try`로 직접 처리하세요. |

## 제한과 자주 묻는 질문

**답변이 생성되는 동안 화면이 왜 한 문장 늦나요?**
마지막 문장은 아직 다 쓰이지 않았을 수 있어서, 다음 문장이 나오거나 답변이 끝날 때까지 남겨 둬요. `streamBuffer` 값을 0으로 하면 한 문장 덜 기다려요.

**페이지를 다시 열면 어떻게 되나요?**
플랫폼이 지난 메시지를 다시 보내고, 지난 답변마다 첫 문장에서 `onBeat` 콜백이 한 번씩 호출돼요. 효과음을 내거나 장면을 바꾸기 전에 `meta.isHistory` 값을 확인하세요.

**나갈 때는 무엇을 해야 하나요?**
`mount`, `bindSdk`에서 돌려받은 두 함수를 호출한 다음 `dispose()`를 호출하세요.
