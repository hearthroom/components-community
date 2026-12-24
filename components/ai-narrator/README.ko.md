# AI 실시간 해설

게임에 AI 해설을 붙여요. 어떤 사건을 이야기할지는 직접 정하고, 사건이 일어나면 컴포넌트가 AI에게 한마디를 부탁해 생성되는 대로 자막 바에 보여줘요. 끝날 때 전적 보고도 쓸 수 있어요. 간격과 판당 횟수에 상한이 있어서 포인트가 계속 빠져나가지 않아요.

말만 할 뿐, 게임 상태를 바꾸지 않고 다시 재생에도 영향을 주지 않아요.

**언제 쓰나요**: `official/game-core`로 만든 게임에 해설, 핀잔, 종료 전적 보고를 넣고 싶을 때 알맞아요. AI가 점수를 매기거나 정답을 판정하게 하려면 `community/ai-judge`를 쓰고, “AI가 생각 중” 표시가 필요하면 `community/game-turn-ux`를 쓰세요.

![ai-narrator로 게임 화면 아래에 AI 해설 자막을 보여주는 화면](media/cover.webp)

*ai-narrator로 게임 화면 아래에 AI 해설 자막을 보여주는 화면*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/ai-narrator --dir my-game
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
hearthroom component add community/ai-narrator --dir my-game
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

**해설을 맡을 AI를 설정하도록 파일 두 개를 더 추가하세요.**

`my-game/contexts/caster.json`:

```json
{ "id": "caster", "name": "해설", "preset": "contexts/caster.preset.json", "history": "none", "voice": "narrative", "stream": true }
```

`my-game/contexts/caster.preset.json`. 첫 번째 `content` 값이 AI에게 주는 지시예요.

```json
{
  "schemaVersion": "hearthroom.st-preset.v1",
  "st": {
    "prompts": [
      { "identifier": "main", "role": "system", "content": "당신은 격투 대회의 해설자예요. 방금 일어난 일을 한 문장으로 평해 주세요. 숫자를 지어내지 마세요." },
      { "identifier": "chatHistory", "marker": true },
      { "identifier": "input", "role": "user", "content": "{{lastUserMessage}}" }
    ],
    "prompt_order": [{ "character_id": 0, "order": [
      { "identifier": "main", "enabled": true },
      { "identifier": "chatHistory", "enabled": true },
      { "identifier": "input", "enabled": true }
    ] }]
  },
  "selection": { "profileId": 0 }
}
```

