# 인벤토리, 관계, 퀘스트 창

텍스트 모험 카드에 능력치, 가방과 장비, 인물 관계, 임무, 카운트다운을 담은 캐릭터 패널을 붙여요. 플레이어가 아이템의 버튼을 누르면 알맞은 행동 문장이 채팅 입력창에 들어가고, 보낼지는 플레이어가 정해요.

아이템 획득이나 호감도 상승처럼 AI가 제안한 변경을 검사해서 말이 되는 것만 패널에 기록할 수도 있어요. 스스로 저장하지는 않아요. 새로고침하면 AI가 바꾼 내용은 대화를 바탕으로 다시 계산할 수 있지만(‘AI가 패널을 갱신하게 하기’ 참고), 나머지는 처음 값으로 돌아가요. 보관하는 방법은 자주 묻는 질문을 보세요.

**언제 쓰나요**: 아이템, 능력치, 호감도, 임무를 기록하는 텍스트 모험이나 TRPG 카드에 알맞아요. 되돌리기와 분기에 맞춰 패널도 바뀌게 하려면 `community/chat-state-sync`와 함께 쓰세요. 이런 정보를 기록할 일이 없는 카드에는 필요 없어요.

![rpg-sheet-kit으로 능력치, 가방, 관계, 임무를 보여주는 캐릭터 패널](media/cover.webp)

*rpg-sheet-kit으로 능력치, 가방, 관계, 임무를 보여주는 캐릭터 패널*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/rpg-sheet-kit --dir my-game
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
hearthroom component add community/rpg-sheet-kit --dir my-game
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
  const { createRpgSheet, createRpgSheetPanel } = await use('rpg-sheet-kit');
  const { locale } = sdk.user.get();

  const sheet = createRpgSheet({
    stats: [{ id: 'hp', label: '체력', value: 18, max: 20 }],
    inventory: {
      items: [
        { id: 'key', name: '구리 열쇠', actionDraft: '{name} 하나를 꺼내 지하실 문을 열어 볼게요.' },
        { id: 'tonic', name: '진정제', qty: 2, consumable: true, actionDraft: '{name} 한 병을 마실게요.' },
      ],
    },
    quests: {
      quests: [{
        id: 'cellar',
        title: '지하실 조사하기',
        steps: [{ id: 's1', label: '열쇠 찾기', status: 'past' }, { id: 's2', label: '지하실 문 열기', status: 'now' }],
      }],
    },
  }, { locale });

  sdk.stage.open('content');
  createRpgSheetPanel({ container: sdk.stage.el(), sheet, sdk, locale });

  sheet.applyOps([{ op: 'stat.adjust', id: 'hp', delta: -3 }]);
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 캐릭터 패널의 체력은 15/20이고, 가방에는 구리 열쇠와 진정제 두 병이 있고, 임무 탭에는 진행 중인 임무가 하나 있어요. '입력창에 넣기' 버튼을 누르면 초안이 채팅 입력창에 나타나요. 내 컴퓨터의 미리보기에는 실제 채팅 입력창이 없어요. 카드를 내 비공개 카드에 푸시하면 초안을 볼 수 있어요.

## API

### `createRpgSheet(initial, { locale })`

캐릭터 데이터를 만들어요. `initial`은 네 부분으로 되어 있고 모두 생략할 수 있어요.

| 부분 | 내용 |
|---|---|
| `stats` | 능력치 목록이에요: `{ id, label, value, min, max, unit }`. `max` 값을 비우면 상한이 없어요. |
| `inventory` | `items`는 아이템이에요: `{ id, name, qty, category, slot, consumable, modifiers, description, actionDraft }`. `equipped`는 처음부터 착용한 장비로, 예를 들면 `{ armor: 'coat' }`예요. |
| `relations` | `axes`는 관계의 종류, `characters`는 인물과 수치, `meters`는 비율 막대예요. |
| `quests` | `quests`는 임무, `timeline`은 일정이에요. |

