# AI마다 다른 기억

여러 AI를 한 테이블에 앉히고, 각자 자기가 보고 들은 것만 기억하게 해요. 일어난 일을 하나씩 기록하면서 누가 볼 수 있는지 표시하면, 어떤 AI의 차례가 됐을 때 지난번 이후에 자기가 볼 수 있는 새 내용만 받아요. 그러면 스파이가 알면 안 되는 일을 말하지 않고, 게임이 길어져도 매번 전체 기록을 다시 보낼 필요가 없어요.

누가 무엇을 아는지만 관리해요. 발언 순서와 승패는 게임 규칙에서 정하세요.

**언제 쓰나요**: 마피아 게임, 라이어 게임, 협상 테이블처럼 저마다 비밀이 있는 여러 명의 게임에 알맞아요. AI가 하나뿐이거나 모두가 같은 것을 본다면 필요 없어요.

![같은 테이블의 두 AI가 서로 다른 기록을 보고, 비밀은 AI 1만 알아요](media/cover.webp)

*같은 테이블의 두 AI가 서로 다른 기록을 보고, 비밀은 AI 1만 알아요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/multi-context-table --dir my-game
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
hearthroom component add community/multi-context-table --dir my-game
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

이 예제에는 AI가 둘이라서 파일을 몇 개 더 준비해야 해요.

`my-game/contexts/ai-1.json` 파일을 만드세요. 그리고 `ai-2.json`이라는 이름으로 복사한 뒤, 안의 `ai-1` 값을 `ai-2`로, `AI 1` 값을 `AI 2`로 바꾸세요. AI마다 자기 파일이 있어야 하고, `history` 값이 `append`여야 자기의 이전 턴을 기억해요.

```json
{ "id": "ai-1", "name": "AI 1", "preset": "contexts/table.preset.json", "history": "append", "assembly": "platform", "playerLore": "deny", "playerPersona": "omit", "tools": ["speak"] }
```

