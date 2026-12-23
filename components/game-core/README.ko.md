# 게임 규칙과 저장 코어

이 컴포넌트(`community/game-core`)는 게임 카드의 규칙과 저장을 관리해요. 시작 상태와 각 행동의 규칙(예: 토큰 줍기, 턴 끝내기)을 적어 두면, 코어가 매 조작이 유효한지 검사하고 JSON 상태를 업데이트한 뒤 화면에 다시 그리라고 알려 줘요. AI가 한 수를 둘 때도 똑같은 규칙을 거치기 때문에 점수를 마음대로 바꿀 수 없어요.

진행 상황은 현재 대화에 자동으로 저장돼요. 새로고침하거나 다른 대화에 다녀오거나 대화를 되감아도 게임 상태가 어긋나지 않아요. AI 단계는 플레이어가 버튼을 누르면 바로 실행되며, 사전 예상이나 상한을 표시하지 않아도 돼요. 연결이 끊겨도 중복 차감되지 않으며 실제 차감은 플랫폼 기록에 표시돼요.

**언제 쓰나요**: 코드로 규칙, 점수, 저장을 다루는 모든 게임 카드에 사용하세요. 다른 공식 컴포넌트 네 가지도 자동으로 이걸 함께 설치해요. 코드 규칙 없이 AI 텍스트만으로 진행하는 순수 텍스트 어드벤처라면 필요 없어요.

![community/game-core가 관리하는 규칙 검증, 대화 저장 동기화, 리플레이 구조](media/cover.webp)

*`community/game-core`가 관리하는 규칙 검증, 대화 저장 동기화, 리플레이 구조*

## 설치

컴포넌트 카탈로그에 접근할 수 있는 계정으로 로그인한 뒤, 카드 폴더의 상위 디렉터리에서 실행하세요(`my-game`은 내 폴더 이름으로 바꿔 주세요).

```sh
hearthroom component add community/game-core --dir my-game
hearthroom component verify my-game
```

CLI가 설치한 버전과 경로를 `hearthroom.lock.json`에 기록해요. 이 파일을 카드와 함께 보관하면 다른 사람도 같은 버전을 쓸 수 있어요.

## 최소 예제

Node.js 24 이상이 필요해요. 아래 코드를 `my-game/demo-counter.mjs`로 저장하면, 로컬에서 SDK 대신 빈 객체를 넘겨 카운터 규칙을 바로 실행해 볼 수 있어요.

```js
import { readFile } from 'node:fs/promises';

const lockUrl = new URL('./hearthroom.lock.json', import.meta.url);
const { components } = JSON.parse(await readFile(lockUrl, 'utf8'));
const core = components.find(({ id }) => id === 'community/game-core');
if (!core) throw new Error('Install community/game-core first.');

const { createGame } = await import(new URL(`${core.dir}/dist/index.mjs`, import.meta.url));
const game = createGame({
  id: 'demo-counter',
  saveVersion: 1,
  initial: () => ({ tokens: 0 }),
  commands: {
    collect: {
      description: 'Collect one token',
      schema: { type: 'object', additionalProperties: false },
      apply(state) {
        state.tokens += 1;
        return [{ type: 'token:collected' }];
      },
    },
  },
}, {}, { seed: 'counter-demo' });

const move = game.dispatch('collect', {});
if (!move.ok) throw new Error(move.error);
console.log(game.state.tokens); // 1
```

실행하면 터미널에 `1`이 출력돼요.

```sh
node my-game/demo-counter.mjs
```

### 카드 화면에 연결하기

카드가 실제로 실행될 때는 환경이 넘겨주는 `sdk`와 빌드 과정에서 만든 에셋 매니페스트 `assetManifest`를 `createGame(definition, sdk, { assetManifest })`에 함께 전달하세요([항구 카드 실행 예제](../../cards/harbor/launch.mjs) 참고).

`game.on('state:change', () => render(game.state))`로 상태가 바뀌거나 복원될 때마다 화면을 갱신해요. 저장 기능을 쓴다면 `await game.save.restore()`가 `true`를 반환한 뒤에 조작을 열어 주세요. 플레이어가 새 게임을 시작하기로 하면 `game.save.startNew()`를 호출하고 역시 `true`를 확인한 뒤 조작을 허용하세요. `{ slots: true }`일 때 이 버튼은 `await game.slots.startNew()`를 호출하고, `game.save.startNew()`는 저장 없이 열렸을 때 카드가 스스로 시작하는 게임에만 쓰세요.

## API

### `createGame(definition, sdk, options)`

규칙 정의, 환경 SDK, 에셋 매니페스트를 연결해 게임 인스턴스를 만들어요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `definition` | 예 | `id`, `saveVersion`, `initial()`, `commands`를 담은 게임 정의 객체 |
| `sdk` | 예 | 게임 환경에서 제공하는 SDK 객체. 로컬 규칙 테스트 시 `{}` 전달 가능 |
| `options` | 아니오 | 로컬 리플레이용 `{ seed }`나 실제 실행용 `{ assetManifest }` 등 추가 설정. `{ slots: true }`를 넘기면 저장 칸을 사용합니다(아래 참고). `{ slots: { label(state) } }`는 저장에 이름도 붙입니다. `{ slots: { max: 8 } }`는 저장 키를 10개보다 적게 씁니다(FAQ 참고). |

