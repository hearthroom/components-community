# 대화·규칙 상태 동기화

이 컴포넌트(`community/chat-state-sync`)는 채팅 흐름의 변수와 카드의 코드 규칙 장부를 동기화해 되감기·분기·재생성·대화 전환이 일어나도 수치가 어긋나지 않게 지켜 줘요. `variables.json`(카드의 채팅 변수 저장소, 일반 객체와 MVU 형식 모두 지원), `[status]` 블록(AI 응답 안의 구조화된 상태 텍스트), `sdk.state`에서 모델 관리 항목을 읽어 오는 한편, 체력·아이템·퀘스트 진행도 같은 결정적 규칙 값은 코드가 독점 관리해요. `revision` 고정 히스토리 페이지네이션, 단일 키 64 KiB 저장 한도 관리, 대화 전환 시 쓰기 비우기(drain)까지 알아서 처리해 줘요.

선언한 항목마다 소유자는 하나뿐이에요. `'code'` 항목은 스크립트(`applyOps` 또는 `applyCodePatch`)로만 바꿀 수 있고, `'model'` 항목은 채팅 흐름을 따라가요. AI 응답이 `'code'` 항목을 덮어쓰려 하면 자동으로 차단하고 알림을 보내 장부를 보호해요.

**언제 쓰나요**: AI 서사와 코드 규칙 장부(`community/rpg-sheet-kit` 등)를 같은 타임라인에서 함께 돌리는 텍스트 어드벤처·TRPG·하이브리드 카드에 잘 맞아요. 전체 화면 명령 기반 게임이라면 `official/game-core`를, 비주얼 노벨 페이지 북마크라면 `community/adv-kit`을 쓰세요. 채팅 텍스트와 `variables.json`만 쓰고 결정적 규칙 장부가 없는 카드라면 이 컴포넌트가 필요 없어요.

![community/chat-state-sync로 동작하는 이중 상태 동기화 데모 화면](media/demo-preview.webp)

*`community/chat-state-sync`로 동작하는 이중 상태 동기화 데모 화면*

## 설치

```sh
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

파일은 `assets/components/community/chat-state-sync@<버전>/` 아래에 놓여요. 에셋 매니페스트에서 `dist/index.mjs`에 `chat-state-sync` 같은 짧은 키 이름을 붙여 두면 나중에 컴포넌트를 올려도 코드를 고치지 않아도 돼요.

## 최소 예제

```js
const { createChatStateSync } = await import(url('chat-state-sync'));

const sync = createChatStateSync({
  sdk: window.sdk,
  schema: {
    hp: { owner: 'code', initial: 20, min: 0, max: 20, aliases: ['체력'] },
    clues: { owner: 'code', initial: () => [] },
    mood: { owner: 'model', initial: '평온', aliases: ['기분'] },
    location: { owner: 'model', initial: '로비', aliases: ['장소'] },
  },
  onViolation(v) {
    console.warn('권한 밖 수정 차단:', v.key, v.reason);
  },
});

sync.onChange((state, meta) => {
  renderHud(state, meta);
});

await sync.start();

// 코드 소유 항목을 원자적으로 수정. idempotencyKey를 넣으면 재마운트 중복 적용을 막아 줘요:
sync.applyOps([
  { op: 'add', path: 'hp', delta: -4 },
  { op: 'push', path: 'clues', value: 'copper-key', unique: true },
], { idempotencyKey: 'turn-drawer-trap' });
```

`url(key)`는 카드의 에셋 매니페스트에서 URL을 가져와요.

### `community/rpg-sheet-kit` 연동

```js
const { createRpgSheet, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));
const { createChatStateSync, createRpgSheetAdapter } = await import(url('chat-state-sync'));

const sheet = createRpgSheet(initialSheetData);
const sync = createChatStateSync({
  sdk: window.sdk,
  adapter: createRpgSheetAdapter(sheet, { field: 'sheet' }),
  schema: {
    sheet: { owner: 'code', initial: () => sheet.getSnapshot() },
    mood: { owner: 'model', initial: '평온', aliases: ['기분'] },
  },
});

await sync.start();

const parsed = parseSheetOpsBlock(aiReplyText);
sync.applyOps([
  ...parsed.ops,
  { op: 'item.consume', id: 'tonic', qty: 1 },
  { op: 'stat.adjust', id: 'san', delta: 6 },
  { op: 'quest.advanceStep', id: 'cellar' },
], { idempotencyKey: 'use-tonic-3' });

