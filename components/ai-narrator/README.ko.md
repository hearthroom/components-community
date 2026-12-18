# AI 실시간 해설·내레이터

이 컴포넌트(`community/ai-narrator`)는 `official/game-core` 이벤트를 지켜보다가 치명타, 역전, 연승, 결산 전보 같은 명장면만 골라 실시간 해설을 스트리밍해요. 중요도 기준, 쿨다운, 턴 간격, 판당 호출 제한이 기본으로 들어가 있어 연발로 인한 과도한 소비를 막아 줘요. 카드 도구를 붙이지 않는 순수 서술 컨텍스트(텍스트 출력 전용 AI 채널)로 동작하므로 가벼운 모델에서도 안정적으로 돌아가며 `game.state`나 `ctx.rng`를 절대 바꾸지 않아요.

스트리밍 표시와 음소거 토글, 채팅 화면 테마 변수를 따르는 5개 언어 기본 자막 바(`mountNarratorBar`)도 함께 들어 있어요.

**언제 쓰나요**: 게임 규칙과 상태를 건드리지 않고 실시간 중계, 명장면 리액션, 결산 전보로 현장감을 살리고 싶을 때 잘 맞아요. AI 생각 중이나 대기 타이머 같은 시스템 상태 배너는 `community/game-turn-ux`, 게임 상태를 바꾸는 AI 판정이나 채점은 `community/ai-judge`나 `official/game-core` 스텝을 쓰세요.

![community/ai-narrator로 우주항 세관 데모에서 실시간 독설 해설과 스로틀 카운터를 표시한 화면](media/live-commentary.webp)

*`community/ai-narrator`로 우주항 세관 데모에서 실시간 독설 해설과 스로틀 카운터를 표시한 화면*

## 설치

```sh
hearthroom component add community/ai-narrator --dir my-game
hearthroom media manifest my-game
```

설치하면 `official/game-core`도 자동으로 함께 들어가요. 두 번째 명령 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `ai-narrator`)을 붙여 두면 나중에 컴포넌트를 올려도 코드를 고치지 않아도 돼요.

## 최소 예제

```js
const { createAiNarrator, mountNarratorBar } = await import(url('ai-narrator'));

const narrator = createAiNarrator({
  game,
  context: 'arena_caster', // 순수 서술 컨텍스트 (카드 도구 불필요)
  project: (state) => ({ hp: state.hp, bossHp: state.bossHp, combo: state.combo }),
  scoreEvent: (ev) => (ev.type === 'boss:crit' ? 90 : ev.type === 'match:end' ? 100 : 10),
  threshold: 60,
  cooldownMs: 12000,
  cooldownTurns: 2,
  maxCallsPerMatch: 12,
  localFallback: (ev) => (ev.type === 'boss:crit' ? '완벽한 일격이에요!' : null),
  onLine: (line) => bar.setLine(line),
});

const bar = mountNarratorBar({ container: subtitleEl, narrator, speaker: '해설', locale: 'ko' });

// 결산 시 수동으로 전보 호출:
// await narrator.trigger('match_end', { winner: 'player' });

// 화면을 떠날 때 정리:
// narrator.destroy();
// bar.destroy();
```

해설용 컨텍스트 `contexts/arena_caster.json`에는 `"voice": "narrative"`를 넣고 `"tools"` 필드는 생략해요.

```json
{
  "id": "arena_caster",
  "name": "아레나 해설",
  "preset": "contexts/arena_caster.preset.json",
  "history": "none",
  "assembly": "platform",
  "playerLore": "deny",
  "playerPersona": "omit",
  "voice": "narrative",
  "stream": true
}
```

`url(key)`는 카드의 에셋 매니페스트에서 URL을 찾는 함수이며, `game`은 `official/game-core`의 `createGame`으로 만든 인스턴스예요.

## API

### `createAiNarrator(options)`

중요도 필터와 스로틀링이 포함된 AI 해설기를 `official/game-core` 인스턴스에 연결해요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `game` | 예 | `official/game-core`로 만든 게임 인스턴스(`on()`과 `ai.narrate()` 필요) |
| `context` | 예 | `contexts/`에 선언한 해설용 컨텍스트 ID |
| `project(state, events)` | 예 | 모델에 보낼 공개 현황만 돌려주는 화이트리스트 함수. 비공개·비밀 키를 차단해요 |
| `scoreEvent(event, state)` | 예 | 각 명령 이벤트의 중요도(`0`–`100`)를 반환하는 함수. `threshold` 미만은 건너뛰어요 |
| `threshold` | 아니오 | 자동 해설을 실행할 최소 중요도 기준(기본 `60`) |
| `cooldownMs` | 아니오 | 자동 해설 사이의 최소 간격 밀리초(기본 `12000`) |
| `cooldownTurns` | 아니오 | 자동 해설 사이의 최소 턴 간격. 실시간 게임은 명령 횟수로 계산(기본 `2`) |
| `maxCallsPerMatch` | 아니오 | 판당 AI 해설 최대 횟수. 다 쓰면 `localFallback`으로 전환(기본 `12`) |
| `overlapPolicy` | 아니오 | `'drop'`(기본)은 해설 중 새 이벤트를 건너뛰고, `'abortPrevious'`는 이전 해설을 멈추고 최신 명장면으로 전환해요 |
| `localFallback(event, state, reason)` | 아니오 | 음소거, 횟수 소진, 바쁨, 상위 오류 시 표시할 로컬 짧은 문구 |
| `onLine(line)` | 아니오 | 스트리밍 조각, 완료, 로컬 대체 시 `{ text, streaming, source, reason, eventType }`을 받아요 |
| `enabled` | 아니오 | 시작 시 AI 해설 활성화 여부(기본 `true`) |
| `maxLineChars` | 아니오 | 한 줄 최대 일반 텍스트 길이(기본 `360`, 범위 `20`–`2000`) |
| `now()` | 아니오 | 밀리초를 반환하는 커스텀 시계 함수(기본 `Date.now`) |

