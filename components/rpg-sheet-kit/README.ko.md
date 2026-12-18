# RPG 가방·관계·임무 시트

이 컴포넌트(`community/rpg-sheet-kit`)는 텍스트 어드벤처, TRPG, 하이브리드 게임 카드에 바로 붙일 수 있는 캐릭터 시트를 제공해요. 수량 중첩·소모품·장비 보정이 지원되는 가방, 정확한 수치뿐 아니라 스포일러를 가리는 구간(`band`)과 모호 범위(`fuzzy`)를 지원하는 다축 인물 관계 게이지, 단계 체크리스트·카운트다운·가로 일정표가 있는 임무 장부를 함께 쓸 수 있어요.

가방의 물건이나 진행 중인 임무를 누르면 편집 가능한 행동 초안이 채팅 입력창(`sdk.input`)에 채워지고 포커스가 맞춰지며, 메시지를 자동으로 보내지 않아요. AI 응답에서 아이템 획득이나 호감도 변화가 나오면 `buildSheetToolSchema`와 `sheet.applyOps`로 모델이 변경을 제안하고 코드가 검증해 기록해요. 없는 아이템 소비나 알 수 없는 ID는 코드가 바로 걸러 내며, 순수 데이터 코어는 DOM·외부 의존성이 없고 AI 호출도 하지 않아요.

**언제 쓰나요**: 소지품, 장비 보정, 인물 호감도, 기한 있는 임무를 채팅 말풍선만으로 관리하면 계산이 어긋나기 쉬운 텍스트 어드벤처, 추리, TRPG 카드에 잘 맞아요. 대화 되감기·분기 동기화는 `community/chat-state-sync`가 맡고, 이 키트는 `applyOps`와 `buildSheetToolSchema`까지 담당해요. 추적할 소지품이나 관계·임무가 없는 카드에는 필요 없어요.

![community/rpg-sheet-kit으로 표시한 캐릭터 능력치, 가방 장비, 3탭 장부 패널](media/preview.webp)

*`community/rpg-sheet-kit`으로 표시한 캐릭터 능력치, 가방 장비, 3탭 장부 패널*

## 설치

```sh
hearthroom component add community/rpg-sheet-kit --dir my-card
hearthroom media manifest my-card
```

둘째 줄을 실행한 뒤 에셋 목록에서 `dist/index.mjs`에 짧은 키 이름(예: `rpg-sheet-kit`)을 지정해요.

## 최소 예제

```js
const { createRpgSheet, createRpgSheetPanel } = await import(url('rpg-sheet-kit'));

const sheet = createRpgSheet({
  stats: [
    { id: 'hp', label: '체력', value: 18, min: 0, max: 20, tone: 'positive' },
    { id: 'san', label: '이성', value: 64, min: 0, max: 99, tone: 'warn' },
  ],
  inventory: {
    items: [
      { id: 'copper-key', name: '구리 열쇠', qty: 1, category: '단서', actionDraft: '{name}로 지하실 자물쇠를 열어 본다.' },
      { id: 'tonic', name: '진정제', qty: 2, category: '소모품', consumable: true, actionDraft: '{name}를 마신다.' },
      { id: 'coat', name: '두꺼운 코트', qty: 1, category: '장비', slot: 'armor', modifiers: { def: 2 } },
    ],
  },
  relations: {
    axes: [
      {
        id: 'trust',
        label: '신뢰',
        min: 0,
        max: 100,
        display: 'band',
        bands: [
          { min: 0, max: 39, label: '경계', tone: 'danger' },
          { min: 40, max: 69, label: '관망', tone: 'mid' },
          { min: 70, max: 100, label: '신뢰', tone: 'high' },
        ],
      },
      { id: 'favor', label: '추측 호감', min: 0, max: 100, display: 'fuzzy', fuzzRadius: 10 },
    ],
    characters: [
      { id: 'lin', name: '린 사장', role: '골동품점 주인', values: { trust: 58, favor: 63 } },
    ],
    meters: [
      {
        id: 'tension',
        title: '분위기 균형',
        segments: [
          { label: '평온', value: 45, tone: 'positive' },
          { label: '소문', value: 35, tone: 'warn' },
          { label: '이변', value: 20, tone: 'danger' },
        ],
      },
    ],
  },
  quests: {
    timeline: {
      title: '빗속 조사 일정',
      currentIndex: 1,
      nodes: [{ label: '입장' }, { label: '수색' }, { label: '대면' }, { label: '새벽' }],
    },
    quests: [
      {
        id: 'cellar',
        title: '지하실 조사하기',
        priority: 'main',
        steps: [
          { id: 's1', label: '구리 열쇠 찾기', status: 'past' },
          { id: 's2', label: '지하실 문 열기', status: 'now' },
        ],
        countdown: { remaining: 3, total: 5, unit: '턴', onExpire: 'fail' },
      },
    ],
  },
}, { locale: sdk?.user?.get?.()?.locale });

const panel = createRpgSheetPanel({
  container: sheetHost,
  sheet,
  sdk,
  slotLabels: { armor: '방어구', weapon: '무기' },
});
```