### 주요 메서드와 속성

| 멤버 | 설명 |
|---|---|
| `game.dispatch(name, args)` | 조작을 검증하고 실행해 `{ ok, error }` 결과를 반환해요 |
| `game.state` | 현재 게임 상태(JSON 객체)를 읽어요 |
| `game.on('state:change', fn)` | 상태 변경이나 복원 후 콜백을 실행해 화면을 갱신해요 |
| `game.log()`, `game.replay(log)`, `hashState(state)` | 조작 로그를 내보내고 같은 시작점에서 리플레이해 상태 해시를 비교해요 |
| `game.turn.run(steps)` | 플레이어가 누르면 AI 턴을 바로 실행해요. 사전 예상이나 상한은 표시하지 않고, 실제 차감은 플랫폼 기록에 표시돼요 |
| `game.turn.resume({ manual: true })` | 유료 턴 전송 결과가 불명확할 때 플레이어가 확인을 누르면 상태를 다시 조회해요 |
| `game.turn.stop()` | 카드에 직접 만든 중지 버튼용이에요. 보내는 중인 호출을 멈추고 사용한 만큼만 과금하며, 그 뒤로는 아무것도 보내지 않아요. 기본 동작이 있는 단계는 그 동작으로 끝나고, 나머지는 `game.turn.retry()`로 멈춘 단계부터 이어 가요. 실행 중인 호출이 없으면 `false`를 돌려줘요. `ai.call`의 답이 오지 않아 `unknown`으로 끝나면, 게임 상태를 바꾸지 않고 같은 호출을 다시 하세요. 처음 결과를 받아 오고 두 번 과금되지 않아요 |
| `game.save.continueFromSave()` | 턴이 `unsaved_progress`를 던질 때(저장 이후 유료 턴을 재생할 수 없음, 예: `replay: 'none'` 단계) 저장한 곳부터 이어 갑니다. 그다음 턴을 다시 실행합니다 |
| `game.save.restore()`, `game.save.startNew()`, `game.save.checkpoint()` | 현재 대화의 저장을 불러오거나 새 게임을 시작하고 체크포인트를 남겨요 |
| `game.save.failure()`, `game.save.retry()`, `game.save.waiting()` | 완료된 턴은 플랫폼에 저장되지 않아도 결과가 유효해요. 저장될 때까지 `failure()`는 `{ code, full, message, tries }`를 반환하고, 평소에는 `null`이에요. 게임이 자동으로 다시 저장하며, `retry()`는 바로 다시 저장해요. 저장되기 전에는 다음 단계가 보내기 전에 멈출 수 있어요(`error.heldBySave`, 차감 없음). `save:recovered`를 받은 뒤 시작하면 돼요. `waiting()`은 쓰기가 플랫폼의 횟수 제한을 기다리는지 알려 줘요. 이벤트: `save:failed`, `save:recovered`, `save:waiting`, `save:caught-up` |
| `game.assets.url(key)`, `game.assets.preload(group)` | 매니페스트에서 에셋 URL을 찾거나 그룹 단위로 미리 불러와요 |
| `game.locked` | 더 최신 진행이 발견됐거나 검증할 수 없어 잠긴 상태를 알려 줘요 |
| `TURN_ERROR_CODES` | `game.turn.run()`이 던지는 오류 코드(`err.code`). `err.sent === false`면 이 호출은 모델에 닿지 않았어요 |
| `game.slots.list()`, `saveAs(key?)`, `load(key)`, `startNew()`, `remove(key)`, `usage()` | `{ slots: true }`일 때만 있습니다. 저장 칸 목록, 플레이 중인 게임을 사본으로 저장, 저장을 이 대화의 자동 저장으로 불러오기, 새 게임, 칸 삭제(`'legacy'`는 1.x 저장 삭제), 10칸 사용량 |
| `definition.channel` | `{ slots: true }`이고 호스트에 카드 스트림이 있을 때: AI 좌석이 플랫폼을 통해 기억하고, 저장·불러오기·새 게임 때 기억도 게임과 함께 움직여요(FAQ 참고) |

자세한 연동 방법은 [통합 가이드](./AGENTS.md)와 [TypeScript 타입 정의](../../contracts/game.d.ts)를 참고하세요.

## 자주 묻는 질문

**같은 로그를 리플레이했는데 결과가 다르게 나와요.**
상태와 명령 인자는 모두 JSON으로 직렬화할 수 있어야 해요. 규칙 안에서 난수가 필요하면 `Math.random()` 대신 `ctx.rng`를 써야 리플레이 결과가 일치해요.

**유료 AI 턴의 조건은 무엇이고, 전송 결과가 불확실할 땐 어떻게 하나요?**
쓰기 가능한 저장, 검증된 현재 대화 진행, 그리고 해당 단계에 필요한 SDK 기능이 갖춰져 있어야 해요. 결과가 불확실할 때는 미확정 상태를 유지하다가, 플레이어가 확인 버튼을 누르면 `game.turn.resume({ manual: true })`를 호출하세요.

