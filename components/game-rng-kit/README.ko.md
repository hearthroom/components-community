# 랜덤, 주사위, 카드 덱

뽑기, 주사위, 섞기, 카드 덱, 일일 시드처럼 랜덤 결과를 계산하는 함수 모음이에요. 시드가 같으면 결과도 항상 같아서, 새로고침하거나 다시 재생해도 바뀌지 않아요.

계산만 맡고 화면을 그리거나 저장하지는 않아요. 결과를 어떻게 보여주고 어디에 저장할지는 카드에서 정하세요.

**언제 쓰나요**: 전리품, 카드 뽑기, 덱, 주사위 식, 모두가 같은 문제를 푸는 일일 도전에 알맞아요. 채팅에 주사위 화면을 보여주려면 `community/chat-check-roll`을 쓰세요. 이 함수들도 함께 들어 있어요.

![game-rng-kit으로 주사위, 뽑기, 카드 덱을 실행한 데모 화면](media/cover.webp)

*game-rng-kit으로 주사위, 뽑기, 카드 덱을 실행한 데모 화면*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/game-rng-kit --dir my-game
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
hearthroom component add community/game-rng-kit --dir my-game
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
  const { createSeededRng, rollDice, weightedPick, createDeck, drawCards } = await use('game-rng-kit');
  const rng = createSeededRng('demo-1');
  const deck = createDeck(['베기', '막기', '불꽃', '집중'], rng);

  sdk.stage.open('full');
  const show = (text) => {
    const line = document.createElement('p');
    line.textContent = text;
    sdk.stage.el().append(line);
  };

  show('2d6+3 → ' + rollDice(rng, '2d6+3').total);
  show('전리품 → ' + weightedPick(rng, [{ item: '물약', weight: 70 }, { item: '유물', weight: 30 }]));
  show('세 장 뽑기 → ' + drawCards(deck, 3, rng).drawn.join(','));
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** `2d6+3 → 12`, `전리품 → 유물`, `세 장 뽑기 → 막기, 베기, 불꽃` 세 줄이 보여요. 새로고침해도 결과가 같아요. `demo-1`을 다른 글자로 바꾸면 결과도 달라져요.

## API

### 시드

| 함수 | 반환값 | 설명 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | 문자열 시드로 랜덤 소스를 만들어요. `next()`는 0 이상 1 미만의 소수, `int(n)`은 0부터 n−1까지의 정수를 돌려줘요. |
| `forkSeed(baseSeed, salt)` | `string` | 시드 하나에서 다른 시드를 만들어, 시스템끼리 영향을 주지 않게 해요. |
| `dailySeed(date?)` | `string` | `daily:YYYY-MM-DD`를 돌려줘요. 날짜를 비우면 지금의 UTC 날짜를 써요. |

### 뽑기

| 함수 | 반환값 | 설명 |
|---|---|---|
| `weightedPick(rng, items)` | 뽑힌 `item` | `items`는 `[{ item, weight }]`예요. 가중치가 클수록 잘 뽑히고, 0이면 뽑히지 않아요. |
| `shuffle(rng, list)` | 새 배열 | 섞은 새 배열을 돌려주고, 원래 배열은 바꾸지 않아요. |
| `sample(rng, list, count)` | 새 배열 | 서로 다른 자리에서 `count`개를 뽑고, 원래 배열은 바꾸지 않아요. |
| `pityRoll(rng, { baseRate, streak, softPityAt?, hardPityAt })` | `{ hit, nextStreak, rate }` | 천장이 있는 뽑기예요. `streak`는 이번 뽑기 전까지 연속으로 실패한 횟수예요. `softPityAt`번째부터 확률이 오르고 `hardPityAt`번째에는 반드시 당첨돼요. `softPityAt`을 비우면 천장만 적용돼요. `nextStreak`는 다음 뽑기를 위해 저장하세요. |

### 주사위

