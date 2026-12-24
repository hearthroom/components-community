# 채팅 상태 동기화

플레이어가 대화를 되돌리거나 다시 생성하거나 분기하거나 바꿀 때, 카드의 수치도 그에 맞는 상태로 돌아가게 해요. 먼저 필드마다 담당을 정해요. 체력이나 아이템은 프로그램이 바꾸고, 기분이나 장소는 AI 답변이 정하는 식이라 서로 덮어쓰지 않아요.

데이터만 다루고, 화면은 없으며 AI를 호출하지도 않아요.

**언제 쓰나요**: 채팅에서 수치를 기록하면서, 되돌리면 수치도 함께 돌아가길 원하는 카드에 알맞아요. 전체 화면 게임에서 이미 `official/game-core`로 저장하고 있다면 필요 없어요. 바로 쓸 수 있는 캐릭터 시트가 필요하면 `community/rpg-sheet-kit` 컴포넌트를 함께 쓰세요.

![chat-state-sync로 동기화한 수치: 왼쪽은 대화, 오른쪽은 프로그램과 AI가 각각 맡는 필드](media/cover.webp)

*chat-state-sync로 동기화한 수치: 왼쪽은 대화, 오른쪽은 프로그램과 AI가 각각 맡는 필드*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/chat-state-sync --dir my-game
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
hearthroom component add community/chat-state-sync --dir my-game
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
  const { createChatStateSync } = await use('chat-state-sync');
  const sync = createChatStateSync({
    sdk,
    schema: {
      hp: { owner: 'code', initial: 20, min: 0, max: 20 },
      mood: { owner: 'model', initial: '평온', aliases: ['기분'] },
    },
    onWarn: (info) => console.warn(info.code),
  });

  sdk.stage.open('content');
  const root = sdk.stage.el();
  root.innerHTML = '<p></p><button style="min-height:44px">피해 −4</button>';
  const [view, button] = root.children;

  const render = () => {
    const { hp, mood } = sync.getState();
    const { status } = sync.getMeta();
    view.textContent = `체력 ${hp} · 기분 ${mood} · ${status}`;
    button.disabled = status !== 'ready';
  };
  sync.onChange(render);
  button.onclick = () => sync.applyOps([{ op: 'add', path: 'hp', delta: -4 }]);

  await sync.start();
  render();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. AI 답변에 아래 블록이 있으면 기분은 바뀌지만 체력은 바뀌지 않아요. 체력은 프로그램이 맡기 때문이에요.

```
[status]
기분: 행복
hp: 1
[/status]
```

`my-game/definition.md`에서 AI에게 답변마다 이 블록을 붙이라고 알려 주세요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 체력, 기분, `ready`가 한 줄로 보여요. “피해 −4” 버튼을 누르면 체력이 16이 돼요. 실제 대화에서 되돌리면 체력도 함께 돌아가요.

## API

### `createChatStateSync(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `sdk` | 없음 | 넘기지 않으면 동기화도 저장도 하지 않아요. |
| `schema` | 필수 | 필드별 설정이에요. 아래 표를 보세요. |
| `onWarn(info)` | 없음 | 문제가 생기면 호출돼요. `info.code` 값을 확인하세요. |
| `adapter` | 없음 | 캐릭터 시트를 연결해요. `createRpgSheetAdapter()` 함수로 만들어요. |
| `opHandlers` | `{}` | 직접 정의한 조작이에요: `(draft, op) => { … }`. |
| `statusBlock` | `'status'` | 답변 속 블록의 이름이에요. `false`면 읽지 않아요. |
| `modelSourcePriority` | `'state-first'` | 카드 변수와 블록에 모두 값이 있을 때 어느 쪽을 먼저 쓸지 정해요. 다른 선택지는 `'status-first'`예요. |
| `extractModelState(item, current)` | 없음 | 원하는 방식으로 답변에서 수치를 읽어요. |
| `saveKey` | `'chat_state_sync'` | 저장에 쓰는 이름이에요. |
| `maxBytes` | `58000` | 저장 크기의 상한이고, 최대 65000이에요. |
| `keepRecent`, `milestoneEvery`, `maxMilestones` | `12`, `10`, `6` | 대화마다 남길 최근 저장 지점 수, 더 오래된 것을 몇 개 간격으로 남길지, 그 최대 개수예요. |
| `debounceMs` | `300` | 값이 바뀐 뒤 저장에 쓰기까지의 시간이에요. |
| `pushCodeToState` | `true` | `syncToState`를 표시한 필드를 카드 변수에 다시 쓸지 정해요. |

`schema`의 필드별 속성:

| 속성 | 설명 |
|---|---|
| `owner` | 필수예요. `'code'`는 프로그램이 바꾸고, `'model'`은 AI 답변이 정해요. |
| `initial` | 초깃값이에요. |
| `min`, `max` | 수치 범위예요. 벗어난 값은 자동으로 범위 안으로 맞춰요. |
| `aliases` | 다른 표기예요. 예: `['기분']`. |
| `private` | `getPublicState()` 결과에 넣지 않아요. |
| `syncToState` | 카드 변수에 다시 써서 AI도 볼 수 있게 해요. |
| `validate(value)` | 직접 검사해요. `true`를 돌려줄 때만 받아들여요. |

