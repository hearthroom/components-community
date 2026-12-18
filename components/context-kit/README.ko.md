# AI 캐릭터·서브 대화 키트

이 컴포넌트(`community/context-kit`)는 게임 카드의 서브 컨텍스트 파일(`contexts/<id>.json`과 `contexts/<id>.preset.json`)을 한 번의 호출로 만들어 줍니다. 서브 컨텍스트는 기본 대화와 별도로 움직이는 AI 역할(테이블 게임 좌석, 1:1 NPC, 심판, 내레이터, 순수 JSON 계산기 등)을 뜻해요. 5가지 표준 템플릿을 기본 제공하고, 서버에서 주입되는 플랫폼 `voice` 가이드(비공개 원문을 패키지에 담지 않고 자연스러운 말투를 적용)와 캐시 친화적인 프리픽스 구성, 푸시 전 정적 안전 검사까지 한 번에 처리해요.

외부 의존성, DOM 요구 사항, 네트워크 호출이 전혀 없는 순수 ES2022 모듈이라 Node 빌드 스크립트와 브라우저 카드 코드 어디서든 바로 쓸 수 있어요.

**언제 쓰나요**: 카드의 `contexts/` 아래에 서브 컨텍스트를 하나 이상 둘 때 사용하세요. 멀티 AI 좌석(`official/multi-context-table`과 연동), 다회차 기억을 가진 1:1 NPC, AI 심판(`community/ai-judge`와 연동), 실시간 내레이터(`community/ai-narrator`와 연동), 순수 JSON 정산 단계에 잘 맞아요. 기본 `main` 대화만 쓰고 `contexts/` 폴더가 없는 카드라면 설치할 필요 없어요.

![community/context-kit이 제공하는 5가지 표준 서브 컨텍스트 템플릿(seat-speaker, npc-chat, judge, narrator, compute) 개요](media/cover.webp)

*`community/context-kit`이 제공하는 5가지 표준 서브 컨텍스트 템플릿(`seat-speaker`, `npc-chat`, `judge`, `narrator`, `compute`) 개요*

## 설치

```sh
hearthroom component add community/context-kit --dir my-game
```

다른 컴포넌트 의존성이 없어요. 파일은 `assets/components/community/context-kit@<버전>/` 아래에 놓이며 설치 경로는 `hearthroom.lock.json`에 기록돼요. Node 빌드 스크립트에서 `dist/index.mjs`를 불러와 `contexts/` 파일을 생성하고 검사하세요.

## 최소 예제

```js
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  createContext,
  assertContextSafe,
} from './assets/components/community/context-kit@1.0.0/dist/index.mjs';

const npc = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '선술집 주인',
  persona: '단골을 툴툴대며 놀리면서도 늘 따뜻한 차를 반 잔 더 채워 주는 심야 선술집 주인.',
});

// 빌드나 CI에서 오류 또는 경고가 있으면 즉시 중단
assertContextSafe(npc, { failOnWarn: true });

mkdirSync('contexts', { recursive: true });
for (const [filePath, content] of Object.entries(npc.files)) {
  writeFileSync(filePath, content, 'utf8');
}
```

그다음 카드에서 `sdk.context.run('tavern_keeper', { message: '오늘 밤 춥네, 따뜻한 것 좀 줄래?' })`를 호출하면 바로 여러 턴 대화할 수 있어요. 플랫폼이 현재 언어에 맞는 `dialogue` 말투 가이드를 정적 프리픽스에 자동으로 넣어 줍니다.

## API

### `createContext(options)`