초안 문장인 `actionDraft`에는 `{name}`과 `{qty}`를 쓸 수 있어요. 관계 종류의 `display` 설정이 플레이어에게 얼마나 보여줄지 정해요. `exact`는 숫자를 보여주고, `band`는 단계 이름만, `fuzzy`는 대략적인 범위만 보여줘요.

| 멤버 | 설명 |
|---|---|
| `applyOps(ops, options?)` | 변경 여러 건을 한 번에 적용해요. `{ ok, applied, rejected, publicSummary }` 객체를 돌려줘요. 말이 안 되는 건은 `rejected`에 담기고 나머지는 그대로 반영돼요. |
| `setStat(id, value)`, `adjustStat(id, delta)`, `getStats()`, `setStats(list)` | 능력치를 읽고 써요. |
| `inventory`, `relations`, `quests` | 세 부분 각각의 기능이에요. 아래를 보세요. |
| `getSnapshot()`, `loadSnapshot(data)` | 모든 데이터를 꺼내고 되돌려요. 저장할 때 써요. |
| `getPublicSummary()` | AI에게 보여줘도 되는 요약이에요. 숨긴 정확한 수치는 들어 있지 않아요. |
| `onChange(fn)` | 데이터가 바뀌면 불려요. |

| 부분 | 자주 쓰는 함수 |
|---|---|
| `inventory` | `add`, `remove`, `consume`, `setQty`, `equip`, `unequip`, `getModifiers`, `list`, `get` |
| `relations` | `defineAxis`, `setCharacter`, `setValue`, `adjust`, `getPublicView`, `setMeters` |
| `quests` | `addQuest`, `updateQuest`, `advanceStep`, `completeQuest`, `failQuest`, `tickCountdown`, `setTimeline`, `advanceTimeline` |

`applyOps`에서 쓸 수 있는 변경은 다음과 같아요.

| 종류 | 이름 |
|---|---|
| 아이템 | `item.add`, `item.remove`, `item.consume`, `item.setQty`, `item.equip`, `item.unequip` |
| 능력치 | `stat.adjust`, `stat.set` |
| 관계 | `relation.adjust`, `relation.set` |
| 임무 | `quest.add`, `quest.advance`, `quest.complete`, `quest.fail`, `quest.tick`, `timeline.advance` |

`applyOps` 옵션은 `maxOps`(기본 32), `maxStatDelta`와 `maxRelationDelta`(한 건에 바꿀 수 있는 최댓값, 기본은 제한 없음), `allowedOps`(받아들일 종류), `allowNewStats`(새 능력치 추가 허용 여부, 기본은 허용 안 함)예요.

### `createRpgSheetPanel(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `container`, `sheet` | 필수 | 패널을 둘 곳과 사용할 데이터예요. |
| `sdk` | 없음 | 초안을 입력창에 넣으려면 넘겨야 해요. |
| `locale`, `title`, `copy` | 플레이어의 언어 | 화면의 언어와 문구예요. |
| `tabs`, `initialTab` | 탭 세 개 | 보여줄 탭이에요: `inventory`, `relations`, `quests`. |
| `allowUse`, `allowEquip` | `true` | '사용'과 '장착' 버튼을 둘지 정해요. |
| `draftMode` | `'set'` | `'set'`은 입력창의 글을 바꾸고, `'append'`는 뒤에 붙이고, `'insert'`는 커서 위치에 끼워 넣어요. |
| `slotLabels` | `{}` | 장비 부위의 이름이에요. 예: `{ armor: '방어구' }`. |
| `onDraft`, `onUseItem`, `onEquipChange`, `onTabChange` | 없음 | 플레이어가 조작한 뒤에 알려줘요. |

`root`, `render()`, `setTab()`, `getTab()`, `setFeedback()`, `destroy()`를 돌려줘요.

### AI가 패널을 갱신하게 하기

네 단계예요. 아이템과 임무의 ID는 위의 `main.mjs`에 있는 것을 그대로 써요.

**1. AI에게 쓰는 법을 알려 주세요.** 아래 내용을 `my-game/definition.md` 끝에 붙여 넣으세요.

