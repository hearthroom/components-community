# 주사위 판정

주사위 카드예요. 플레이어가 버튼을 누르면 프로그램이 캐릭터의 능력치와 난이도로 성공과 실패를 정하고, 결과를 대화에 보내 AI가 그에 맞춰 이어 쓰게 해요. 결과는 프로그램이 계산하니 AI가 바꿀 수 없어요.

d20, 2d6, d100 세 가지 규칙을 지원하고, 직접 만든 표에서 하나를 뽑을 수도 있어요. 난이도는 기본적으로 플레이어와 AI에게 보이지 않아요.

**언제 쓰나요**: TRPG나 모험 카드에서 성공 여부를 능력과 운으로 정할 때 알맞아요. 랜덤 숫자 하나만 필요하다면 `community/game-rng-kit`이면 충분해요.

![자물쇠 따기 판정에 성공한 카드](media/cover.webp)

*자물쇠 따기 판정에 성공한 카드*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/chat-check-roll --dir my-game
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
hearthroom component add community/chat-check-roll --dir my-game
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
  const { createCheckRoller } = await use('chat-check-roll');

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<div></div><p></p>';
  const [box, door] = root.children;

  const roller = createCheckRoller({ seed: 'lock-2', sdk });
  roller.mount(box, {
    label: '자물쇠 따기',
    system: 'd20',
    stat: 3,
    statLabel: '손재주',
    modifiers: [{ label: '녹슨 도구', value: -1 }],
    dc: 12,
    triggers: {
      success: { effect: '소리 없이 자물쇠가 열렸다', stateDelta: { doorOpen: true } },
      failure: { effect: '자물쇠가 걸렸다' },
    },
  }, {
    onRoll: ({ internal }) => {
      door.textContent = internal.stateDelta?.doorOpen ? '문: 열림' : '문: 닫힘';
    },
  });

  sdk.on('dispose', () => roller.destroy());
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** ‘자물쇠 따기’ 판정 카드가 보이고, 손재주 +3, 녹슨 도구 −1이라고 적혀 있어요. ‘주사위 굴리기’ 버튼을 누르면 13이 나와 성공하고, 아래 표시가 ‘문: 열림’으로 바뀌어요. 이어서 ‘판정 결과 보내기’ 버튼을 누르면 아래 문장이 플레이어의 말로 보내지고, AI가 이어서 써요.

> [판정 결과] 자물쇠 따기 (성공, 근소한 차이; 소리 없이 자물쇠가 열렸다)

내 컴퓨터의 미리보기에서는 실제로 보내지 않고 채팅 입력창도 보이지 않아요. 비공개 카드로 푸시하면 볼 수 있어요. 예제는 시드를 고정해서 매번 같은 결과가 나와요.

## API

### `createCheckRoller(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `seed` | 고정 문자열 | 랜덤 시드예요. 비우면 페이지를 열 때마다 결과가 같으니, 실제 카드에서는 대화마다 다른 값을 넣으세요. |
| `rng` | 없음 | 직접 만든 랜덤 소스이며 `next()`, `int(max)` 메서드가 있어야 해요. 이 값을 주면 `seed` 값은 쓰지 않아요. |
| `sdk` | 없음 | 플랫폼 인터페이스예요. 결과를 보내거나 입력창에 채우려면 꼭 필요해요. |
| `locale`, `copy` | 플레이어의 언어 | 화면 언어와 덮어쓸 문구예요. |
| `maxHistory` | `50` | 보관할 주사위 기록의 개수예요. |

| 멤버 | 설명 |
|---|---|
| `roll(check)` | 카드를 보여주지 않고 결과만 계산해요. |
| `mount(element, check, options)` | 요소 안에 판정 카드를 놓아요. |
| `formatPrompt(result)` | AI에게 보낼 문장을 만들어요. |
| `history()` | 주사위 기록이며, 최신 기록이 마지막에 있어요. |
| `destroy()` | 모든 카드를 제거해요. |

### 판정 내용