**AI에게 숨겨야 하는 비공개 정보는 어떻게 다루나요?**
비밀 정보는 모델 입력에 넣지 마세요. 숨겨진 정보가 포함된 단계는 `replay: 'none'`으로 설정하고, AI가 알아도 되는 필드만 전달하세요.

**`game.locked`가 잠겼을 때 화면은 어떻게 보여 주나요?**
더 최신 저장이 있거나 현재 진행을 검증할 수 없다는 뜻이에요. 페이지를 새로고침하거나 나갔다가 다시 들어오도록 안내 문구를 표시해 주세요.

**이 컴포넌트 안에 화면 렌더링 기능도 들어 있나요?**
아니요. 화면은 일반 HTML/DOM으로 만들거나 `official/engine-phaser`(2D), `official/engine-three`(3D)와 함께 구성하세요.

**카드의 게임을 다른 게임으로 바꾸면 이전 저장은 어떻게 되나요?**
저장은 정의의 게임 `id`에 묶여 있어요. `id`가 다른 게임으로 바꾸면 이전 게임의 저장은 무시되고, 새 게임의 첫 저장이 그 자리를 덮어써요. 플레이어 진행을 이어가려면 같은 `id`를 유지하고 `saveVersion`을 올린 뒤 `migrate`를 제공하세요.

**저장에 기록이 없는데 AI 좌석은 어떻게 기억하나요? (1.3.0)**
정의에 `channel`을 넣고(테이블 게임이면 `community/multi-context-table` 1.4.0의 `tableChannel()`) `{ slots: true }`를 쓰세요. AI를 호출하기 전마다 코어가 그 뒤로 게임이 기록한 내용을 대화의 카드 스트림에 써 넣고, 각 좌석의 context는 자기 몫을 거기서 읽어요. `saveAs`는 사본에 스트림을 고정하고, `load`는 모든 좌석을 그 저장 시점으로 되돌려요(다른 대화의 저장이거나 고정이 밀려난 저장이면 좌석은 게임 자체의 기록에서 새로 시작해요). 새 게임은 빈 스트림으로 시작하고, 저장을 삭제하거나 덮어쓰면 그 고정이 풀려서 어떤 저장도 가리키지 않는 내용은 남지 않아요. 좌석의 기록이 모델에 들어가지 않으면 과금 전에 거절되고 `row.reason === 'context_full'`이 돼요. 스트림이 없는 호스트에서는 아무것도 달라지지 않아요.

**저장 칸은 어떻게 동작하나요?**
`createGame(definition, sdk, { slots: true })`를 사용합니다. 대화마다 한 칸(자동 저장)으로 플레이하며 매 턴 저장됩니다. `game.slots.saveAs()`는 그 게임을 다른 칸에 복사하고, 이후 턴은 그 칸을 바꾸지 않습니다. `game.slots.load(key)`는 저장을 이 대화의 자동 저장으로 복사하므로 저장 자체는 그대로 남고, 어느 대화에서든 다시 불러올 수 있습니다. 칸마다 압축해서 한 칸에 한 게임, 카드마다 10칸입니다. 1.x의 이전 저장은 목록에 한 줄로 보이며 삭제할 수 있지만 이어서 할 수는 없습니다. 옵션을 넘기지 않으면 동작은 바뀌지 않습니다. `game-turn-ux`의 `renderSlots`로 기본 저장 화면을 그릴 수 있습니다. `{ slots: { label: (state) => '2일째 밤' } }`을 넘기면 저장할 때마다 게임 상태로 이름을 붙여, 자동 저장과 거기서 저장한 세이브에 턴 수 대신 그 이름이 나옵니다. `{ slots: { max: 8 } }`로 하면 카드가 저장 키를 8개 쓴 뒤에는 새 칸을 만들지 않습니다. 카드가 직접 쓰는 키도 셉니다. `usage()`와 가득 참 표시도 이 수를 따르고, 이미 있는 칸은 그대로 쓸 수 있습니다. 8 이하면 칸이 모두 찬 상태에서 호출 중에 페이지가 사라져도 결과를 다시 받을 자리가 남습니다. 공개한 카드에서 줄일 때는 먼저 플레이어에게 알려 주세요. 유료 결과를 잃었거나 마지막 채팅 답변이 삭제되거나 다시 작성되면 게임을 이어 가지 못할 수 있습니다. 플레이어가 페이지를 새로 고친 뒤 따로 저장해 둔 게임을 불러오거나 새 게임을 시작하면 같은 대화에서 계속할 수 있습니다. 멈춘 게임의 자동 저장으로는 이어 갈 수 없으니 가끔 다른 칸에 저장하도록 안내하세요. 게임이 더 진행되지 않는 상태라면 페이지를 연 뒤 2분 안에 해야 하며, 그 뒤에는 `load()`와 `startNew()`가 거부되므로 한 번 더 새로 고친 뒤 바로 불러오도록 안내하세요. 계속할 수 있는 게임에는 이 시간 제한이 없습니다. 아직 결과를 기다리는 중이라면 먼저 다시 시도하게 해 주세요.