// 공개 항목과 스포일러 방지 요약만 가져오기(private: true 항목 자동 제외)
const publicSlice = sync.getPublicState();
```

## API

### `createChatStateSync(options)`

플랫폼 SDK와 항목 소유권 스키마에 연결된 타임라인 상태 동기화기를 만들어요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `sdk` | 예 | 게임 환경에서 제공하는 SDK 객체(`sdk.history`, `sdk.save`, 선택적으로 `sdk.state`) |
| `schema` | 예 | 항목별 소유권 정의 `{ owner: 'code' \| 'model', initial, aliases?, min?, max?, private?, syncToState?, validate? }` |
| `adapter` | 아니오 | `createRpgSheetAdapter(sheet, opts?)`로 만든 캐릭터 시트 어댑터 |
| `saveKey` | 아니오 | 체크포인트 저장 버킷의 `sdk.save` 키. 기본값은 `DEFAULT_SAVE_KEY` (`'chat_state_sync'`) |
| `maxBytes` | 아니오 | 저장 버킷 바이트 상한. 기본값은 `DEFAULT_MAX_BYTES` (`58000`) |
| `debounceMs` | 아니오 | 스냅샷 쓰기 디바운스 간격(밀리초) |
| `statusBlock` | 아니오 | `[status]` 블록 파서 설정. `false`면 응답 블록 파싱 비활성화 |
| `onViolation` | 아니오 | AI 응답이 `'code'` 항목을 고치려 하는 등 권한 위반이 차단될 때 호출되는 콜백 |

### 반환 객체 메서드

| 메서드 | 설명 |
|---|---|
| `start()` | `sdk.history.onChange`와 SDK 수명 주기 이벤트를 먼저 구독한 뒤 초기 동기화 실행 |
| `syncNow()` | `revision` 고정 히스토리 스냅샷을 읽어 코드·모델 상태를 다시 맞춤 |
| `getState()` | 코드 소유 항목과 모델 소유 항목을 합친 복사본 반환 |
| `getCodeState()`, `getModelState()` | `'code'` 또는 `'model'` 항목만 각각 반환 |
| `getPublicState()` | 스포일러 방지 공개 뷰 반환(`private: true` 제외, 시트 어댑터 사용 시 `sheet.getPublicSummary()` 반영) |
| `getMeta()` | 동기화 메타 정보(`status`, `transition`, `revision`, `anchorOrder`, `bucketBytes`, `violationsCount` 등) 반환 |
| `applyOps(ops, opts?)` | `set`·`add`/`delta`·`push`·`remove`·`merge`·`delete`·커스텀 `opHandlers`·`rpg-sheet-kit` 연산을 원자적으로 적용(`idempotencyKey`, `opOptions` 지원) |
| `applyCodePatch(patch, opts?)` | `'code'` 항목을 직접 패치. `'model'` 및 미선언 키 거부 |
| `ingestModelState(input)` | 일반/MVU 객체나 `[status]` 블록이 든 응답 문자열을 수동 반영 |
| `checkpoint()`, `flush()` | 현재 체크포인트 즉시 저장 또는 대기 중인 `sdk.save` 쓰기 완료 |
| `onChange(fn)` | 상태·전환 변경 구독, 해제 함수 반환 |
| `dispose()` | 리스너를 정리하고 현재 소유 토큰을 안전하게 종료 |

### 보조 내보내기

| 내보내기 | 설명 |
|---|---|
| `defineOwnership(schema)` | 단일 소유권·별칭·범위를 검증하고 비공개 카드 키(`FORBIDDEN_PRIVATE_KEYS`) 차단 |
| `createRpgSheetAdapter(sheet, { field?, opOptions? })` | `community/rpg-sheet-kit` 무의존 어댑터. `sheet.applyOps()`에 일괄 위임하고 실패 시 원자 롤백 및 되감기·분기·재생성 자동 복원 제공 |
| `applyStateOps(state, ownership, ops, opts?)` | 코드 소유 상태 연산의 순수 원자 평가기 |
| `readHistorySnapshot(history, opts?)` | `revision` 고정 페이지네이션, 커밋 경계 재검증, `HISTORY_STALE`/`HISTORY_LIMIT` 재시도 지원 히스토리 리더 |
| `createSnapshotStore(opts?)` | 단일 키·64 KiB 한도 내 LRU 축출 직렬화 스냅샷 저장소 |
| `parseStatusBlock(text, opts?)`, `extractVariablesData(raw, opts?)` | `[status]` 블록과 `variables.json`(`plain`/`mvu`) 파서 |

## 자주 묻는 질문

**AI가 `[status]` 블록이나 `variables.json`으로 `'code'` 항목을 덮어쓸 수 있나요?**
아니요. 모든 모델 입력 경로에서 화이트리스트 검증이 실행되어 권한 밖 항목은 무시되고 `onViolation`으로 보고되며 코드 장부는 바뀌지 않아요.

**`archive.fork()`로 분기할 때 부모 대화의 장부는 어떻게 이어받나요?**
스냅샷을 해시된 `(conversation, message, contentVersion)`과 본문 접두사 `chainHash` 두 가지로 색인해요. 새로 만든 분기에 아직 자체 스냅샷이 없으면 부모 접두사 체크포인트를 자동으로 이어받고, 오프닝만 같은 새 게임은 독립된 초기 상태로 시작해요.

**플레이어가 되감기나 마지막 AI 응답 재생성을 누르면 어떻게 되나요?**
되감기하면 해당 메시지 시점의 장부 스냅샷으로 복원하고 지나간 미래 체크포인트를 정리해요. 재생성하면 폐기된 응답의 연산을 직전 턴으로 깔끔히 되돌린 뒤 새 응답의 모델 항목을 반영해요.

**`sdk.save` 키와 용량은 얼마나 쓰나요?**
10개의 `sdk.save` 키 중 1개(기본 `chat_state_sync`)만 쓰고 전체 버킷을 `58000`바이트(64 KiB 플랫폼 상한 내)로 유지해요. 한도에 가까워지면 가장 오래 안 한 대화부터 정리하고 현재 활성 헤드는 지우지 않아요.

**카드의 비공개 설정을 읽거나 원본 대화 ID를 저장하나요?**
아니요. `definition`, `lorebook`, `worldbook`, `regex`, `systemPrompt`, `secretTruth` 같은 비공개 키는 모두 차단하고, 대화·메시지 ID는 저장 전에 전부 해시하며 AI 호출도 하지 않아요.

**왜 스크립트를 에셋 매니페스트로 불러오나요?**
매니페스트로 불러오면 에셋을 사이트 라이브러리에 올리든 GitHub에 올리든 같은 카드가 그대로 동작해요.