````text
이야기에서 능력치, 아이템, 임무가 바뀌면 답변 마지막에 아래 블록을 붙여 주세요. 바뀐 것이 없으면 쓰지 마세요.

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "등불" },
  { "op": "quest.advance", "id": "cellar" }
] }
```

ID: hp는 체력, key는 구리 열쇠, tonic은 진정제, cellar는 '지하실 조사하기' 임무예요. 새 아이템에는 영어로 새 ID를 붙여 주세요.
````

**2. AI의 답변은 이런 모습이에요.**

````text
문을 밀어 열자 계단에 먼지가 수북이 쌓여 있다. 헐거운 널빤지에 손을 긁혔고, 벽에는 등불 하나가 걸려 있다.

```rpg-ops
{ "ops": [
  { "op": "stat.adjust", "id": "hp", "delta": -2 },
  { "op": "item.add", "id": "lamp", "name": "등불" }
] }
```
````

**3. 답변을 받으면 적용하세요.** `main.mjs`에서 첫 번째 `const` 줄의 중괄호 안에 `parseSheetOpsBlock`을 추가한 다음, 아래 코드를 `createRpgSheetPanel(…)` 뒤에 붙여 넣으세요.

```js
const applied = new Set();
sdk.on('message:done', (message) => {
  const id = message.serverId ?? message.id;
  if (message.role !== 'ai' || applied.has(id)) return;

  const block = parseSheetOpsBlock(message.content ?? '');
  if (!block.ok) return;

  applied.add(id);
  const result = sheet.applyOps(block.ops, {
    maxStatDelta: 5,
    allowedOps: ['stat.adjust', 'item.add', 'item.remove', 'quest.advance'],
  });
  if (result.rejected.length) console.warn(result.rejected);
});
```

같은 답변이 두 번 이상 올 수 있어서, `applied`로 두 번 계산되지 않게 해요. 페이지를 다시 열면 플랫폼이 지난 메시지를 순서대로 다시 보내므로 패널은 대화에 맞춰 다시 계산돼요. 플레이어가 '사용' 버튼으로 줄인 수량은 남지 않아요. 남기려면 자주 묻는 질문을 보세요.

**4. 블록을 숨기세요.** 이 규칙이 없으면 답변 속 JSON이 플레이어에게 그대로 보여요. `my-game/rules.json`의 `rules`에 추가하세요.

```json
{
  "id": "hide-rpg-ops",
  "name": "Hide rpg-ops",
  "find": "/```rpg-ops[\\s\\S]*?```/g",
  "targets": ["ai"],
  "enabled": true,
  "replace": ""
}
```

내 컴퓨터의 미리보기에서 시험하려면 `my-game/preview/game-replies.json` 파일을 만들고 내용을 `{ "main": "…" }` 형태로 쓰세요. 2단계의 답변을 따옴표 안에 넣은 다음(줄바꿈은 `\n`, 큰따옴표는 `\"` 표기로 써요) 브라우저 콘솔에서 `sdk.message.send('문 열기')` 명령을 실행하세요. 내 컴퓨터의 미리보기는 지난 메시지를 다시 보내지 않아서, 새로고침하면 패널이 처음 값으로 돌아가요.

카드 도구를 쓸 수도 있어요. 이러면 AI가 형식을 틀릴 일이 줄어요. `buildSheetToolSchema(sheet, { maxOps: 16 })` 호출로 정의를 만들어 `card.json`의 `tools`에 넣고, 메시지를 보낼 때 `sdk.message.send(text, { tool: 'update_rpg_sheet' })`처럼 지정한 뒤, 받은 `message.toolCall.args.ops`를 읽으세요.

| 함수 | 설명 |
|---|---|
| `parseSheetOpsBlock(text, tag?)` | `rpg-ops` 블록을 읽어 `{ ok, ops, cleanText, reason }` 객체를 돌려줘요. `cleanText`는 블록을 뺀 글이에요. |
| `buildSheetToolSchema(sheet, { name, maxOps, allowedOps })` | 카드 도구 정의를 만들어요. 정의에는 아이템 ID가 없어서, AI가 기존 아이템을 바꾸게 하려면 `getPublicSummary()` 결과도 함께 줘야 해요. |