### AI 응답에서 장부 갱신하기

제작·빌드 시 `buildSheetToolSchema(sheet)` 결과를 정적 JSON으로 `card.json`의 `tools[]`에 넣어요(기본 이름 `update_rpg_sheet`). 실행 시에는 AI 발화만 받고 `msg.serverId ?? msg.id`로 재생 중복을 막은 뒤 `toolCall.args.ops`(도구 미지원 모델은 `parseSheetOpsBlock`)를 `sheet.applyOps`에 넘겨요.

```js
const { buildSheetToolSchema, parseSheetOpsBlock } = await import(url('rpg-sheet-kit'));

// 제작·빌드 단계: toolDecl을 정적 JSON으로 card.json -> tools[]에 등록
const toolDecl = buildSheetToolSchema(sheet, { maxOps: 16 });
const TOOL_NAME = 'update_rpg_sheet';

// 1) 채팅 카드 실행 시: role === 'ai' 확인 및 재생 중복 방지
const appliedTurns = new Set();
sdk.on('message:done', (msg) => {
  if (msg?.role && msg.role !== 'ai') return;
  const turnKey = msg?.serverId ?? msg?.id;
  if (turnKey && appliedTurns.has(turnKey)) return;
  let ops = null;
  if (msg?.toolCall?.name === TOOL_NAME && msg.toolCall.valid) {
    ops = msg.toolCall.args?.ops;
  } else if (typeof msg?.content === 'string') {
    const parsed = parseSheetOpsBlock(msg.content); // ```rpg-ops { "ops": [...] } ```
    if (parsed.ok) ops = parsed.ops;
  }
  if (!ops) return;
  if (turnKey) appliedTurns.add(turnKey);
  const { applied, rejected } = sheet.applyOps(ops, { maxStatDelta: 20, maxRelationDelta: 15 });
  // 유효한 변경만 applied에 반영되고, 없는 아이템 소비나 알 수 없는 ID는 rejected로 걸러져요.
});

// 2) official/game-core: commands[TOOL_NAME].apply(draft, args) 안에서 적용
// commands: {
//   [TOOL_NAME]: {
//     apply(draft, args) {
//       const s = createRpgSheet(draft.sheet);
//       const res = s.applyOps(args?.ops, { maxStatDelta: 20, maxRelationDelta: 15 });
//       draft.sheet = s.getSnapshot();
//       return [{ type: 'sheet:updated', applied: res.applied.length, rejected: res.rejected.length }];
//     },
//   },
// }

// 3) 되감기·분기 동기화: community/chat-state-sync와 동일한 op 이름 공유
// const adapter = createRpgSheetAdapter(sheet, { field: 'sheet' });
// sync.applyOps(ops, { idempotencyKey: String(turnKey) });
```

## API

### 순수 데이터 코어 (DOM 의존성 없음)