| 함수 | 반환값 | 설명 |
|---|---|---|
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | `d20`, `2d6+3`, `1d8+1d4-1`을 쓸 수 있어요. `2d20kh1`은 높은 하나, `2d20kl1`은 낮은 하나를 쓰고, `4d6dl1`은 낮은 하나, `4d6dh1`은 높은 하나를 빼요. |
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | 주사위를 굴리지 않고 식이 맞는지만 확인해요. |

### 카드 덱

| 함수 | 반환값 | 설명 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | 덱을 만들어요. `rng`를 주면 먼저 섞고, 비우면 순서를 그대로 둬요. |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | `hand`로 카드를 뽑고 `deck`을 직접 바꿔요. 뽑을 카드가 떨어지면 `discard`를 섞어 다시 채워요. 둘 다 비면 뽑을 수 있는 만큼만 돌려줘요. |
| `discardCard(deck, index, exhaust?)` | 빠진 카드 또는 `null` | 손에 든 `index`번째 카드(0부터 세요)를 `discard`로 옮겨요. 세 번째 값에 `true`를 넣으면 `exhaust`로 옮기고, 다시 섞이지 않아요. |

`rng`는 항상 필요해요. `game-core` 명령 안에서는 명령이 받은 `rng`를 넘기고, 다른 곳에서는 `createSeededRng`로 만드세요.

## 오류 처리

값이 잘못되면 바로 `TypeError`나 `RangeError`가 발생해요. 메시지는 `game-rng-kit:`으로 시작해요. 자주 보는 오류는 다음과 같아요.

| 메시지 | 원인과 해결 |
|---|---|
| `expected an RngLike object` | `rng`가 없거나 다른 값을 넘겼어요. 첫 번째 값에 `createSeededRng`의 결과나 `game-core`의 `rng`를 넣으세요. `drawCards`에서는 세 번째예요. |
| `seed must be a string` | 시드는 문자열이어야 해요. 숫자는 먼저 문자열로 바꾸세요. |
| `total weight must be … greater than 0` | 모든 가중치가 0이에요. 하나 이상은 0보다 커야 해요. |
| `sample count must be an integer between 0 and …` | 목록보다 많이 뽑으려고 했어요. `Math.min(count, list.length)`를 쓰세요. |
| `invalid dice term`, `malformed dice expression` | 주사위 식이 잘못됐어요. 플레이어가 직접 입력한다면 먼저 `parseDiceExpr`로 확인하고 오류를 처리하세요. |
| `softPityAt must be … between 1 and hardPityAt` | 확률이 오르기 시작하는 횟수는 반드시 당첨되는 횟수보다 늦을 수 없어요. |
| `dailySeed expects strict YYYY-MM-DD format` | 날짜는 `2026-12-18`처럼 쓰고, 실제로 있는 날이어야 해요. |

`discardCard`는 해당 카드가 없어도 오류를 내지 않고 `null`을 돌려줘요.

## 제한과 자주 묻는 질문

**`game-core`를 쓸 때도 랜덤 소스를 따로 만들어야 하나요?**
아니요. 명령이 받은 `rng`를 넘기세요. 명령 안에서 새로 만들면 매번 처음부터 시작해서 같은 결과가 반복돼요.

**애니메이션과 소리에도 같은 `rng`를 써도 되나요?**
쓰지 마세요. 화면에서 한 번 더 쓸 때마다 이후 게임 결과가 바뀌어요. `createSeededRng('fx')`처럼 따로 만드세요.

**덱을 저장할 수 있나요?**
네. 카드가 JSON으로 바뀔 수 있다면 덱도 그대로 저장할 수 있어요.

**일일 도전을 다음 날 다시 재생하면 달라지나요?**
시작할 때 날짜를 저장해 두고 `dailySeed(날짜)`에 넘기세요. 날짜를 비우면 다음 날에는 다른 시드가 나와요.

**주사위에 한도가 있나요?**
한 항목에 1,000개, 1,000,000면까지이고, 식 하나에 16개 항목까지 쓸 수 있어요.
