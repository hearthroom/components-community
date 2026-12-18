# 결정적 랜덤·주사위·덱·일일 시드 도구

이 컴포넌트(`community/game-rng-kit`)는 게임 카드와 스토리 카드에 재현 가능한 랜덤 도구를 제공해요. 가중치 추첨, 단계별 확률 상승과 확정 획득 카운트(실패가 쌓일수록 확률이 오르고 지정 횟수에서 반드시 당첨되는 소프트·하드 천장 방식), RPG 주사위 수식, 자동으로 다시 섞이는 순수 JSON 카드 덱, 전 세계 공통 UTC 일일 챌린지 시드를 바로 쓸 수 있어요. 같은 시드에서는 언제나 똑같은 결과가 나오므로 새로고침하거나 리플레이해도 손패나 드롭 결과가 바뀌지 않아요.

외부 의존성이 없고 DOM을 건드리지 않으며, `official/game-core`와 동일한 FNV-1a 및 mulberry32 알고리즘을 써서 커맨드 안에서 `ctx.rng`를 그대로 넘길 수 있어요.

**언제 쓰나요**: 결정적 가중치 드롭, 천장 카운트(`pityRoll`), 주사위 수식(`2d6+3`, `2d20kh1`, `4d6dl1`), 뽑기·버리기 카드 더미, 공통 일일 챌린지 시드가 필요한 카드에 잘 맞아요. 채팅 어드벤처에서 주사위 굴림 연출 카드와 숨겨진 목표 난이도 판정 UI까지 필요하다면 이 라이브러리를 내장한 `community/chat-check-roll`을 설치하세요.

![community/game-rng-kit의 결정적 주사위 공식, 가중치 추첨, 천장 카운트와 덱 관리](media/cover.webp)

*`community/game-rng-kit`의 결정적 주사위 공식, 가중치 추첨, 천장 카운트와 덱 관리*

## 설치

```sh
hearthroom component add community/game-rng-kit --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않고 단독으로도 쓸 수 있어요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `game-rng-kit`)을 붙여 두세요.

## 최소 예제

```js
const { weightedPick, rollDice, pityRoll, createDeck, drawCards, dailySeed } =
  await import(url('game-rng-kit'));

// game-core의 command.apply(draft, args, { rng }) 안에서 ctx.rng를 바로 전달:
const check = rollDice(rng, '2d6+3');
const drop = weightedPick(rng, [
  { item: '물약', weight: 70 },
  { item: '유물', weight: 30 },
]);
const pity = pityRoll(rng, { baseRate: 0.05, streak: draft.streak, softPityAt: 7, hardPityAt: 10 });
draft.streak = pity.nextStreak;

const deck = createDeck(['베기', '방어', '불꽃', '집중'], rng);
const { drawn, reshuffled } = drawCards(deck, 3, rng);
const todaySeed = dailySeed('2026-12-18'); // 'daily:2026-12-18'
```

## API

### 시드와 무작위 선택

| 함수 | 반환값 | 설명 |
|---|---|---|
| `createSeededRng(seed)` | `{ next(), int(maxExclusive) }` | `official/game-core`와 같은 알고리즘의 독립 결정적 난수 스트림을 만들어요 |
| `forkSeed(baseSeed, salt)` | `string` | 원본 시드 문자열을 노출하지 않고 하위 시스템용 충돌 없는 파생 시드를 만들어요 |
| `dailySeed(utcDateStr?)` | `string` | UTC 기준 `'daily:YYYY-MM-DD'`를 반환해요(날짜 문자열을 넘기면 실제 달력 날짜인지 검증해요) |
| `weightedPick(rng, items)` | `T` | `[{ item, weight }]`에서 가중치에 따라 하나를 뽑고 가중치 `0` 항목은 건너뛰어요(총합이 `<= 0`이면 오류 발생) |
| `shuffle(rng, list)` | `T[]` | 원본 배열을 바꾸지 않고 Fisher-Yates 방식으로 섞은 새 배열을 반환해요 |
| `sample(rng, list, count)` | `T[]` | 원본 배열을 바꾸지 않고 중복 없이 `count`개를 뽑아요 |

### 주사위 수식과 천장 판정

| 함수 | 반환값 | 설명 |
|---|---|---|
| `parseDiceExpr(expr)` | `{ expr, terms, modifier }` | `rng`를 소모하지 않고 주사위 수식 문법을 파싱·검증해요 |
| `rollDice(rng, expr)` | `{ total, rolls, kept, dropped, modifier, expr }` | `d20`, `2d6+3`, `2d20kh1`, `2d20kl1`, `4d6dl1`, `4d6dh1`, `1d8+1d4-1` 같은 RPG 주사위 수식을 계산해요 |
| `pityRoll(rng, options)` | `{ hit, nextStreak, rate }` | `baseRate`에서 시작해 `softPityAt`부터 선형으로 확률을 올리고 `hardPityAt`에서 확정 적중시킨 뒤 `nextStreak`을 `0`으로 초기화해요 |

### 순수 JSON 카드 덱

| 함수 | 반환값 | 설명 |
|---|---|---|
| `createDeck(cards, rng?)` | `{ draw, hand, discard, exhaust }` | JSON 직렬화가 가능한 덱 상태를 만들어요(`rng`를 넘기면 뽑기 더미를 미리 섞어요) |
| `drawCards(deck, count, rng)` | `{ drawn, reshuffled }` | `hand`로 최대 `count`장을 뽑고, `draw`가 비면 `discard`를 자동으로 섞어 다시 채워요 |
| `discardCard(deck, index, exhaust?)` | `T \| null` | `deck.hand[index]`를 `discard`로 옮기며 `exhaust`가 `true`이면 다시 섞이지 않는 `exhaust` 더미로 옮겨요 |

## 자주 묻는 질문

**`official/game-core` 커맨드 안에서는 `createSeededRng`와 `ctx.rng` 중 무엇을 써야 하나요?**
`ctx.rng`를 `rollDice`, `weightedPick`, `pityRoll`, `drawCards`에 그대로 넘기세요. 커맨드 안에서 매번 새 난수 스트림을 만들면 순서가 초기화되지만, `ctx.rng`를 쓰면 리플레이 결과가 정확히 일치해요.

**파티클이나 효과음 변주에도 같은 `rng`를 써도 되나요?**
시각·청각 연출에는 `createSeededRng('fx')`처럼 분리된 스트림을 쓰세요. 렌더링 프레임이나 사운드 재생에서 `ctx.rng`를 소모하면 프레임 드롭이나 저장 불러오기 때 게임 본편의 난수 흐름이 달라져요.

**`createDeck`이 만든 객체를 `game.state`에 바로 저장해도 되나요?**
덱에 넣는 각 카드 항목(문자열, ID, 일반 객체)이 JSON으로 직렬화할 수 있는 값이라면 그대로 저장해도 돼요. `draw`, `hand`, `discard`, `exhaust`는 모두 순수 배열이에요.

**일일 챌린지를 다음 날 이후에 리플레이해도 같은 시드를 유지하려면 어떻게 하나요?**
시작 시점의 UTC 날짜 문자열(예: `'2026-12-18'`)을 초기 시드나 시작 커맨드 인자에 기록해 두고 `dailySeed(dateStr)`에 넘기세요. 인자 없이 `dailySeed()`를 호출하면 실행 시점의 UTC 시계를 읽으므로 다음 날 값이 바뀌어요.