서브 컨텍스트 선언, 서버 측 프리셋, 파일 저장용 문자열 맵, 정적 검사 경고를 함께 반환해요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `template` | 예 | `'seat-speaker'`, `'npc-chat'`, `'judge'`, `'narrator'`, `'compute'` 중 하나 |
| `id` | 예 | `^[A-Za-z0-9_-]{1,64}$` 형식의 고유 ID (`'main'`은 예약됨) |
| `name` | 예 | 표시 이름 (1–100자, 한 줄) |
| `rules` | 아니오 | 게임 규칙, 승리 조건, 서버 전용 숨겨진 진실 등. 정적 프리픽스에 배치돼요 |
| `persona` | 아니오 | 캐릭터 성격, 말버릇, 배경 설정 |
| `tools` | 아니오 | 이 서브 컨텍스트가 호출할 수 있는 툴 ID 목록 (중복 불가, 최대 32개) |
| `voice` | 아니오 | 템플릿 기본값인 `'dialogue'`, `'narrative'`, `'none'`을 덮어써요 |
| `history` | 아니오 | `'none'`, `'append'`, `'window'`. `'append'`로 설정하면 기본 `contextBudget`이 최소 `16000`으로 맞춰져요 |
| `thinking` | 아니오 | `'off'`(모든 템플릿 기본값) 또는 `'default'` |
| `maxOutputTokens` | 아니오 | 출력 토큰 상한. 생략하면 템플릿 기본값을 써요 |
| `contextBudget` | 아니오 | 전체 프롬프트 토큰 예산 (`1`–`2000000`) |
| `stream`, `visible` | 아니오 | 스트리밍 출력과 표시 여부 기본값을 덮어써요 |
| `playerPersona`, `playerLore` | 아니오 | 플레이어 페르소나(`'include'` / `'omit'`)와 로어북 허용 여부(`'deny'` / `'allow'`) |
| `voiceSlot` | 아니오 | `true`(`'after-persona'`) 또는 `'before-rules'` / `'after-rules'` / `'after-persona'` / `'end'`로 `{{voiceSlot}}` 위치를 직접 지정해요 |
| `input`, `include`, `worldbooks`, `model`, `maxChargePerCall` | 아니오 | 서버 스키마 규칙에 맞춰 검증되는 선택 선언 필드 |
| `outputConstraints`, `locale`, `preset` | 아니오 | 추가 출력 제약, 골격 언어(`'zh'` / `'en'`), 또는 직접 작성한 프리셋 객체 |

### 반환 객체 멤버

| 멤버 | 설명 |
|---|---|
| `id`, `template` | 검증된 컨텍스트 ID와 템플릿 ID |
| `declarationPath`, `presetPath` | 상대 경로 (`contexts/<id>.json`, `contexts/<id>.preset.json`) |
| `declaration`, `preset` | 생성된 일반 JSON 객체 |
| `files` | `writeFileSync`에 바로 넘길 수 있는 `{ [상대경로]: JSON문자열 }` 맵 |
| `warnings` | `lintContext`가 반환한 정적 검사 결과 배열 |

### 5가지 표준 템플릿

| 템플릿 ID | 용도 | `voice` | `history` | `thinking` | `stream` | `playerPersona` | 기본 `maxOutputTokens` |
|---|---|---|---|---|---|---|---|
| `seat-speaker` | 마피아 좌석, 룰렛 도발, 멀티 테이블 AI 발언 | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `240` (권장 `160–320`) |
| `npc-chat` | 상점 주인, 동료, 심문 대상 등 기억형 1:1 NPC | `'dialogue'` | `'append'` | `'off'` | `true` | `'include'` | `360` (권장 `240–512`) |
| `judge` | AI 심판 평어, 바다거북 수프 진행자 (`community/ai-judge`) | `'dialogue'` | `'none'` | `'off'` | `false` | `'omit'` | `320` (권장 `240–400`) |
| `narrator` | ADV 서술, TRPG 장면 묘사, 실시간 중계 (`community/ai-narrator`) | `'narrative'` | `'none'` | `'off'` | `true` | `'include'` | `900` (권장 `600–1500`) |
| `compute` | 순수 JSON 정산, 수치 판정, 상태 머신, 툴 라우터 | `'none'` | `'none'` | `'off'` | `false` | `'omit'` | `256` (권장 `128–512`) |

### 일괄 생성·조회 도우미

| 함수 | 설명 |
|---|---|
| `createContexts(items)` | 1–32개의 서브 컨텍스트를 한 번에 생성하고 중복 ID나 경로를 막아요. `{ contexts, files, warnings }`를 반환해요 |
| `formatContextBundle(result)` | 빌드 스크립트와 CLI 로그용 `{ files, summary }`를 정리해 줘요 |
| `getTemplateSpec(templateId)` | 특정 템플릿의 읽기 전용 기본 사양을 반환해요 |
| `listTemplates()` | 5가지 템플릿 사양 전체를 순서대로 반환해요 |