| 내보내기 | 설명 |
|---|---|
| `createRpgSheet(initial?, options?)` | `stats`, `inventory`, `relations`, `quests`를 하나로 묶어요. `applyOps(ops, opts?)`, `getSnapshot()`/`loadSnapshot(snap)`, `getPublicSummary()`, `setStat()`/`adjustStat()`, `onChange(fn)`을 제공해요. |
| `applySheetOps(sheet, ops, options?)` | AI가 제안한 변경 목록(`item.*`, `stat.*`, `relation.*`, `quest.*`, `timeline.advance`)을 검증해 적용하고 `{ ok, applied, rejected, publicSummary }`를 반환해요. |
| `buildSheetToolSchema(sheet, options?)` | 시트의 공개 ID로 Hearthroom 카드 도구 선언(`{ name, description, schema }`)을 만들어요. 숨겨진 `band`/`fuzzy` 수치는 넣지 않아요. |
| `parseSheetOpsBlock(text, tag?)` | 강제 도구를 쓰지 않는 모델용 폴백으로 본문 안의 ```` ```rpg-ops ```` 블록을 꺼내 `{ ok, ops, cleanText }`를 반환해요. |
| `createInventory(initial?, options?)` | 가방과 장비 관리: `add`, `remove`, `consume`, `setQty`, `equip`, `unequip`, `isEquipped`, `getEquipped`, `getModifiers`, `formatActionDraft`, `get`, `list`, `count`, `totalQty`, `toJSON`/`fromJSON`, `onChange`. |
| `createRelations(initial?, options?)` | 다축 인물 관계: `defineAxis`, `setCharacter`, `removeCharacter`, `setValue`, `adjust`(구간 전환 감지 포함), `getExactValue`, `getPublicView`, `listPublicViews`, `setMeters`/`getMeters`, `toJSON`/`toPublicJSON`/`fromJSON`, `onChange`. |
| `createQuestLedger(initial?, options?)` | 임무와 일정표: `addQuest`, `updateQuest`, `removeQuest`, `advanceStep`, `setStepStatus`, `completeQuest`, `failQuest`, `tickCountdown`, `formatActionDraft`, `setTimeline`, `advanceTimeline`, `getTimeline`, `getQuest`, `listQuests`, `toJSON`/`fromJSON`, `onChange`. |
| `normalizeSegments(segments)`, `SHEET_OPS` | 여러 구간 값을 합계 100% 비율로 정규화하고, 지원하는 op 목록을 제공해요. |
| `fillInputDraft(sdk, text, options?)` | `sdk.input`에 행동 초안을 넣고 포커스해요(자동 전송 안 함). 입력기 조합 중 오류도 안전하게 처리해요. |

### UI 패널과 단독 위젯

| 내보내기 | 설명 |
|---|---|
| `createRpgSheetPanel(options)` | 가방·관계·임무 3탭 반응형 패널을 그려요(`slotLabels` 지원). `{ root, render, setTab, getTab, setFeedback, destroy }`를 반환해요. |
| `renderCrossingMeter(doc, meter)` | 가로 다구간 비율 막대를 단독으로 그려요. |
| `renderTimelineTrack(doc, timeline)` | `past`/`now`/`future` 가로 일정표를 단독으로 그려요. |
| `SHEET_CSS_VARS`, `SHEET_TEXT`, `sheetLocale`, `formatCopy` | 테마 변수 목록과 5개 언어 텍스트 도우미예요. |

### 테마 커스텀

카드 루트나 상위 요소에 `--hr-sheet-*` 변수를 지정해 색을 바꿀 수 있어요. 비워 둔 변수는 `--chat-*` 라이트·다크 테마를 자동으로 따라가요.

```css
.my-sheet {
  --hr-sheet-bg: #121722;
  --hr-sheet-surface: #1b2232;
  --hr-sheet-fg: #f3f0e6;
  --hr-sheet-muted: #98a4bc;
  --hr-sheet-border: #2c3852;
  --hr-sheet-accent: #f0a848;
  --hr-sheet-positive: #34b37e;
  --hr-sheet-warn: #e5a03b;
  --hr-sheet-danger: #e5484d;
  --hr-sheet-radius: 10px;
}
```

## 자주 묻는 질문

**물건을 눌러도 바로 전송되지 않는 이유는 무엇인가요?**
플레이어가 대사나 세부 행동을 덧붙인 뒤 보낼 수 있게 입력창에 초안만 채우고 포커스를 맞춰요.

**`band`와 `fuzzy` 모드는 내부 수치를 어떻게 숨기나요?**
`band`는 구간 이름과 단계 칸 수만 DOM, `getPublicSummary()`, `applyOps()` 결과에 내보내요. `fuzzy`는 같은 양자화 버킷 안의 인접 점수를 똑같은 추정 범위·구간 라벨·톤·막대 위치로 묶어 화면에서 정확한 정수를 역추산할 수 없어요.

**`community/chat-state-sync`와는 역할을 어떻게 나누나요?**
이 컴포넌트는 장부 상태 유지와 AI 제안 검증(`buildSheetToolSchema`, `sheet.applyOps`, `getSnapshot()`/`loadSnapshot()`)을 맡아요. 메시지별 스냅샷 저장과 대화 되감기·분기 시 자동 복원은 `community/chat-state-sync`가 담당해요.