### 반환 객체 멤버

| 멤버 | 설명 |
|---|---|
| `trigger(reason, extraVars?, triggerOpts?)` | 해설을 수동 실행해요(예: 결산 전보). 기본값은 `bypassCooldown: true`, `bypassQuota: false`이며 `{ spoke, source, text, skippedReason? }`을 반환해요 |
| `setEnabled(next)` | AI 해설을 켜거나 꺼요. 끄면 진행 중인 스트리밍을 중단해요 |
| `enabled` | 현재 활성화 여부 불리언 |
| `resetMatchQuota()` | 새 판 시작 시 호출 횟수, 쿨다운 타이머, 건너뛴 통계를 초기화해요 |
| `abort()` | 이 해설기 자신의 `AbortSignal`만 중단하고 대기 큐를 비워요. `game.turn.cancel()`은 절대 호출하지 않아요 |
| `getStats()` | `{ callsUsed, maxCallsPerMatch, remainingCalls, enabled, inFlight, lastCallAt, lastCallTurn, droppedCount, localFallbackCount }`을 반환해요 |
| `destroy()` | 모든 이벤트 리스너를 해제하고 대기 중이거나 진행 중인 해설을 정리해요 |

### `mountNarratorBar(options)`

`container` 안에 `textContent`만 사용하는 자막 바를 마운트하고 중복되지 않는 `<style>`(`#hr-comp-ai-narrator-css`)을 자동 삽입해요.

| 옵션 | 필수 | 설명 |
|---|---|---|
| `container` | 예 | 자막 바를 넣을 DOM 컨테이너 요소 |
| `narrator` | 아니오 | 음소거 토글 버튼과 연동할 해설기 인스턴스 |
| `speaker` | 아니오 | 화자 배지 이름(생략 시 언어별 기본 라벨 사용) |
| `locale` | 아니오 | 표시 언어(`'zh-Hant'`, `'zh-Hans'`, `'en'`, `'ja'`, `'ko'`; 기본 `'zh-Hant'`) |
| `copy` | 아니오 | `{ speaker, live, mute, unmute, mutedHint }` 문구 덮어쓰기 |
| `onToggle(enabled)` | 아니오 | 플레이어가 해설 켜기/끄기를 누른 뒤 호출되는 콜백 |

반환 객체에는 `element`, `setLine(line)`, `setEnabled(next)`, `clear()`, `destroy()`가 들어 있어요.

### 보조 함수와 상수

`assertNarratorConfigSafe(config)`는 컨텍스트 ID 유효성, `tool` 미지정, 스로틀 제한 값을 검증해요. 함께 내보내는 상수는 `DEFAULT_NARRATOR_OPTIONS`, `DEFAULT_NARRATOR_VOICE`(`'narrative'`), `FORBIDDEN_NARRATOR_KEYS`, `RESERVED_NARRATOR_VAR_KEYS`예요.

## 자주 묻는 질문

**해설이 스트리밍되는 동안 플레이어 조작이나 AI 턴이 막히거나 취소되나요?**
`official/game-core` `^1.0.6`에서는 `game.ai.narrate`가 `game.dispatch()`와 `game.turn.run()`을 막지 않아요. `narrator.abort()`는 이 해설기 자신의 `AbortSignal`만 중단하고 `game.turn.cancel()`을 호출하지 않으므로, 음소거하거나 새 해설로 덮어써도 플레이어 턴에 영향을 주지 않아요. (구버전 `1.0.4`/`1.0.5`에서는 단독 락으로 동작하므로 `1.0.6` 업그레이드를 권장해요.)

**해설 도중 새 게임을 시작하거나 불러오기·대화 전환이 일어나면 어떻게 되나요?**
`route:invalidate`, `dispose`, `state:change`(`reason: 'restore'`)를 받으면 대기 중인 버스트와 타이머를 즉시 비우고 진행 중인 스트리밍을 중단해요. 취소나 대화 전환 오류는 조용히 무시해 이전 판의 `localFallback`이 새 화면에 나오지 않아요.

**빠른 연타나 긴 경기에서 호출이 너무 많이 쌓이지 않게 하려면요?**
자동 해설은 `scoreEvent >= threshold`, `cooldownMs`, `cooldownTurns`, `maxCallsPerMatch`를 차례로 검사하고, 같은 tick에서 연속 발생한 이벤트는 가장 점수가 높은 한 건으로 합쳐요. 플레이어도 `setEnabled(false)`로 언제든 해설을 끌 수 있어요.

**게임 상태나 리플레이가 바뀌거나 비공개 카드 설정이 새어 나갈 위험은 없나요?**
없어요. `game.dispatch()`를 호출하거나 `game.state`를 바꾸지 않고 `ctx.rng`도 건드리지 않아요. `project`와 `extraVars`는 로어북·프리셋·정규식·정답 같은 금지 키를 검사해 차단하며, 기본 자막 바도 `textContent`만 사용해 렌더링해요.

**`"tools"`를 빼고 `"voice": "narrative"`를 넣는 이유와 정산 방식은요?**
해설은 텍스트 출력만 필요하므로 도구를 빼면 가벼운 모델에서도 안정적으로 동작해요. 모든 호출은 `official/game-core`(`game.ai.narrate`)를 거치며 카드 기본 모델 순서를 따르고, 플랫폼이 실제 사용량에 따라 정산해요(실제 사용 내역은 호스트 기록 패널에 표시돼요).