### `createSlotBag(options?, initial?)`

DOM 없이 데이터만 다루는 고정 칸 가방이에요. 같은 아이템이 한 칸의 최대치를 넘기면 자동으로 빈 칸에 이어서 쌓여요. 기존 `createInventory`와 `createRpgSheet` 동작은 그대로예요.

```js
const { createSlotBag } = await use('rpg-sheet-kit');
const bag = createSlotBag({ size: 6, defaultMaxStack: 5, stackLimits: { arrow: 20 } });
bag.add('arrow', 25);       // 0번 칸 arrow ×20, 1번 칸 arrow ×5
bag.takeAt(0, 3);           // 0번 칸에서 3개를 꺼내 17개가 남음
bag.swapOrMerge(1, 0);      // 같은 아이템 합치기: 0번 칸은 다시 ×20, 1번 칸은 ×2
bag.totalOf('arrow');       // 22
```

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `size` | `8` | 고정 칸 수예요(양의 정수). |
| `defaultMaxStack` | `99` | 칸당 기본 최대 겹침 수예요(양의 정수). |
| `stackLimits` | `{}` | 아이템별 최대 겹침 수예요. 예: `{ arrow: 20, potion: 3 }`. |
| `slots` / `initial` | 비어 있음 | 만들 때 바로 복원할 칸 배열이나 스냅샷 `{ slots }`이에요. 한도가 줄면 빈 칸으로 재배치하며, 손상된 데이터면 `TypeError`를 던져요. |
| `onOverflow` | 없음 | 생성자 불러오기에서 넘친 아이템을 받는 콜백 `(items) => void`이에요. 생략했는데 용량을 넘기면 `RangeError`(`err.overflow` 포함)를 던져요. |

| 멤버 | 설명 |
|---|---|
| `add(itemId, qty?, { partial? })` | 덜 찬 칸을 먼저 채운 뒤 빈 칸을 써요. 기본은 자리가 모자라면 `bag_full`을 돌려주고 바꾸지 않으며, `{ partial: true }`를 넘기면 들어가는 만큼만 채우고 `overflow`를 돌려줘요. |
| `remove(itemId, qty?)` | 여러 칸에서 차례로 빼요(뒤쪽 칸 우선). 모자라면 `insufficient_qty`를 돌려주고 바꾸지 않아요. |
| `takeAt(index, qty?)`, `discardAt(index, qty?)`, `clear()` | 특정 칸에서 꺼내거나 버리고(`discardAt(index)`는 수량을 비우면 그 칸을 비워요), `clear()`로 가방 전체를 비워요. |
| `swap(from, to)`, `merge(from, to)`, `swapOrMerge(from, to)` | 두 칸을 맞바꾸거나 같은 아이템을 합치고, 상황에 맞춰 자동으로 처리해요. 두 칸이 같은 아이템이고 대상 칸이 가득 차 있으면 `stack_full`을 돌려주고 아무것도 바꾸지 않아요. |
| `getSlot(i)`, `getSlots()`, `totalOf(id)`, `usedSlots()`, `emptySlots()`, `isFull()`, `maxStackOf(id)`, `freeSpaceFor(id)`, `canAdd(id, qty?)`, `size` | 칸 내용, 총수량, 남은 수용량을 확인해요. |
| `toJSON()`, `fromJSON(snapshot)`, `onChange(fn)` | 아이템 유실 없이 JSON 스냅샷을 저장·복원해요. `fromJSON`은 칸 수나 겹침 한도가 줄었을 때 빈 칸으로 재배치하고 `{ ok: true, repacked, overflow, snapshot }`으로 넘친 몫을 돌려줘요. 손상된 저장은 기존 칸을 그대로 둔 채 `{ ok: false, reason: 'invalid_snapshot', errors, overflow: [], snapshot }`을 돌려줘요. |

