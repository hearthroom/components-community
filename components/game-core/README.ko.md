# 게임 규칙과 저장

게임 카드의 규칙과 저장을 맡아요. 시작 상태와 명령별 규칙을 적어 두면, 명령이 가능한지 확인하고, 상태를 바꾸고, 화면에 다시 그리라고 알리고, 진행 상황을 이 대화에 저장해요. 플레이어가 버튼을 누를 때와 AI가 한 수를 둘 때 같은 규칙을 거치기 때문에, AI가 점수를 마음대로 바꿀 수 없어요.

화면은 그리지 않아요. 화면은 일반 웹 요소로 만들거나 `community/engine-phaser`(2D), `community/engine-three`(3D)를 함께 쓰세요.

이 커뮤니티 버전과 `official/game-core`는 카드 한 장에 하나만 둘 수 있어요. 다른 컴포넌트는 어느 쪽과도 함께 쓸 수 있어요(`hearthroom` 0.13.43 이상 필요).

**언제 쓰나요**: 점수, 턴, 승패, 저장이 있거나 AI가 규칙에 따라 움직여야 하는 카드에 알맞아요. 코드로 된 규칙 없이 AI가 쓰는 글만으로 진행하는 카드에는 필요 없어요.

![플레이어와 AI가 같은 규칙으로 동전을 줍고, 페이지를 다시 열어도 진행 상황이 남아 있어요](media/cover.webp)

*플레이어와 AI가 같은 규칙으로 동전을 줍고, 페이지를 다시 열어도 진행 상황이 남아 있어요*

## 설치

`hearthroom game init`으로 만든 새 카드에는 공식 버전이 이미 들어 있어서 따로 설치하지 않아도 돼요. 커뮤니티 버전으로 바꾸려면 바로 설치하세요. 공식 버전이 이 버전으로 바뀌어요.

