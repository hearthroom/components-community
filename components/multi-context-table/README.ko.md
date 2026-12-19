# 멀티 AI 독립 기억

이 컴포넌트(`community/multi-context-table`)는 여러 AI 캐릭터를 한 테이블에 앉혀 차례대로 발언하고 행동하게 하면서, 각자 알아야 할 사실만 따로 기억하게 해 줘요. 늑대인간·마피아의 밤 대화, 경매의 숨긴 입찰가, 협상의 이면 조건, 궁중 암투의 속내처럼 비밀이 섞이면 안 되는 카드에서도 다른 좌석의 정보를 엿보지 못하며, 게임이 끝난 뒤에는 각 AI의 속마음과 기억을 좌석별로 복기할 수 있어요.

내부적으로는 각 AI 좌석이 따로 선언한 context(`history: "append"`)와 판마다 분리된 `instanceKey`를 쓰며, 자기 차례가 오면 채널 허용 목록에 맞는 새 이벤트만 받아요. 상태는 순수 JSON으로 유지되므로 `community/game-core` 상태에 그대로 저장하고 커맨드의 `apply(draft)` 안에서 바로 갱신할 수 있어요. 저장 복원과 리플레이를 지원하며, 화면 렌더링이나 외부 네트워크 요청은 하지 않아요.

**언제 쓰나요**: 두 명 이상의 AI 캐릭터가 각자 비밀이나 팀 전용 대화를 가진 채 차례로 판단하거나 종료 후 기억 복기가 필요한 카드에 잘 맞아요. `community/game-core`, `community/game-turn-ux`, `community/ai-player-roster`와 함께 쓸 수 있어요. 모든 정보가 공개된 카드나 공유 AI 컨텍스트 하나만 쓰는 카드에는 필요 없어요.

![community/multi-context-table로 공개 이벤트를 공유하면서 AI 좌석별 비밀 기억을 분리한 구조](media/cover.webp)

*`community/multi-context-table`로 공개 이벤트를 공유하면서 AI 좌석별 비밀 기억을 분리한 구조*

## 설치

```sh
hearthroom component add community/multi-context-table --dir my-game
hearthroom media manifest my-game
```

`community/game-core`도 함께 설치돼요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `table`)을 붙여 두세요.

## 최소 예제

```js
const {
  createTableState,
  attachTable,
  defineTableStep,
  deriveRunId,
  validateSeatTarget,
  assertAllStepsIsolated,
} = await import(url('table'));

const def = {
  id: 'werewolf-demo',
  saveVersion: 1,
  requires: ['contexts', 'cardTools', 'saves'],
  initial(seed) {
    const table = createTableState({
      runId: deriveRunId(seed, 1),
      seats: [
        { seatId: 'seat_1', isHuman: true, channels: ['public'], label: '나' },
        { seatId: 'seat_2', isHuman: false, contextId: 'ai_1', channels: ['public', 'private:seat_2'], label: '예언자' },
        { seatId: 'seat_5', isHuman: false, contextId: 'ai_4', channels: ['public', 'wolves', 'private:seat_5'], label: '늑대인간' },
      ],
    });
    return { round: 1, matchNo: 1, seed, table };
  },
  project(state) {
    return attachTable(state.table).publicView();
  },
  commands: {
    begin_turn: {
      description: 'Bind the acting AI seat before running its step',
      schema: { type: 'object', required: ['actor'], additionalProperties: false, properties: { actor: { type: 'string' } } },
      sources: ['system'],
      apply(draft, args) {
        attachTable(draft.table).beginSeatTurn(args.actor);
        return [{ type: 'turn:bound', actor: args.actor }];
      },
    },
    night_act: {
      description: 'Record the active AI seat night decision',
      schema: { type: 'object', required: ['target'], additionalProperties: false, properties: { target: { type: ['string', 'null'] }, privateNote: { type: 'string' } } },
      sources: ['model'],
      apply(draft, args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.requireActiveSeat();
        const allowed = t.getAliveSeats().map((s) => s.seatId);
        const checked = validateSeatTarget(args.target, allowed, {
          selfSeatId: actor,
          excludeSelf: true,
          rng: ctx.rng,
        });
        if (args.privateNote) {
          t.pushThought(actor, { round: draft.round, phase: 'night', text: args.privateNote, target: checked.target });
        }
        t.endSeatTurn({ advanceCursor: true });
        return [{ type: 'night:acted', seatId: actor }];
      },
    },
    night_fallback: {
      description: 'Fallback on failed AI turn without advancing the cursor',
      schema: { type: 'object', additionalProperties: false, properties: {} },
      sources: ['system'],
      apply(draft, _args, ctx) {
        const t = attachTable(draft.table);
        const actor = t.getActiveSeat();
        if (actor) {
          validateSeatTarget(null, t.getAliveSeats().map((s) => s.seatId), { selfSeatId: actor, excludeSelf: true, rng: ctx.rng });
        }
        t.endSeatTurn({ advanceCursor: false });
        return [{ type: 'night:fallback', seatId: actor }];
      },
    },
  },
  steps: {
    wolf_night: defineTableStep({
      context: 'ai_4',
      tool: 'night_act',
      purpose: 'wolf_night',
      extraVars: (state) => ({ round: state.round }),
      fallback: () => ({ name: 'night_fallback', args: {} }),
    }),
  },
};

assertAllStepsIsolated(def.steps);

// community/game-turn-ux로 턴 실행하기:
game.dispatch('begin_turn', { actor: 'seat_5' }, { source: 'system' });
const table = attachTable(game.state.table);
await turnUx.execute([table.buildTurnStep('seat_5', { step: 'wolf_night' })]);
```