그 밖에 `applySheetOps`, `createInventory`, `createSlotBag`, `createRelations`, `createQuestLedger`, `fillInputDraft`, `renderCrossingMeter`, `renderTimelineTrack`, `normalizeSegments` 함수와 `SHEET_OPS`, `SHEET_CSS_VARS`, `SHEET_TEXT` 상수를 내보내요. 색을 바꾸려면 바깥 요소에 `--hr-sheet-accent` 같은 변수를 지정하세요. 전체 목록은 `SHEET_CSS_VARS`에 있어요.

## 오류 처리

작업이 실패해도 대부분은 오류를 던지지 않고 `{ ok: false, reason }` 객체를 돌려줘요.

| `reason` | 원인과 해결 |
|---|---|
| `not_found` | 해당 아이템이나 임무가 없어요. `adjustStat` 함수를 직접 호출한 경우에는 능력치가 없을 때도 포함돼요. ID를 확인하세요. |
| `unknown_stat`, `unknown_character`, `unknown_axis` | `applyOps`에서 해당 능력치, 인물, 관계 종류를 찾지 못해요. ID를 확인하세요. |
| `insufficient_qty` | 수량이 모자라요. 아무것도 줄지 않았어요. |
| `not_consumable`, `not_equippable` | 아이템에 `consumable`이나 `slot` 설정이 없어요. |
| `stack_full`, `bag_full` | 겹칠 수 있는 한도나 가방 칸 수를 넘었어요. |
| `invalid_slot`, `empty_slot`, `same_slot`, `different_item`, `invalid_snapshot` | `createSlotBag`의 칸 번호가 범위를 벗어나거나 비어 있거나 같고, `merge`에서 다른 아이템을 지정했거나, `fromJSON`에 손상된 저장이 들어왔어요(기존 칸 유지). |
| `too_many_ops` | 한 번에 넘긴 변경이 너무 많아요. `maxOps` 값을 올리세요. |

`TypeError`가 발생하는 경우는 `createRpgSheetPanel needs a container`, `createRpgSheetPanel needs a sheet`, 잘못된 `createSlotBag`의 `size`·`defaultMaxStack`이나 손상된 생성자 `initial`, 그리고 `buildSheetToolSchema`의 이름이 규칙에 맞지 않을 때예요(생성자 `initial`이 용량을 넘기고 `onOverflow`가 없으면 `err.overflow`를 담은 `RangeError`를 던져요). `createInventory` 처음 데이터에서 `id` 값이 없거나 수량이 잘못된 항목은 알림 없이 건너뛰어요.

## 제한과 자주 묻는 질문

**어떻게 저장하나요?**
`sheet.getSnapshot()` 결과를 직접 저장해 두고, 페이지를 열 때 `loadSnapshot()`으로 되돌리세요. 대화 되돌리기에 맞추려면 `community/chat-state-sync`를 쓰세요.

**'사용' 버튼을 누르면 어떻게 되나요?**
수량이 바로 하나 줄고 초안이 입력돼요. 플레이어가 보내지 않아도 마찬가지예요. 원하지 않으면 `allowUse: false`로 설정하고 이야기 속에서 줄이세요.

**장비 효과가 능력치에 더해지나요?**
아니요. `inventory.getModifiers()`가 합계를 알려주고, 어떻게 적용할지는 직접 정하세요.

**AI가 새 아이템을 마음대로 추가할 수 있나요?**
네. `item.add`는 새 ID를 모두 받아들이고, 기존 ID를 쓰면 이름까지 바꿀 수 있어요. 막고 싶으면 `allowedOps`에 넣지 마세요.

**`band`와 `fuzzy`에서는 정말 숫자가 안 보이나요?**
화면, `getPublicSummary()`, `applyOps()`의 결과에는 정확한 값이 없어요. `getSnapshot()`에는 있으니 플레이어나 AI에게 보여주지 마세요. `fuzzRadius` 값이 너무 작으면 범위가 좁아져서 짐작할 수 있어요.