| 멤버 | 설명 |
|---|---|
| `await start()` | 동기화를 시작해요. |
| `getState()`, `getCodeState()`, `getModelState()`, `getPublicState()` | 현재 값을 읽어요. |
| `applyOps(ops, options?)` | 프로그램에서 수치를 바꿔요. 아래를 보세요. |
| `applyCodePatch(patch)` | 몇 개 필드의 새 값을 바로 지정해요. |
| `ingestModelState(input)` | AI가 준 값을 임시로 적용해요. 다음 동기화 때 다시 계산해요. |
| `getMeta()` | 상태 정보예요. `status` 값이 `'ready'`일 때 수치를 바꾸세요. |
| `onChange(fn)` | 값이 바뀌면 호출돼요. `fn` 함수는 `{ state, meta, transition, … }` 객체를 받아요. 해제용 함수를 돌려줘요. |
| `await syncNow()`, `checkpoint()`, `await flush()` | 바로 동기화하기, 저장 지점 남기기, 바로 저장에 쓰기예요. |
| `dispose()` | 사용을 멈춰요. 먼저 저장하지는 않아요. |

### 수치 바꾸기

`applyOps` 함수는 조작 목록을 받아요.

| 조작 | 설명 |
|---|---|
| `{ op: 'set', path, value }` | 값을 설정해요. |
| `{ op: 'add', path, delta }` | 더하거나 빼요. |
| `{ op: 'push', path, value, unique }`, `{ op: 'remove', path, value }` | 목록에 추가하거나 목록에서 빼요. |
| `{ op: 'merge', path, value }`, `{ op: 'delete', path }` | 객체를 합치거나 삭제해요. |

기본적으로 하나라도 잘못되면 전체를 적용하지 않아요. `{ atomic: false }` 옵션을 주면 잘못된 것만 건너뛰어요. `idempotencyKey` 값을 주면 같은 조작이 두 번 적용되지 않아요. 반환값은 `{ ok, applied, rejected, state }` 객체예요.

### 캐릭터 시트 연결

```js
const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
const sync = createChatStateSync({
  sdk,
  adapter,
  schema: { sheet: { owner: 'code' } },
});
```

`sheet`는 `rpg-sheet-kit`의 `createRpgSheet()` 함수로 만든 것이에요. 연결하면 `applyOps` 함수에서 `item.add`, `stat.adjust` 같은 조작도 쓸 수 있어요.

그 밖에 내보내는 것: `defineOwnership`, `applyStateOps`, `readHistorySnapshot`, `createSnapshotStore`, `parseStatusBlock(text, blockName?)`, `extractVariablesData`, `unwrapMvuValue`, 그리고 식별자를 계산하는 작은 함수들이에요.

## 오류 처리

`schema` 정의가 잘못되면 만드는 즉시 `TypeError`가 발생해요.

| 메시지 | 원인과 해결 |
|---|---|
| `Field "…" must declare owner as "code" or "model"` | 필드에 `owner` 값이 없어요. |
| `Invalid or forbidden schema field key: …` | `rules`, `truth`, `solution`, `preset`처럼 쓸 수 없는 이름이에요. 다른 이름을 쓰세요. |
| `Alias "…" collides across fields` | 두 필드가 같은 별칭을 써요. |

조작이 실패해도 오류를 던지지 않아요. 이유는 `rejected[].reason`에 있어요: `undeclared`(그런 필드 없음), `owned_by_model`(AI가 맡은 필드), `invalid_value`, `validation_failed`, `unknown_op`.

`onWarn`에서 자주 보는 `code`:

| `code` | 원인과 해결 |
|---|---|
| `OWNERSHIP_VIOLATION` | AI가 프로그램이 맡은 필드를 바꾸려 했거나 그 반대예요. 이미 막았고, 필드 이름은 `info.violations`에 있어요. |
| `SNAPSHOT_TOO_LARGE` | 데이터가 너무 커서 저장할 수 없어요. 필드 내용을 줄이세요. |
| `HOST_DENIED` | 플랫폼이 저장을 허용하지 않아요. 예를 들어 플레이어가 로그인하지 않은 경우예요. |
| `HISTORY_INVALID`, `HISTORY_LIMIT` | 전체 대화 기록을 읽지 못해서 이번에는 동기화하지 않았어요. |

## 제한과 자주 묻는 질문

**페이지를 열자마자 수치를 바꿨는데 왜 다시 돌아가나요?**
대화 기록을 아직 다 읽지 못했기 때문이에요. 예제의 버튼처럼 `getMeta().status` 값이 `'ready'`가 될 때까지 기다리세요.

**아주 오래전으로 되돌렸더니 수치가 달라요.**
대화마다 최근 저장 지점 12개와 더 오래된 몇 개만 남겨요. 더 멀리 되돌리면 더 앞선 저장 지점을 쓰고, 그보다 앞이면 초깃값이 돼요. 더 정확해야 하면 `keepRecent` 값을 높이세요. 다만 저장 크기가 커져요.

**화면을 닫기 전에 무엇을 해야 하나요?**
먼저 `await sync.flush()` 호출을 한 다음 `dispose()` 호출을 해야 방금 바꾼 수치가 사라지지 않아요.

**`min`, `max` 설정은 언제 적용되나요?**
`set`, `add`, `applyCodePatch`로 필드 전체를 바꿀 때와 AI가 준 값에 적용돼요. `push`, `merge`, 필드 안쪽의 값은 검사하지 않아요.

**기분을 “행복, 조금 피곤”이라고 썼는데 왜 다른 값이 됐나요?**
쉼표는 목록 구분으로 처리돼요. AI에게 한 단어만 쓰게 하거나 `extractModelState` 함수로 직접 읽으세요.