`my-game/contexts/table.preset.json` 파일을 만드세요. 두 AI가 이 지시를 함께 써요.

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "You are one player at a table. The input is JSON: delta lists what you have heard since your last turn. Answer in character by calling speak once, with one or two sentences in the language of the other players." },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [{ "identifier": "main", "enabled": true }, { "identifier": "chatHistory", "enabled": true }, { "identifier": "input", "enabled": true }] }]
  },
  "selection": { "profileId": 0 }
}
```

아래 도구를 `my-game/card.json`의 `tools` 배열에서 원래 있던 `collect` 뒤에 추가하세요.

```json
{
  "name": "speak",
  "description": "Say one or two sentences to the table.",
  "schema": {
    "type": "object",
    "additionalProperties": false,
    "required": [
      "text"
    ],
    "properties": {
      "text": {
        "type": "string",
        "maxLength": 200
      }
    }
  }
}
```

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createTableState, attachTable, defineTableStep, deriveRunId } = await use('multi-context-table');

  const speak = {
    type: 'object', additionalProperties: false, required: ['text'],
    properties: { text: { type: 'string', maxLength: 200 } },
  };
  const seatStep = (seatId, context) => defineTableStep({ seatId, context, tool: 'speak', purpose: 'speak' });

  const game = createGame({
    id: 'table-demo',
    saveVersion: 1,
    initial(seed) {
      const state = {
        table: createTableState({
          runId: deriveRunId(seed, 1),
          seats: [
            { seatId: 's1', isHuman: true, label: '나', channels: ['public'] },
            { seatId: 's2', isHuman: false, contextId: 'ai-1', label: 'AI 1', channels: ['public', 'secret'] },
            { seatId: 's3', isHuman: false, contextId: 'ai-2', label: 'AI 2', channels: ['public'] },
          ],
        }),
      };
      attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'secret', speaker: 'system', text: '당신만 알고 있어요: 열쇠는 화분 밑에 있어요.' });
      return state;
    },
    commands: {
      say: {
        description: 'The player speaks to the whole table',
        sources: ['player'],
        schema: speak,
        apply(state, { text }) {
          attachTable(state.table).pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: 's1', text });
          return [{ type: 'table:said' }];
        },
      },
      turnOf: {
        description: 'Give the turn to one AI seat',
        sources: ['system'],
        schema: { type: 'object', additionalProperties: false, required: ['seat'], properties: { seat: { type: 'string' } } },
        apply(state, { seat }) {
          attachTable(state.table).beginSeatTurn(seat);
          return [{ type: 'table:turn' }];
        },
      },
      speak: {
        description: 'The AI seat whose turn it is speaks',
        sources: ['model'],
        schema: speak,
        apply(state, { text }) {
          const table = attachTable(state.table);
          table.pushEvent({ round: 1, phase: 'day', channel: 'public', speaker: table.requireActiveSeat(), text });
          table.endSeatTurn({ advanceCursor: true });
          return [{ type: 'table:said' }];
        },
      },
    },
    steps: { speak_s2: seatStep('s2', 'ai-1'), speak_s3: seatStep('s3', 'ai-2') },
  }, sdk, { assetManifest: manifest });

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<ul></ul><button data-seat="s2">AI 1</button> <button data-seat="s3">AI 2</button><h3>각자 들은 내용</h3><p id="s2"></p><p id="s3"></p>';
  const $ = (q) => root.querySelector(q);

  const draw = () => {
    const table = attachTable(game.state.table);
    $('ul').replaceChildren(...table.publicView().events.map((event) => {
      const line = document.createElement('li');
      line.textContent = `${event.speaker}: ${event.text}`;
      return line;
    }));
    for (const seat of ['s2', 's3']) {
      $('#' + seat).textContent = `${table.getSeat(seat).label}: ${table.getPrivateTranscript(seat).map((event) => event.text).join(' / ')}`;
    }
  };
  game.on('state:change', draw);

  for (const button of root.querySelectorAll('button')) {
    button.onclick = async () => {
      const { seat } = button.dataset;
      game.dispatch('turnOf', { seat }, { source: 'system' });
      await game.turn.run([attachTable(game.state.table).buildTurnStep(seat, { step: 'speak_' + seat })]);
    };
  }

  if (!(await game.save.restore())) {
    game.save.startNew();
    game.dispatch('say', { text: '다들 좋은 아침이에요. 어젯밤에 무슨 소리 들은 사람 있어요?' });
  }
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

**보이는 화면:** 맨 위에 모두가 볼 수 있는 발언이 있고, 그 아래에 버튼 두 개가 있어요. ‘AI 1’이나 ‘AI 2’ 버튼을 누르면 해당 AI가 발언해요. 아래 ‘각자 들은 내용’에서 AI 1의 기록에는 열쇠에 관한 비밀 한 문장이 더 있고, AI 2의 기록에는 없어요. 이 영역은 차이를 확인하라고 만든 것이니 실제 게임에서는 보여주지 마세요. 미리보기의 AI는 모의 AI라서 발언이 항상 ‘preview’로 나오고 포인트가 들지 않아요.

## API

### 만들기

| 함수 | 설명 |
|---|---|
| `createTableState({ runId, seats, limits })` | 테이블 하나의 데이터를 만들어 `game-core`의 시작 상태에 넣어요. 자리마다 `seatId`, `isHuman`, `label`, `channels` 값이 있고, AI 자리에는 `contextId` 값도 있어야 해요. |
| `attachTable(state.table)` | 이 테이블을 다루는 객체를 가져와요. 동작 안에서는 매번 다시 가져와야 해요. |
| `defineTableStep({ seatId, context, tool, purpose, … })` | 이 자리의 AI 단계를 만들어 `steps`에 넣어요. |
| `deriveRunId(seed, matchNo)` | 이번 판의 ID를 만들어요. 직접 고정해서 쓰지 마세요. 새 판이 이전 기억에 이어져요. |

### 기록과 발언

| 멤버 | 설명 |
|---|---|
| `pushEvent({ round, phase, channel, speaker, text })` | 일어난 일을 기록해요. 그 채널이 있는 자리에서 볼 수 있고, `visibleTo` 값으로 자리를 직접 지정할 수도 있어요. |
| `pushThought(seatId, { round, phase, text })` | 이 자리만 아는 생각을 기록해요. |
| `recordVote({ round, voter, target, privateReason })`, `getVotes(round)` | 공개 투표를 기록하고 읽어요. `target` 값이 `null`이면 기권이에요. |
| `beginSeatTurn(seatId)` | 이 AI 자리의 차례를 시작해요. |
| `requireActiveSeat()` | AI가 쓰는 동작 안에서 지금 누구 차례인지 가져와요. AI가 스스로 말한 자리는 믿지 마세요. |
| `endSeatTurn({ advanceCursor: true })` | 이번 차례를 마쳐요. 다음에는 더 새로운 내용만 줘요. 대체 결과를 쓸 때는 `false` 값을 넘기세요. |
| `buildTurnStep(seatId, { step, input })` | `game.turn.run`에 넘길 단계를 만들어요. |

### 읽기와 관리

| 멤버 | 설명 |
|---|---|
| `publicView()` | 공개 발언, 투표, 자리 상태만 있어요. 화면에는 이걸 쓰세요. |
| `getPrivateTranscript(seatId)` | 어떤 자리가 아는 전부예요. 게임이 끝난 뒤 돌아볼 때 써요. |
| `getSeats()`, `getAliveSeats()`, `validateSeatTarget(…)` | 자리를 읽고, AI가 고른 대상을 고를 수 있는지 확인해요. |
| `eliminateSeat(seatId)`, `setSeatChannels(seatId, channels)` | 탈락시키기, 이후에 보이는 채널 바꾸기예요. |
| `resetRun(runId)`, `branchRun(runId)` | 새 판 시작하기, 저장을 불러온 뒤 새 ID로 바꿔 이어 하기예요. |
| `snapshot()`, `restore(data)` | 내보내고 복원해요. `game-core` 상태에 넣었다면 직접 할 필요가 없어요. |

`community/ai-player-roster`와 함께 쓸 때는 `seatsFromRoster(roster)` 함수로 자리를 바로 만드세요.

`limits` 옵션으로 보관하는 양을 조절할 수 있어요: `maxEvents`(120), `maxStateBytes`(32768), `maxTextChars`(240), `maxThoughtChars`(160). 넘으면 가장 오래된 것부터 지우고, 너무 긴 글은 잘라요.

생중계 방식의 공유 기록(`tableChannel`, `pushBrief`, `channelOutbox`), 테스트용 검사 함수와 다른 옵션은 [개발 설명](https://github.com/hearthroom/components-community/blob/main/components/multi-context-table/AGENTS.md)(영어)에서 확인하세요.

## 오류 처리

사용법이 잘못되면 바로 오류가 발생해요. 동작 안에서 오류가 발생하면 그 동작은 적용되지 않아요.

| 메시지 | 원인과 해결 |
|---|---|
| `seats must list at least one seat` | 자리가 없어요. |
| `seat … needs boolean isHuman` | 모든 자리에 `isHuman: true` 또는 `false`를 적어야 해요. |
| `no active seat turn in progress — call beginSeatTurn(seatId)…` | `beginSeatTurn` 함수를 먼저 호출하지 않았어요. |
| `human seat "…" does not run an AI turn` | 사람 자리에서는 AI에게 발언을 시킬 수 없어요. |
| `eliminated seat "…" cannot begin an AI turn` | 이 자리는 이미 탈락했어요. |
| `StepDef must set replay: "none"…` | 단계는 `defineTableStep` 함수로 만드세요. |

**예전 카드를 업데이트할 때 `conflicting sources for game-core` 오류가 나면:** 1.5.1 이하 버전은 커뮤니티판 코어를 써서 지금의 코어와 함께 둘 수 없어요. 아래 세 줄을 순서대로 실행하면 돼요. 그전까지 카드는 바뀌지 않았고 그대로 쓸 수 있어요.

```sh
hearthroom component remove community/multi-context-table --dir my-game
hearthroom component remove community/game-core --dir my-game
hearthroom component add community/multi-context-table --dir my-game
```

## 제한과 자주 묻는 질문

**AI가 알면 안 되는 일을 말했어요.**
먼저 `getPrivateTranscript(seatId)` 함수로 AI가 실제로 무엇을 받았는지 확인하세요. 흔한 원인은 채널을 잘못 줬거나 공유 지시에 비밀을 쓴 거예요.

**AI마다 자기 파일이 있어야 하나요?**
네. `contexts/`에 하나씩 있어야 해요. 지시는 같은 preset을 함께 쓸 수 있어요.

**플레이어가 비밀을 볼 수 있나요?**
화면에서 `publicView()` 결과만 쓰면 보이지 않아요. 하지만 전체 상태는 플레이어의 브라우저에 있어서 기술을 아는 사람은 찾아낼 수 있어요. 보이면 게임을 망치는 내용은 넣지 마세요.

**게임이 아주 길어지면 AI가 앞부분을 잊나요?**
여기에는 최근 120건만 남지만, AI 자신의 대화 기록은 그대로 있어요. 중요한 일은 새로운 날에 다시 한 번 기록해도 돼요.