```sh
hearthroom component add community/game-core --dir my-game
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
hearthroom component remove official/game-core --dir my-game
hearthroom component add community/game-core --dir my-game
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

`contexts/starter.json`과 `card.json`의 `collect` 도구는 카드를 만들 때부터 들어 있어요. 직접 게임을 만들 때는 도구 이름을 명령 이름과 똑같이 해야 해요.

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const game = createGame({
    id: 'token-demo',
    saveVersion: 1,
    initial: () => ({ tokens: 0 }),
    commands: {
      collect: {
        description: 'Collect one token',
        sources: ['player', 'model'],
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.tokens < 5 ? null : 'Round complete'),
        apply(state) {
          state.tokens += 1;
          return [{ type: 'token:collected' }];
        },
      },
    },
    steps: {
      aiCollect: { version: 1, channel: 'context', context: 'starter', tool: 'collect', vars: (state) => ({ tokens: state.tokens }) },
    },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p id="count"></p><button id="me">하나 줍기</button> <button id="ai">AI에게 줍기 맡기기</button><p id="note"></p>';
  const $ = (id) => root.querySelector('#' + id);

  const draw = () => {
    $('count').textContent = game.state.tokens + ' / 5';
    $('me').disabled = $('ai').disabled = game.state.tokens >= 5;
  };
  game.on('state:change', draw);

  $('me').onclick = () => {
    const move = game.dispatch('collect', {});
    if (move.ok) game.save.checkpoint();
    $('note').textContent = move.ok ? '' : move.error;
  };
  $('ai').onclick = async () => {
    $('ai').disabled = true;
    try {
      const { rows } = await game.turn.run([{ step: 'aiCollect' }]);
      $('note').textContent = rows[0].status === 'applied' ? 'AI가 하나 주웠어요' : 'AI 차례가 끝나지 못했어요';
    } catch (err) {
      $('note').textContent = 'AI 차례가 끝나지 못했어요 (' + err.code + ')';
    }
    draw();
  };

  if (!(await game.save.restore())) game.save.startNew();
  draw();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** ‘0 / 5’와 버튼 두 개가 보여요. ‘하나 줍기’를 누르면 숫자가 1 늘어요. ‘AI에게 줍기 맡기기’를 누르면 AI도 같은 규칙으로 1을 늘리고, 아래에 ‘AI가 하나 주웠어요’라고 나와요. 5가 되면 두 버튼 모두 비활성화돼요. 새로고침해도 숫자는 남아 있어요. 미리보기의 AI는 모의 AI라서 포인트를 쓰지 않아요.

## API

### `createGame(definition, sdk, options)`

`definition`은 게임의 규칙이에요.

| 필드 | 필수 | 설명 |
|---|---|---|
| `id` | 예 | 게임 식별 이름이에요. 저장 데이터가 여기에 연결되니 배포한 뒤에는 바꾸지 마세요. |
| `saveVersion` | 예 | 저장 버전이에요. 양의 정수예요. 상태의 형식이 바뀌면 1 올리고 `migrate`를 제공하세요. |
| `initial(seed)` | 예 | 시작 상태를 돌려줘요. 상태에는 JSON으로 바꿀 수 있는 값만 넣을 수 있어요. |
| `commands` | 예 | 명령이에요. 명령마다 `description`, `schema`(인수 형식), `sources`(누가 쓸 수 있는지: `player`, `model`, `system`), 선택 항목인 `validate(state, args)`(문자열을 돌려주면 거부 이유가 돼요), `apply(state, args, ctx)`가 있어요. |
| `steps` | 아니요 | AI 턴의 단계예요. `version`, `channel`, `context`, `tool`, `vars(state, input)`, 선택 항목인 `fallback`을 적어요. |
| `derive(state)`, `project(state)` | 아니요 | 저장하지 않아도 되는 값을 계산해요. 어떤 내용을 공개할지 정해요. |

`apply`는 받은 `state`를 직접 수정하고, 반드시 이벤트 배열을 돌려줘야 해요. 이벤트가 없으면 `[]` 값을 돌려주세요. 랜덤에는 `Math.random()` 대신 `ctx.rng`를 써야 다시 재생해도 같은 결과가 나와요.

`options`: `assetManifest`는 에셋 목록이에요. `seed`는 랜덤 시드를 고정해요. `slots: true`를 주면 여러 저장 칸을 쓸 수 있고, `slots: { label, max }`로 저장에 이름을 붙이고 칸 수를 제한할 수 있어요(1~10).

### 게임 진행

| 멤버 | 설명 |
|---|---|
| `game.state` | 현재 상태예요. 읽기만 하세요. |
| `game.dispatch(name, args)` | 명령 하나를 실행하고 `{ ok, error }`를 돌려줘요. |
| `game.on(event, fn)` | 이벤트를 받고, 구독을 해제하는 함수를 돌려줘요. `state:change`는 상태가 바뀌거나 저장을 불러온 뒤에 발생해요. 명령이 돌려준 이벤트도 여기로 받아요. |
| `game.locked` | 진행이 잠긴 이유예요. 잠기지 않았으면 빈 값이에요. |
| `game.log()`, `game.replay(log)`, `hashState(state)` | 명령 기록 내보내기, 다시 재생, 상태 비교예요. 문제를 찾을 때 써요. |

### AI 턴

| 멤버 | 설명 |
|---|---|
| `await game.turn.run([{ step, input }])` | 1~16개의 단계를 실행하고 `{ rows, charged }`를 돌려줘요. 각 행의 `status`는 `applied`(완료), `fallback`(대체 결과를 사용함), `failed`, `stopped`, `unknown`(결과가 아직 확실하지 않음) 중 하나예요. |
| `game.turn.stop()` | 실행 중인 AI를 멈춰요. 이미 생성된 부분은 사용량만큼 포인트가 차감돼요. |
| `game.turn.retryable()`, `game.turn.retry()` | 실패한 단계를 확인하고 다시 실행해요. 완료된 단계는 다시 실행하지 않아요. |
| `game.turn.pending()`, `game.turn.resume({ manual: true })` | 결과가 아직 확실하지 않은 단계를 확인하고, 플레이어가 버튼을 누를 때 대조해요. |

### 저장과 에셋

| 멤버 | 설명 |
|---|---|
| `await game.save.restore()` | 이 대화의 저장을 불러와요. 불러왔으면 `true`를 돌려줘요. |
| `game.save.startNew(seed?, { replace })` | 새 판을 시작해요. 직접 만든 ‘새 판 시작’ 버튼에서는 `replace: true`를 넘기세요. 그래야 기존 저장이 교체돼요. |
| `await game.save.checkpoint()` | 저장하고 `{ ok, reason }` 값을 돌려줘요. AI 턴은 알아서 저장되지만 플레이어가 직접 한 동작은 저장되지 않아요. 스테이지를 깨거나 턴을 끝낼 때처럼 알맞은 시점에 호출하세요. |
| `await game.save.restorable()` | 대화 기록에서 게임을 다시 이을 수 있는지 알려줘요. `true`나 `false`이고, 확실하지 않으면 `null`이에요. 1.9.12부터 있는 기능이에요. `true`일 때만 복원 버튼을 보여주고, 누르면 `game.save.restore(undefined, { manual: true })`를 호출하세요. |
| `game.save.continueFromSave()` | `unsaved_progress` 오류가 나오면 저장한 시점부터 이어서 해요. |
| `game.slots.list()`, `saveAs(key?)`, `load(key)`, `startNew()`, `remove(key)`, `usage()` | 여러 저장 칸을 다뤄요. 목록 보기, 다른 칸에 저장, 불러오기, 새로 시작, 삭제, 사용량 확인이에요. `slots` 옵션을 켜야 해요. |
| `game.assets.url(key)`, `game.assets.preload(group)` | 에셋 URL을 가져와요. 에셋 묶음을 미리 불러와요. |

다음 날을 표시하기 전에 입력을 멈추고 `await game.save.checkpoint(undefined, { critical: true })` 를 호출하세요. `ok` 일 때만 진행하세요. 실패하면 `code` 를 표시하고 보상을 다시 지급하지 않고 같은 상태로 재시도하세요. `SAVE_TIMEOUT` 은 8초 안에 확인되지 않았다는 뜻이며 나중에 저장될 수도 있습니다. 같은 게임에서 대기 중인 이름 없는 일반 저장은 합쳐질 수 있습니다. 성공 시 `requestedRevision` 과 `savedRevision` 으로 요청과 저장 시점의 버전을 비교하세요. 이름 있는 저장과 결제 기록은 개별로 보관됩니다.

저장 칸, 여러 AI의 기억, 연결이 끊긴 뒤의 대조에 대한 자세한 내용은 [개발 안내](https://github.com/hearthroom/components-community/blob/main/components/game-core/AGENTS.md)(영어)에 있어요.

## 오류 처리

규칙에 맞지 않는 명령은 오류를 던지지 않고, `game.dispatch`가 `{ ok: false, error }`를 돌려줘요.

| `error` | 원인과 해결 |
|---|---|
| `Unknown command` | 명령 이름을 잘못 썼거나 `commands`에 없어요. |
| `Command source is unavailable` | `sources`에 이 호출 주체가 없어요. 예를 들어 AI가 쓸 명령에 `model`이 빠진 경우예요. |
| `Command arguments do not match the schema` | 인수가 `schema`에 맞지 않아요. |
| `validate`에 직접 쓴 문자열 | 규칙에서 허용하지 않아요. 플레이어에게 그대로 보여줄 수 있어요. |
| `Command must return an array of typed events`, `Expected a JSON value` | `apply`가 이벤트 배열을 돌려주지 않았거나, 상태에 JSON으로 바꿀 수 없는 값이 있어요. |

`game.turn.run`, `retry`는 실패하면 오류를 던져요. `err.code`로 구분하세요. `err.sent === false`라면 이 단계가 AI에게 전달되지 않았다는 뜻이에요.

| `err.code` | 원인과 해결 |
|---|---|
| `BUSY` | 이전 단계가 아직 실행 중이에요. 실행하는 동안에는 버튼을 비활성화하세요. |
| `not_ready` | 저장을 불러오지도, 새 판을 시작하지도 않았어요. `restore()`나 `startNew()`를 먼저 끝내세요. |
| `invalid_plan` | 없는 단계 이름이거나 단계 수가 1~16을 벗어났어요. |
| `capability_missing` | 이 카드나 대화에서는 AI나 저장을 쓸 수 없어요. `err.data.capability`를 확인하세요. |
| `save_unavailable`, `save_over_budget` | 저장을 읽거나 쓸 수 없거나, 이번 판의 데이터가 너무 커요. 너무 큰 경우에는 필요 없는 저장을 지우라고 플레이어에게 안내하세요. |
| `conversation_changed` | 플레이어가 대화를 바꿔서 이 단계는 취소돼요. |
| `newer_progress` | 1.9.12부터예요. 다른 탭에 더 최신 진행 상황이 있어서 이 단계는 전달되지 않았어요. 플레이어에게 페이지를 새로고침해 달라고 안내하세요. |
| `unsaved_progress` | 저장한 뒤의 진행 상황을 다시 이을 수 없어요. 플레이어가 버튼을 누르면 `game.save.continueFromSave()`를 호출하게 하세요. |
| `slots_full`, `slot_busy`, `slot_unreadable` | 저장 칸이 가득 찼거나, 그 칸에 아직 확정되지 않은 결과가 있거나, 그 칸을 읽을 수 없어요. |

`game.locked`에 값이 있으면 플레이어에게 페이지를 새로고침해 달라고 안내하세요. 이런 안내를 직접 만들고 싶지 않다면 `community/game-barrier`, `community/game-turn-ux`를 설치하세요.

설치할 때 `conflicting sources for game-core` 메시지가 나오면 `hearthroom`이 0.13.42 이하 버전이라는 뜻이에요. `hearthroom upgrade`를 실행한 뒤 다시 설치하세요. 카드는 바뀌지 않았고 그대로 쓸 수 있어요.

## 제한과 자주 묻는 질문

**새로고침하면 왜 몇 단계가 사라지거나 처음으로 돌아가나요?**
플레이어의 동작 뒤에 `game.save.checkpoint()` 함수를 호출하지 않아서예요. 조작이 잦은 게임은 매번 저장하지 말고, 손이 약 2초 멈추면 한 번, 계속 움직이는 동안에는 약 10초에 한 번 저장하세요. 플랫폼에서 분당 저장 횟수를 제한하기 때문이에요. 또 페이지를 열 때 먼저 `await game.save.restore()` 함수를 호출하고, `false` 값이 돌아올 때만 새 게임을 시작하세요.

**같은 기록을 다시 재생했는데 결과가 왜 다른가요?**
규칙 안에서 `Math.random()`이나 현재 시각을 썼기 때문이에요. 랜덤은 `ctx.rng`로 바꾸고, 시각은 명령의 인수로 넘기세요.

**숨긴 정보를 AI가 볼 수 있나요?**
AI는 `vars`가 돌려주는 내용만 보니, 거기에 정답을 넣지 마세요. 단계의 인수 자체가 비밀이면 `replay: 'none'`도 추가하세요.

**게임의 `id`를 바꾸면 이전 저장은 어떻게 되나요?**
다른 게임이 되어서 읽을 수 없어요. 규칙이나 상태 형식만 바꾼다면 `id` 값은 그대로 두고, `saveVersion`을 올리고 `migrate`를 제공하세요.

**저장이 사라졌는데 대화 기록에서 다시 이을 수 있나요?**
가능할 수도 있어요. AI 턴의 기록만으로 진행 상황을 빠짐없이 계산해 낼 수 있어야 해요. 마지막 AI 턴 이후에 실행한 명령과 `replay: 'none'`을 지정한 단계는 기록에 없어요.

**저장 칸은 몇 개인가요?**
카드마다 10칸이고, 한 칸에 한 판이 들어가요. `saveAs()`는 사본을 저장해서 이후의 턴이 사본을 바꾸지 않아요. `load()`는 이 대화에서 진행 중인 판을 교체해요.
