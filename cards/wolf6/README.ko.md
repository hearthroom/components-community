# 늑대인간 게임 전체 예제

늑대인간 게임 카드 한 장의 전체 소스 코드예요. 플레이어 한 명과 AI 5~11명이 한 테이블에 앉아 역할 배분, 밤 행동, 발언, 투표를 거쳐 마지막 역할 공개까지 진행해요. 다른 카드에 넣는 부품이 아니라 카드 전체예요.

전체 소스 코드는 [`cards/wolf6`](https://github.com/hearthroom/components-community/tree/main/cards/wolf6)에 있어요. 이 페이지의 ‘저장소’ 버튼으로도 갈 수 있어요.

**언제 쓰나요**: 여러 AI가 저마다 비밀을 가지고 한 테이블에 앉는 게임을 만들 때, 완성된 작품이 어떻게 짜여 있는지 보고 싶을 때, 나만의 늑대인간 규칙을 만들 때 알맞아요. AI마다 기억만 따로 두면 된다면 `community/multi-context-table`을 쓰세요.

![투표 화면. 자리마다 스스로 밝힌 역할과 몇 명에게 의심받는지 보여요](promo/vote.webp)

*투표 화면. 자리마다 스스로 밝힌 역할과 몇 명에게 의심받는지 보여요*

먼저 플레이해 보려면 컴포넌트 라이브러리의 이 페이지에서 ‘데모 체험’ 버튼을 누르세요.

## 설치

저장소를 내려받으세요.

```sh
git clone --depth 1 https://github.com/hearthroom/components-community
cd components-community
```

늑대인간은 `cards/wolf6` 폴더에 있어요. 내려받을 때 로그인은 필요 없고 포인트도 들지 않아요.

`hearthroom component add community/wolf6` 명령은 카드 전체에는 쓸 수 없어요. 카드에 라이선스 파일 하나만 들어가요.

## 최소 예제

규칙부터 보세요. 게임을 열 필요는 없어요. Node.js 22 이상이 필요해요. `components-community` 폴더에 `boards.mjs` 파일을 만들고 아래 코드를 붙여 넣으세요.

```js
import { SIZES, levelsFor, boardOf, nightSteps } from './cards/wolf6/rules.mjs';

for (const seats of SIZES) {
  for (const level of levelsFor(seats)) {
    console.log(seats, level, boardOf(seats, level), nightSteps(seats, level).join(' > '));
  }
}
```

실행하세요.

```sh
node boards.mjs
```

6~12명 테이블의 난이도별 역할과 밤 행동 순서가 나와요. 예를 들어 6명 표준 구성은 늑대 둘, 예언자, 마녀, 사냥꾼, 주민 한 명이고, 밤에는 늑대, 마녀, 예언자 순서로 움직여요.

구성을 바꾸려면 `cards/wolf6/rules.mjs`의 `BOARDS`를 고치고 저장한 뒤 다시 실행하세요. 바꾼 다음에는 준비된 테스트로 확인하세요.

```sh
node --test test/wolf6-night.test.mjs test/wolf6-talk.test.mjs
```

이 두 테스트는 금방 끝나요. 나머지 테스트도 `test/`에 있고 이름이 `wolf6`로 시작해요. `wolf6-long`으로 시작하는 것은 몇 분 걸려요.

## API

### 파일별 역할

| 파일 | 내용 |
|---|---|
| [`rules.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/rules.mjs) | 규칙: 역할, 밤 순서, 투표, 승패, AI마다 볼 수 있는 정보. 화면은 다루지 않아요. |
| [`contexts`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/contexts) | AI 자리와 책사의 프롬프트와 설정. |
| [`app.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/app.mjs), [`model.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/model.mjs), [`facts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/facts.mjs), [`pages.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/pages.mjs) | 게임 진행: 상태를 읽고, 플레이어가 어디까지 봤는지 기억하고, 터치 입력을 처리하고, AI가 행동하게 해요. |
| [`view.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view.mjs), [`view-parts.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/view-parts.mjs), [`style.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/style.mjs) | 화면과 스타일. 기기가 아니라 쓸 수 있는 공간에 맞춰 배치해요. |
| [`text.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/text.mjs), [`copy.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/copy.mjs) | 다섯 가지 언어의 모든 글. |
| [`night.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/night.mjs), [`talk.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/talk.mjs), [`status.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/status.mjs) | 밤의 대기 시간 조절, 발언에서 자리와 역할 찾기, 문제가 생겼을 때의 안내. |
| [`packs.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/packs.mjs), [`own-cast.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/own-cast.mjs) | 테이블의 인물을 바꾸는 기능. |
| [`card.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/card.json), [`definition.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/definition.md), [`welcome.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/welcome.md) | 카드 설정, AI 도구, 도입부. |
| [`launch.mjs`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/launch.mjs), [`build.json`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/build.json) | 시작 코드와 사용하는 컴포넌트 목록. |
| [`docs/strategy-guide.md`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/strategy-guide.md) | AI 자리가 읽는 공략집. |
| [`art`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/art), [`promo`](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/promo) | 인물 그림, 배경, 스크린샷. |

### `rules.mjs`의 주요 내보내기

| 이름 | 설명 |
|---|---|
| `makeWolf(options)` | `game-core`의 `createGame`에 넘길 게임 정의를 만들어요. |
| `BOARDS`, `boardOf(seats, level)` | 인원과 난이도별 역할 구성. |
| `levelsFor(seats)` | 그 인원에서 고를 수 있는 난이도. |
| `nightSteps(seats, level)` | 밤 행동 순서. |
| `PERSONAS` | 기본 인물의 말투. |

## 오류 처리

| 상황 | 원인과 해결 |
|---|---|
| `ERR_MODULE_NOT_FOUND` | `boards.mjs`가 `components-community` 폴더에 없거나 다른 폴더에서 실행했어요. |
| `BOARDS`를 바꿨는데 결과가 그대로예요 | 난이도 이름이 틀려도 오류가 나지 않고 `boardOf`가 표준 구성을 써요. 이름은 `easy`, `standard`, `advanced`뿐이에요. |
| 규칙을 바꾼 뒤 테스트가 실패해요 | 테스트에는 지금의 규칙이 적혀 있어요. 의도한 변경이라면 테스트도 함께 고치세요. |

## 제한과 자주 묻는 질문

**내 게임으로 바꿔서 공개해도 되나요?**
네. MIT 라이선스이니 라이선스 파일은 남겨 두세요. 그림은 AI로 만들었고 함께 포함돼요.

**미리 보고 올릴 수 있는 카드로 만들려면 어떻게 하나요?**
Node.js 22 이상과 [Hearthroom CLI](https://cli.hearthroom.club)가 필요해요. 저장소 두 개를 같은 폴더에 내려받되, `--depth 1` 없이 전체를 받으세요. 그래야 컴포넌트마다 어느 정식 버전을 썼는지 카드에 기록돼요.

```sh
git clone https://github.com/hearthroom/components
git clone https://github.com/hearthroom/components-community
cd components
npm ci
node scripts/build-demo-card.mjs --card ../components-community/cards/wolf6 --engine dom --hosting library --out ../my-werewolf
cd ../my-werewolf
hearthroom card check
hearthroom game preview --serve --open
```

마지막 명령을 실행하면 내 컴퓨터에서 게임이 열려요. AI 답변은 가짜라서 로그인도 포인트도 필요 없어요. 마음에 들면 `hearthroom card push`를 실행하세요. 내 계정에 비공개 체험 카드가 생기고, 마지막으로 올린 뒤 3일 동안 남아 있어요.

- 고친 파일은 빌드하기 전에 `components-community`에서 커밋하세요. 커밋하지 않은 파일이 있으면 스크립트가 멈춰요.
- `cards/wolf6/card.json`의 이름과 소개를 내 것으로 바꾸세요.
- 게임 본체 프로그램은 공개 주소가 있는 파일이 되어 누구나 읽을 수 있어요.

**다른 작품의 인물도 들어 있나요?**
아니요. 팬메이드 캐릭터 팩은 따로 제작하며 이 소스 코드에는 없어요. 나만의 인물로 테이블을 꾸미려면 [캐릭터 팩 설명](https://github.com/hearthroom/components-community/blob/main/cards/wolf6/docs/character-packs.md)(영어)을 보세요.

**지금 플레이하는 카드와 같은 건가요?**
네. 공개된 카드가 업데이트되면 여기도 함께 업데이트돼요.

**한 판 하면 포인트가 드나요?**
네. AI가 발언하고 행동할 때마다 AI를 호출해요. 소스 코드를 보거나 테스트를 돌리는 데는 들지 않아요.