## 입력 방식과 프롬프트 캐시

- **증분(기본, `input: 'delta'`)**: context는 `history: "append"`. 매번 그 자리가 아직 보지 못한 이벤트만 보내고, 자리별 기록은 플랫폼이 보관해요.
- **스냅숏(`input: 'snapshot'`)**: context는 `history: "none"`. 매번 그 자리가 이번 판에서 볼 수 있는 기록 전체를 보내요. 한 자리가 여러 도구(밤 행동, 발언, 투표)를 쓴다면 이쪽을 권해요. 플랫폼은 단계마다 그 단계의 도구만 보내기 때문에, 증분 기록은 도구가 바뀔 때마다 캐시가 이어지지 않아요.

- **카드 스트림(`input: 'channel'`, 1.4.0, `community/game-core` 1.3.0과 함께)**: 테이블이 대화의 카드 스트림에 이벤트를 기록하고, 각 AI 좌석의 기억은 플랫폼에 있어요. 저장에 판의 사본이 들어가지 않고, 테이블이 요약하거나 버리지도 않으며, 저장을 불러오면 모든 좌석이 그 시점으로 돌아가요. [카드 스트림](#카드-스트림)을 참고하세요.

스냅숏은 `brief`(판 내내 그대로: 역할, 인물 설정, 규칙), `chronicle`(볼 수 있는 이벤트, 뒤에만 추가), `now`(턴마다 바뀜: 할 일, 살아 있는 자리, 새 줄 수 `unseen`) 순서로 짜여요. 플랫폼은 보내기 전에 입력 키를 정렬하는데, 이 세 최상위 키는 이 순서대로 놓이고 작성자의 키는 그 안에 들어가서 앞으로 끼어들지 않아요. 같은 자리의 다음 요청은 이전 요청과 같은 앞부분으로 시작하고, 프롬프트 캐시를 지원하는 회선에서는 그 부분이 캐시 가격으로 과금돼요. 오래된 이벤트가 밀려날 때 기록의 첫 줄은 24건마다 한 번씩만 움직이고 `now.olderOmitted`로 표시돼요. 따로 설정할 건 없어요.

```js
steps[`speak_${ctx}`] = defineTableStep({
  context: ctx, tool: 'day_speak', purpose: 'An AI seat speaks', input: 'snapshot',
  brief: (s, _input, { seatId }) => ({ role: s.roles[seatId], persona: s.personas[seatId] }),
  now: (s) => ({ task: 'speak', day: s.day }),
});
```

## 카드 스트림

`createTableState({ runId, seats, channel: true })`로 테이블을 만들고 게임 정의에 `channel: tableChannel()`을 넣어요. AI를 호출하기 전마다 `game-core`가 스트림에 아직 없는 이벤트를 써 넣어요. 저장, 불러오기, 새 게임, 삭제 때는 각각 스트림을 고정하고, 복원하고, 비우고, 고정을 풀어요. 호스트에 스트림이 없으면(`sdk.capabilities().channels`가 false) 그 단계는 `withoutChannel`(기본 `'delta'`)로 돌아가요.

- AI 좌석마다 고유한 `contextId`가 필요해요(좌석당 선언 하나, `public`은 안 돼요). 불러오기와 새 게임을 거쳐도 같은 인스턴스를 유지해요. 스트림 테이블에는 AI 좌석을 최대 16개까지 둘 수 있어요.
- 기록 당시 모든 AI 좌석이 볼 수 있던 이벤트는 audience `["public"]`로, 그 밖의 이벤트는 볼 수 있던 AI 좌석의 context id로 나가요. 그래서 각 좌석의 선언은 `history: { from: "channel", select: { audience: ["public", "<its id>"] }, render: "{{text}}" }`에 `assembly: "platform"`이고, `fold`는 쓰지 않아요.
- 각 이벤트의 텍스트는 `row`(기본 `defaultChronicleRow`)가 만든 JSON 한 줄, 또는 `row`가 돌려주는 문자열이며 2,048바이트로 잘려요.
- `table.pushBrief(seatId, brief)`는 그 좌석의 역할과 페르소나를 비공개 이벤트 하나로 전달해요. brief는 지워지지 않아서 새 스트림에도 다시 전달돼요.
- `resetRun`은 다음 판을 시작하고 스트림도 함께 새로 시작해요. 불러오기에 대비해 예제처럼 정의에 `branch`를 넣으세요. 호스트에 스트림이 없어도 `rotate: !channels`로 좌석이 새 인스턴스로 옮겨 가요.
- 테이블 자체의 `events`는 화면과 규칙 판정(`publicView`, `getVotes`)을 위해 남고 기존처럼 `limits`를 따라요. 더 이상 좌석의 기억은 아니에요. 이벤트는 여전히 테이블을 거쳐 나가요. 다음 AI 호출 전에 밀려난 이벤트는 스트림에 닿지 않고, 텍스트는 `maxTextChars`(기본 240)에서 잘려요. AI 호출 사이의 한 라운드가 다 들어가도록 `limits`를 정하세요. 예를 들어 플레이어 발언이 500자라면 `{ maxTextChars: 600, maxStateBytes: 48000 }`처럼요.
- 플랫폼은 스트림 기록을 압축하지 않아요. 좌석의 기록이 `contextBudget`에 들어가지 않으면 과금 전에 거절돼요(`game-core`가 그 행에 `reason: 'context_full'`을 표시해요). `contextBudget`은 가장 긴 판에 맞춰 정하세요.
```js
const definition = {
  // ...
  initial: (seed) => ({ table: createTableState({ runId: deriveRunId(seed), seats, channel: true }) }),
  channel: tableChannel({ row: (e) => `D${e.round} ${e.phase} ${e.from}: ${e.text}` }),
  branch: (state, { execution, channels }) => {
    attachTable(state.table).branchRun(deriveRunId(execution), { rotate: !channels });
    return state;
  },
  steps: {
    speak_ai_1: defineTableStep({ seatId: 's3', context: 'ai_1', tool: 'day_speak', purpose: 'speak',
      input: 'channel', now: (s) => ({ task: 'speak', day: s.day }) }),
  },
};
```

## API

### 상태 생성 및 연결

| 함수 | 설명 |
|---|---|
| `createTableState({ runId, seats, limits?, channel? })` | `game-core`의 `initial(seed)`에 바로 넣을 수 있는 순수 JSON `TableState`를 만들어요. `channel: true`면 카드 스트림에 기록해요 |
| `attachTable(tableState)` | 기존 `TableState`나 커맨드 `apply(draft)` 초안에 직접 연결해 조작해요 |
| `createMultiContextTable(configOrState)` | 설정으로 새 인스턴스를 만들거나 기존 `TableState`에 연결해요 |
| `restoreMultiContextTable(snapshot)` | 저장된 `TableSnapshot`을 복사·검증(좌석·커서·개인 채널 권한 확인)해 새 테이블 핸들로 복원해요 |

### 테이블 메서드

| 멤버 | 설명 |
|---|---|
| `pushEvent(event)` | 이벤트(`round`, `phase`, `channel`, `speaker`, `text`, 선택 `kind`, `target`, `visibleTo`, `action`)를 기록하고 기록 시점에 볼 수 있는 좌석을 고정해요 |
| `pushBrief(seatId, brief)` | 스트림 테이블: 좌석의 비공개 brief(객체 또는 문자열, 최대 2,048바이트)이며 지워지지 않아요 |
| `channelOutbox(afterSeq, { row?, at? })` | 스트림 테이블: 테이블 seq가 `afterSeq` 뒤인 이벤트를 `sdk.channel.append` 이벤트로 돌려주고 `seqs`, `ids`, `through`, `tail`을 붙여요. `stale`은 테이블이 `at`이 가리키는 줄을 더 이상 갖고 있지 않다는 뜻이에요(다른 판이거나 상태가 바뀐 경우). `game-core`가 `tableChannel()`을 통해 호출해요 |
| `pushThought(seatId, { round, phase, text, target?, action? })` | `seatId` 본인만 볼 수 있는 밤의 메모를 `private:<seatId>`에 기록하며, 다른 좌석의 새 이벤트나 복기에는 들어가지 않아요 |
| `recordVote({ round, phase?, voter, target, text?, privateReason? })` | 공개 투표(`voter -> target`, 기권은 `null`, 대상 생존 여부는 먼저 `validateSeatTarget`으로 확인)를 기록하고 투표자 본인만 볼 수 있는 이유도 함께 남길 수 있어요 |
| `getVotes(round?)` | 지정 라운드(생략 시 전체)의 공개 투표 목록 `[{ seq, round, phase, voter, target, text }]`을 반환해요 |
| `getVisibleDelta(seatId)` | 마지막 커서 이후 `seatId`에 보이는 새 이벤트만 반환해요(탈락 좌석은 빈 배열을 반환해요) |
| `recordTurnCursor(seatId, lastSeenSeq, { source })` | `seatId`가 실제로 볼 수 있는 범위 안에서만 읽음 커서를 단조 증가로 갱신해요(`source`는 필수이고 `'model'`일 때만 옮겨요) |
| `beginSeatTurn(seatId)`, `getActiveSeat()`, `requireActiveSeat()`, `endSeatTurn({ advanceCursor? })`, `advanceCursor(seatId)` | 현재 행동 중인 AI 좌석을 상태에 고정해 다른 좌석 사칭을 막고, 모델이 확정했을 때만 커서를 옮겨요(대체 실행에서는 `advanceCursor: false`를 써요). 차례 중 스스로 탈락했거나 미고정 대체 실행일 때도 `endSeatTurn`은 오류 없이 조용히 마무리해요 |
| `buildVars(seatId, extra?)` | `seatId`, `runId`, `instanceKey`, `alive`, `aliveSeats`, `cursor`, `lastSeenSeq`, `evictedThroughSeq`, `deltaTruncated`, `delta`와 카드가 넘긴 `extra`로 순수 JSON `vars`를 만들며, 작성자 비밀 키와 위험한 프로토타입 키를 거부해요 |
| `buildSeatInput(seatId, { brief?, now?, row?, chronicleStep? })` | 스냅숏 입력 `{ brief, chronicle, now }`을 만들어요. `chronicle`은 그 자리가 볼 수 있는 이벤트(탈락한 자리는 탈락 시점까지, `row`로 줄마다 항목 지정), `now`에는 `alive`, `aliveSeats`, `unseen`이 붙어요. 작성자 비공개 키는 여기서도 거부해요 |
| `buildTurnStep(seatId, { step, input?, actorLabel? })` | `community/game-turn-ux`와 `game.turn.run`에 맞는 `{ step, input?, instance, actorLabel }`을 만들어요(인간·탈락 좌석은 오류를 내요) |
| `getPrivateTranscript(seatId, opts?)` | 게임 종료 후 기억 복기용으로 `seatId`가 본 이벤트를 시간순으로 반환해요(탈락 좌석은 탈락 시점까지이며 `opts`는 `privateOnly`, `kinds`, `round`, `phase`를 지원해요) |
| `publicView()` | 공개 이벤트, 공개 투표, 좌석 생존 상태만 담은 읽기 전용 뷰를 돌려줘 UI와 `game-core`의 `project(state)`에 안전하게 쓸 수 있어요 |
| `eliminateSeat(seatId)` | 좌석을 탈락 처리해 이후 이벤트 수신과 턴 실행을 막고, 탈락 전까지의 복기 기록은 남겨 둬요 |
| `setSeatChannels(seatId, channels)` | 이후 이벤트에 적용할 채널 허용 목록을 갱신해요(이전 이벤트는 소급 공개되지 않아요) |
| `resetRun(newRunId, newSeats?)` | 새 `runId`로 새 판을 시작하며 이벤트·커서를 비우고 모든 AI 좌석의 `instanceKey`를 새로 바꿔요(스트림 테이블은 인스턴스를 유지해요) |
| `branchRun(newRunId, { rotate? })` | 저장을 불러온 뒤 새 `runId`로 같은 판을 이어 갑니다. 이벤트는 유지하고 AI 좌석마다 새 `instanceKey`를 주고 커서를 처음으로 돌려, 좌석이 볼 수 있는 이벤트를 다시 받고 불러오기로 대체된 턴은 이어받지 않습니다. game-core의 `definition.branch`에서 호출하세요. 스트림 테이블은 새 `runId`만 받아들이고(좌석은 스트림을 따라요) `rotate: true`일 때만 바꿔요. game-core의 `branch`에서는 `rotate: !channels`를 넘기세요 |
| `snapshot()`, `restore(snapshot)` | 순수 JSON 스냅샷을 내보내거나 복원해요 |
| `getSeat(seatId)`, `getSeats()`, `getAliveSeats()`, `getInstanceKey(seatId)`, `getCursor(seatId)`, `getRunId()`, `getEvictedThroughSeq()`, `validateSeatTarget(...)` | 읽기 전용 상태를 조회하고 현재 생존 좌석 기준으로 대상을 검증해요 |

### 독립 헬퍼

| 내보내기 | 설명 |
|---|---|
| `tableChannel({ selectTable?, row? })` | 스트림 테이블용 `game-core` `definition.channel`이에요 |
| `defineTableStep(options)` | `input: 'snapshot'`이면 `brief`와 `now`를 넘기고 `vars`는 `buildSeatInput`이 만들어요. `input: 'channel'`이면 `vars`는 `now`에 `seatId`, `alive`, `aliveSeats`를 더한 값이고, 호스트에 스트림이 없으면 `withoutChannel`을 써요. `channel: 'context'`와 `replay: 'none'`을 고정한 `game-core` `StepDef`를 만들어요(단일 단계에서 `seatId`를 생략하면 `activeSeat`를 쓰고, 여러 단계 `game.turn.plan([stepA, stepB])`에서는 단계마다 `seatId`를 명시해요. `fallback`은 미고정 상태에서도 오류를 내지 않고 대체해요) |
| `deriveRunId(seed, matchNo?)` | `seed`와 판 번호로 결정론적 `runId`를 만들어 새 판이 겹치지 않게 해요 |
| `redactTableState(tableState)` | `attachTable(tableState).publicView()`를 바로 호출해요 |
| `validateSeatTarget(target, allowedSeatIds, options?)` | 생존·자기 제외·허용 목록을 확인하고, 잘못된 대상이나 시간 초과 시 `ctx.rng`(또는 기권·첫 항목)으로 유효한 대상을 골라 줘요 |
| `seatsFromRoster(rosterState, { runId?, channelsForSeat? })` | `community/ai-player-roster`의 `getState()`를 `TableSeatConfig[]`로 바꿔요(빈 좌석은 건너뛰고 `promptVars`는 복사하지 않아요) |
| `assertContextConfig(contextDecl, stepDef?)`, `assertAllStepsIsolated(steps)` | 테스트에서 `history`(증분 단계는 `'append'`, 스냅숏 단계는 `'none'`, 스트림 단계는 `public`과 해당 좌석을 고르는 선언)와 `def.steps` 전체의 `replay: 'none'` 설정을 검사해요 |
| `makeInstanceKey(runId, seatId)`, `channelInstanceKey(contextId)`, `DEFAULT_LIMITS`, `FORBIDDEN_VAR_KEYS`, `TABLE_STATE_VERSION`, `CHANNEL_PUBLIC_TAG`, `CHANNEL_TEXT_MAX_BYTES`, `CHANNEL_APPEND_MAX` | 충돌 없는 서버 호환 `instanceKey` 생성 함수(`^[A-Za-z0-9_-]{1,64}$`)와 상수예요 |

### 상태 크기 기준

`community/game-core`의 64 KiB 저장 공간 안에 안정적으로 들어가도록 `TableState`는 기본 개수·바이트 제한을 적용해요. `createTableState`의 `limits`로 조정할 수 있어요.

| 항목 | 기본값 | 동작 |
|---|---|---|
| `maxEvents` | `120` | 초과하면 가장 오래된 이벤트부터 순서대로 지우고 `evictedThroughSeq`를 갱신해요(`seq`는 계속 증가시켜요) |
| `maxStateBytes` | `32768` | `TableState`의 UTF-8 JSON 바이트 크기를 제한해 초과하면 오래된 이벤트부터 지우고 `buildVars`에 `deltaTruncated`를 표시해요 |
| `maxTextChars` | `240` | 이모지 등 서로게이트 페어를 깨지 않고 잘라 끝에 `…`를 붙여요 |
| `maxThoughtChars` | `160` | 밤의 메모 텍스트를 안전하게 잘라 끝에 `…`를 붙여요 |
| `maxMetaBytes` | `512` | 바이트 기준을 넘는 `action.meta` 기록을 거부해요(`phase`·`kind`·`action.kind` 48자, `seat.label` 64자 제한, null이 아닌 `target`은 알려진 `seatId`만 허용해요) |

## 자주 묻는 질문

**진행 중에 채널 권한을 넓히면 이전 비밀 메시지도 보이나요?**
아니요. `pushEvent`를 기록할 때 볼 수 있는 좌석 목록이 고정되므로 `setSeatChannels`는 그 이후 새 이벤트에만 적용돼요.

**종료 후 기억 복기나 리플레이에서 비밀 역할, 밤의 메모, Lorebook, 카드 프롬프트가 노출될 수 있나요?**
비밀 정보를 테이블 안에만 두면 노출되지 않아요. UI와 `project(state)`에는 `publicView()`만 넘기고, 비밀 대상이나 메모를 공개 커맨드 이벤트나 공개 상태에 넣지 않으며, 모든 스텝을 `replay: 'none'`으로 유지하세요(`assertAllStepsIsolated`로 검사할 수 있어요). `buildVars`도 작성자 비밀 키를 거부해요(전체 목록은 `FORBIDDEN_VAR_KEYS` 참고).

**새 판을 시작하거나 저장을 되돌릴 때 이전 AI 기억이 섞이지 않게 하려면 어떻게 하나요?**
매 판 `deriveRunId(seed, matchNo)`로 `runId`를 만들고 새 판에서 `resetRun(nextRunId)`를 호출하면 모든 AI 좌석에 겹치지 않는 새 `instanceKey`가 붙어요. `community/game-core`는 저장 되돌리기 시 `history: "append"` 기록을 자르지 않으므로, 되돌리기를 지원하는 카드는 각 AI 좌석에 `sdk.context.truncate`를 호출하거나 `resetRun`으로 새 `runId`를 써야 해요(선언 하나당 최대 64개 인스턴스까지 쓸 수 있어요).

**AI 좌석에 `history: "append"`를 쓰면 가입 포인트만 있는 신규 플레이어도 잔액 확인에서 막히나요?**
막히지 않아요. 좌석의 첫 호출과 기록이 기억 정리 기준에 도달하기 전 턴에서는 플랫폼이 해당 요청 자체의 비용만 확인하고 기억 정리 여유분을 덧붙이지 않아요. 기록이 정리 기준에 가까워졌을 때만 모델 전체 창이 아니라 해당 좌석이 선언한 `contextBudget`과 현재 기록 길이에 맞춘 정리 비용을 포함하며, 최종 정산은 언제나 실제 사용량 기준으로 처리해요. 짧은 테이블 게임이라면 좌석별 `contextBudget`을 기본값 `64000` 대신 실제 분량에 맞춰(예: `12000`–`16000`) 설정해 두면 정리 턴의 잔액 부담도 가볍게 유지할 수 있어요.