### `lintContext(target)` 및 `assertContextSafe(target, options?)`

`lintContext`는 `createContext` 반환값이나 직접 작성한 `{ declaration, preset }` 객체를 검사해 `{ code, severity, field, message }` 배열을 돌려줘요. `assertContextSafe(target, { failOnWarn = false })`는 `error`가 있으면 예외를 던지고, `failOnWarn: true`를 주면 `warn`에서도 중단해요.

| 코드 | 등급 | 감지하는 문제 |
|---|---|---|
| `thinking-budget-risk` | `warn` | `maxOutputTokens <= 300`인데 `thinking !== 'off'`여서 사고 토큰이 출력 한도를 소진하고 툴 JSON이 잘릴 위험 |
| `hardcoded-seat-address` | `warn` | 규칙이나 프리셋에 고정된 `Seat 1`, `Player A` 같은 영문 호칭이 다른 언어 대사로 새어 나오는 문제 |
| `writing-style-slot-conflict` | `warn` | 서브 컨텍스트 프리셋에 `{{writingStyleSlot}}`이 들어가 서브 `voice` 주입을 건너뛰게 되는 문제 |
| `unknown-preset-macro` | `error` | 서버 프리셋 컴파일러가 거부하는 미지원 또는 위치 오류 `{{...}}` 매크로 |
| `append-budget-low` | `warn` | `history: 'append'`인데 `contextBudget`이 `8000` 미만인 경우 |
| `voice-slot-with-none` | `warn` | `voice`가 `'none'`인데 프리셋에 `{{voiceSlot}}`을 넣은 경우 |
| `cooling-analysis-phrase` | `warn` | `voice: 'dialogue'`와 충돌하는 '객관적·냉정하게 분석'류 지시문 |
| `dynamic-state-in-static-prompt` | `warn` | 정적 프리픽스 안에 `${var}` 같은 동적 보간식이 들어가 프롬프트 캐시가 깨지는 문제 |

## 자주 묻는 질문

**프리셋에 `{{voiceSlot}}`이나 `{{writingStyleSlot}}`을 직접 넣어야 하나요?**
아니요. 기본 골격에는 둘 다 넣지 않아 플랫폼이 히스토리 앞의 캐시 안정 위치에 `voice`를 자동으로 주입해요. `main` 내부의 특정 위치에 고정하고 싶을 때만 `voiceSlot` 옵션을 넘기고, 서브 컨텍스트에는 `{{writingStyleSlot}}`을 넣지 마세요.

**`history: 'append'`와 `history: 'none'`은 언제 구분해서 쓰나요?**
1:1 NPC나 좌석별 독립 기억처럼 여러 턴 대화를 이어 가야 할 때는 `history: 'append'`를 쓰세요(`contextBudget`은 자동으로 `16000` 이상으로 잡혀요). 최근 몇 턴의 공개 기록만 필요하면 `history: 'none'`을 유지하고 `input`에 간결한 `recent` 배열을 넘기는 편이 비용도 적고 안정적이에요.

**`contexts/<id>.preset.json`에 적은 숨겨진 정답을 플레이어가 볼 수 있나요?**
볼 수 없어요. `contexts/` 아래 파일은 서버에만 보관되며 브라우저나 `game.state`로 내려가지 않아요. 숨겨야 할 진실은 프런트엔드 코드가 아니라 프리셋의 `rules`에 두세요.

**플랫폼 비공개 문체 원문이 카드에 포함되나요?**
포함되지 않아요. 자연스러운 구어체, 기계적인 분석투 억제, 언어별 호칭, 툴 JSON 보호는 모두 서버가 처리합니다. 작성자 골격에는 게임 규칙, 승리 조건, 캐릭터 성격, 툴 제약만 적으면 돼요.

**`official/multi-context-table`, `community/ai-judge`, `community/ai-narrator`와는 어떻게 같이 쓰나요?**
멀티 좌석은 `seat-speaker`에 `history: 'append'`를 주거나 `multi-context-table`의 `buildSeatContextOptions`를 쓰세요. 심판은 `judge`(또는 `ai-judge`의 `buildJudgeContextOptions`), 내레이터는 툴 없는 `narrator` 템플릿으로 `ai-narrator`에 바로 연결할 수 있어요.