| 필드 | 설명 |
|---|---|
| `label` | 필수. 판정 이름이에요. |
| `system` | `d20`(기본), `2d6`, `d100`, `opposed`. `opposed` 방식은 상대와 눈을 비교해요. `table`을 지정하면 대신 굴린 합계에 해당하는 행을 표에서 가져와요. |
| `stat`, `statLabel`, `modifiers` | 능력치, 그 이름, 최대 16개의 보정값 `{ label, value }`예요. |
| `dc` | 난이도예요. `d20` 규칙은 이 값 이상이어야 해요. `d100`에서는 기능치이고 이 값 이하여야 해요. `2d6`에서는 완전 성공의 기준이며 기본값은 10이에요. |
| `opponentStat`, `opponentModifiers`, `opponentExpr` | `opposed` 방식에서 쓰는 상대의 능력치, 보정값, 주사위예요. 기본으로 `1d20`을 굴려요. |
| `stance` | `normal`, `advantage`(유리), `disadvantage`(불리). |
| `partialMargin`, `partialAt` | 얼마까지 모자라도 부분 성공으로 볼지 정하는 값, `2d6`의 부분 성공 기준(기본값 7)이에요. |
| `critSuccessOn`, `critFailureOn` | 대성공, 대실패가 되는 눈을 바꿔요. `null` 값을 넣으면 꺼져요. |
| `triggers` | 결과별 `{ effect, stateDelta }`예요. `effect`는 플레이어와 AI에게 보여주는 한 문장이고, `stateDelta`는 프로그램만 써요. |
| `firewall` | 기본값은 `true`이며 난이도를 보여주지 않아요. `false`로 하면 난이도까지 보여주고 보내요. |

`triggers`에는 `critSuccess`, `success`, `partial`, `failure`, `critFailure` 항목을 쓸 수 있어요.

### 카드 옵션

| 옵션 | 설명 |
|---|---|
| `onRoll(result)` | 주사위를 굴린 뒤 알려줘요. `result.internal`에는 난이도와 `stateDelta` 값이 있으니 화면에 보여주지 마세요. |
| `onSend(prompt)`, `onFill(prompt)` | 보낸 뒤, 입력창에 채운 뒤에 알려줘요. |
| `fillInput` | `true`로 하면 ‘입력창에 채우기’ 버튼이 추가되고, 플레이어가 고쳐서 보낼 수 있어요. |
| `allowReroll` | `true`로 하면 다시 굴릴 수 있어요. |
| `rollDurationMs`, `reducedMotion` | 주사위 애니메이션 길이(기본 520밀리초), 애니메이션을 끌지 여부예요. |

`resolveCheck`, `mountCheckCard`, `formatCheckPrompt`, `createSeededRng`도 따로 내보내요. 기록이 필요 없으면 단독으로 쓸 수 있어요.

## 오류 처리

설정이 잘못되면 `TypeError`나 `RangeError`가 발생해요. 메시지는 `chat-check-roll:`로 시작해요.

| 메시지 | 원인과 해결 |
|---|---|
| `check spec requires a non-empty label` | `label` 값을 넣지 않았어요. |
| `unsupported system …`, `unsupported stance …` | 규칙이나 유리·불리의 이름을 잘못 적었어요. |
| `opposed table must be a non-empty array …` | 빈 `table`을 넣었어요. 표를 쓰지 않으면 이 항목을 빼세요. |
| `partialAt cannot exceed dc/fullAt` | 부분 성공 기준이 완전 성공보다 높아요. |
| `resolveCheck requires options.rng (preferred) or options.seed` | `resolveCheck`나 `mountCheckCard`를 단독으로 쓰면서 랜덤 소스를 주지 않았어요. |

## 제한과 자주 묻는 질문

**새로고침할 때마다 왜 같은 결과가 나오나요?**
시드가 바뀌지 않아서예요. 실제 카드의 `seed` 값에는 대화 번호와 턴 번호처럼 바뀌는 값을 넣으세요.

**AI가 난이도를 알게 되나요?**
기본적으로는 몰라요. 성공 여부, 차이의 크기, `effect` 내용만 보내요. `effect` 내용은 그대로 보내지니 일어나지 않은 일은 쓰지 마세요. 예를 들어 “함정은 작동하지 않았다”라고 쓰면 플레이어가 여기에 함정이 있다는 걸 알게 돼요.

**결과에 따라 게임 상태가 자동으로 바뀌나요?**
아니요. `onRoll`에서 `result.internal.stateDelta` 값을 읽고, 어떻게 바꿀지는 프로그램에서 정하세요.

**결과가 저장되나요?**
아니요. 새로고침하면 카드와 `history()` 기록이 모두 비워져요. 남기려면 `game-core`의 상태에 넣는 식으로 직접 저장하세요.