이 두 파일은 `community/context-kit` 컴포넌트로도 만들 수 있어요.

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { createAiNarrator, mountNarratorBar } = await use('ai-narrator');

  const game = createGame({
    id: 'narrator-demo',
    saveVersion: 1,
    initial: () => ({ bossHp: 100 }),
    commands: {
      strike: {
        description: 'Hit the boss',
        schema: { type: 'object', additionalProperties: false },
        validate: (state) => (state.bossHp > 0 ? null : 'The boss is down'),
        apply(state) {
          state.bossHp -= 25;
          return [{ type: state.bossHp > 0 ? 'boss:hit' : 'boss:down' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<button style="min-height:44px"></button><div></div>';
  const [button, slot] = root.children;

  let bar;
  const narrator = createAiNarrator({
    game,
    context: 'caster',
    project: (state) => ({ bossHp: state.bossHp }),
    scoreEvent: (event) => (event.type === 'boss:down' ? 100 : 70),
    localFallback: () => '멋진 일격이에요!',
    onLine: (line) => bar.setLine(line),
  });
  bar = mountNarratorBar({ container: slot, narrator, locale: sdk.user.get().locale });

  const render = () => { button.textContent = `공격 ${game.state.bossHp}`; };
  game.on('state:change', render);
  button.onclick = () => {
    if (game.dispatch('strike', {}).ok) game.save.checkpoint();
  };
  render();
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** “공격” 버튼 하나와 자막 바 하나가 보여요. 버튼을 누르면 체력이 줄고 자막에 해설 한마디가 나와요. 내 컴퓨터의 미리보기에서는 가짜 답변을 쓰고, 정식 카드에서만 AI를 호출해요.

## API

### `createAiNarrator(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `game` | 필수 | `createGame` 함수로 만든 게임이에요. |
| `context` | 필수 | `contexts/`에 있는 해설 AI의 ID예요. |
| `project(state, events)` | 필수 | AI에게 보여줄 데이터를 돌려줘요. 플레이어도 볼 수 있는 내용만 넣으세요. |
| `scoreEvent(event, state)` | 필수 | 사건에 점수를 매겨요. `threshold` 값에 닿아야 해설해요. |
| `threshold` | `60` | 0부터 100까지예요. |
| `cooldownMs` | `12000` | 해설과 해설 사이의 최소 간격(밀리초)이에요. |
| `cooldownTurns` | `2` | 해설과 해설 사이의 최소 턴 수예요. |
| `maxCallsPerMatch` | `12` | 한 판에 AI를 호출할 수 있는 최대 횟수예요. |
| `overlapPolicy` | `'drop'` | 앞의 한마디가 아직 나오는 중일 때, `'drop'`은 새 해설을 건너뛰고 `'abortPrevious'`는 새 해설로 바꿔요. |
| `localFallback(event, state, reason)` | 없음 | AI를 쓸 수 없을 때 대신 보여줄 글이에요. 포인트가 들지 않아요. |
| `onLine(line)` | 없음 | 새 글이 있을 때 호출돼요. `line.text` 값은 새로 추가된 부분이 아니라 지금까지의 전체 문장이에요. |
| `enabled`, `maxLineChars` | `true`, `360` | 처음부터 켤지 여부와 한마디의 최대 글자 수예요. |

| 멤버 | 설명 |
|---|---|
| `await trigger(reason, extraVars?, options?)` | 종료 전적 보고처럼, 직접 한마디를 시켜요. `{ spoke, source, text, skippedReason }` 객체를 돌려줘요. |
| `setEnabled(on)`, `enabled` | AI 해설을 켜거나 꺼요. |
| `resetMatchQuota()` | 새 판을 시작할 때 호출해 횟수를 0으로 돌려요. |
| `await abort()` | 지금 하는 한마디를 멈춰요. |
| `getStats()` | 쓴 횟수, 남은 횟수, 건너뛴 횟수를 알려줘요. |
| `destroy()` | 감시를 멈춰요. |

### `mountNarratorBar(options)`

자막 바와 해설을 끄는 버튼을 그려요. `container` 옵션은 필수이고, `narrator`, `speaker`(이름표 글자), `locale`, `copy`, `onToggle(enabled)` 옵션은 선택이에요. 반환 객체에는 `element`, `setLine(line)`, `setEnabled(on)`, `clear()`, `destroy()` 멤버가 있어요.

`assertNarratorConfigSafe(config)` 함수는 설정에 도구가 연결되어 있지 않은지, 횟수 상한이 적당한지 확인해요. 테스트에 넣기 좋아요.

## 오류 처리

설정이 잘못되면 `createAiNarrator` 함수가 바로 `TypeError`를 던져요. 메시지는 `ai-narrator:`로 시작하고, 어떤 옵션인지 적혀 있어요.

AI가 말하지 않았을 때는 `trigger()` 결과에 `skippedReason` 값이 있어요. `localFallback`의 글로 대신한 경우에도 `spoke` 값은 `true`예요.

| 값 | 이유 |
|---|---|
| `disabled` | 해설이 꺼져 있어요. |
| `quota_exhausted` | 이번 판의 횟수를 다 썼어요. |
| `cooldown_ms`, `cooldown_turns` | 아직 간격 시간이 지나지 않았어요. `trigger()`는 기본적으로 간격을 무시해서, `{ bypassCooldown: false }` 옵션을 줄 때만 나와요. |
| `busy`, `overlap_dropped` | AI 턴이 진행 중이거나 앞의 한마디가 아직 나오는 중이에요. |
| `no_context_capability` | 지금은 플랫폼에서 추가 AI 호출을 쓸 수 없어요. |
| `aborted` | 중단됐거나 플레이어가 새 턴을 시작했어요. |
| `error` | AI가 정상적으로 답하지 않았어요. |

해설이 계속 나오지 않는데 오류 메시지도 없다면, 먼저 `project` 함수가 돌려주는 필드 이름을 확인하세요. `answer`, `secret`, `truth`, `definition`, `preset` 같은 이름은 쓸 수 없고, 자동 해설은 이런 이름을 만나면 오류를 보여주지 않고 그냥 건너뛰어요. `await narrator.trigger('test')` 호출로 바꿔 보면 오류를 볼 수 있어요.

## 제한과 자주 묻는 질문

**AI는 어떤 데이터를 보나요?**
`project` 함수가 돌려주는 내용과 `game-core`의 조작 기록이에요. 조작 기록에는 시드, 명령 이름, 인수가 들어 있어요. 비밀로 할 것은 명령 인수에 넣지 마세요.

**해설을 껐는데 왜 글자가 남아 있나요?**
`setEnabled(false)` 호출은 AI 호출만 멈추고, `localFallback`의 글은 그대로 나와요. 원하지 않으면 `localFallback` 옵션을 넣지 마세요.

**자막이 문장 중간에 멈췄어요.**
중단된 해설은 자막을 더 갱신하지 않아요. `bar.clear()` 호출로 지우세요.

**종료 전적 보고가 나오지 않아요.**
앞의 한마디가 아직 나오는 중이면 건너뛰어요. 먼저 `await narrator.abort()` 호출을 한 뒤 `trigger('match_end')` 호출을 하세요.

**플레이어의 조작을 막나요?**
아니요. 플레이어가 새 AI 턴을 시작하면 하던 해설이 멈추고, 이번 호출도 횟수에 포함돼요.
