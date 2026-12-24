# AI 역할 설정 생성기

NPC, 심판, 내레이터, 계산만 하는 AI처럼 카드 안에서 따로 움직이는 AI 역할의 설정 파일을 만들어요. 템플릿을 고르고 이름과 캐릭터 설정을 넣으면 플랫폼에 필요한 JSON 파일 두 개가 나오고, 흔한 실수도 검사해요.

내 컴퓨터에서 실행해 파일을 만드는 도구예요. AI를 호출하지 않고, 카드 안에 넣어 실행할 필요도 없어요.

**언제 쓰나요**: 메인 대화 말고도 AI가 필요한데 설정 파일을 처음부터 쓰고 싶지 않을 때 알맞아요. 메인 대화로만 채팅하는 카드에는 필요 없어요.

![context-kit의 다섯 가지 템플릿: 좌석 발언, NPC 대화, 심판, 내레이션, 계산](media/cover.webp)

*context-kit의 다섯 가지 템플릿: 좌석 발언, NPC 대화, 심판, 내레이션, 계산*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/context-kit --dir my-game
hearthroom media manifest my-game
```

## 최소 예제

빈 폴더에서 시작해 NPC 한 명의 설정 파일을 만드는 것까지 세 단계로 진행해요. Node.js 24 이상이 필요하고, 포인트는 쓰지 않아요.

**1. 새 카드를 만들고 컴포넌트를 설치하세요.**

```sh
hearthroom game init my-game --engine dom --language ko
hearthroom component add community/context-kit --dir my-game
```

**2. `my-game/make-contexts.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = (path) => new URL(path, import.meta.url);
const { components } = JSON.parse(await readFile(here('./hearthroom.lock.json'), 'utf8'));
const kit = components.find(({ id }) => id === 'community/context-kit');
const { createContext, assertContextSafe } = await import(here(`./${kit.dir}/dist/index.mjs`));

const keeper = createContext({
  template: 'npc-chat',
  id: 'tavern_keeper',
  name: '주점 여주인',
  persona: '말은 퉁명스러워도 속은 여린 심야 주점의 여주인. 짧게 말해요.',
  locale: 'en',
});
assertContextSafe(keeper, { failOnWarn: true });

await mkdir(here('./contexts/'), { recursive: true });
for (const [path, text] of Object.entries(keeper.files)) {
  await writeFile(here(`./${path}`), text);
  console.log(path);
}
```

`hearthroom.lock.json` 파일은 컴포넌트를 설치할 때 생겨요. 코드가 이 파일에서 컴포넌트 위치를 찾으니, 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요.

**3. 실행한 다음 카드를 검사하세요.**

```sh
node my-game/make-contexts.mjs
hearthroom media manifest my-game
hearthroom game check my-game
```

**보이는 화면:** 터미널에 `contexts/tavern_keeper.json`, `contexts/tavern_keeper.preset.json` 두 파일이 나오고, 검사 결과로 `Game checks passed.` 문구가 나와요. 그다음에는 카드 코드에서 `sdk.context.run('tavern_keeper', { message: '안녕하세요' })` 호출로 여주인에게 말을 걸어요. 이 단계에서는 포인트가 들어요.

## API

### `createContext(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `template` | 필수 | 템플릿이에요. 아래 표를 보세요. |
| `id` | 필수 | ID예요. 영문자, 숫자, `_`, `-` 문자를 쓰고 최대 64자이며, `main`은 쓸 수 없어요. |
| `name` | 필수 | 플레이어에게 보이는 이름이에요. 최대 100자예요. |
| `persona`, `rules` | 템플릿 내장 | 캐릭터 설정과 규칙이에요. |
| `outputConstraints` | 없음 | 출력에 대한 추가 요구예요. |
| `locale` | `'auto'` | 내장 문구의 언어예요: `'zh-Hant'`, `'zh-Hans'`, `'en'`. 자동 판별은 중국어 간체를 고르지 않으니, 간체 카드에서는 직접 지정하세요. |
| `history` | 템플릿에 따름 | `'none'`은 매번 독립적이고, `'append'`는 이전 내용을 기억하고, `'window'`는 최근 것만 기억해요. |
| `voice` | 템플릿에 따름 | 플랫폼이 덧붙일 문체예요: `'dialogue'`, `'narrative'`, `'none'`. |
| `voiceSlot` | `false` | 문체 문구를 둘 위치를 정해요: `'before-rules'`, `'after-rules'`, `'after-persona'`, `'end'`. |
| `thinking` | `'off'` | 모델이 먼저 생각할지 정해요. `'default'`는 모델 기본값을 따라요. |
| `playerPersona`, `playerLore` | 템플릿에 따름, `'deny'` | 플레이어의 캐릭터 설정과 로어북을 볼 수 있는지 정해요. |
| `stream`, `visible` | 템플릿에 따름 | 생성되는 대로 보여줄지, 플레이어가 이 대화를 볼 수 있는지 정해요. |
| `contextBudget`, `maxOutputTokens`, `maxChargePerCall` | 템플릿에 따름 | 길이와 1회 비용의 상한이에요. |
| `tools`, `worldbooks`, `include`, `model`, `input` | 없음 | 쓸 수 있는 도구와 로어북, 다른 대화 읽기, 모델 지정, 입력 형식이에요. |
| `preset` | 자동 생성 | 직접 쓴 프롬프트로 바꿔요. 이 값을 주면 `rules`, `persona` 값은 들어가지 않아요. |

| 템플릿 | 용도 | 이전 내용 기억 | 플레이어에게 보임 | 답변 길이 상한 |
|---|---|---|---|---|
| `seat-speaker` | 테이블 게임 좌석의 AI. 한 번에 한두 문장을 말해요 | 아니요 | 아니요 | 240 |
| `npc-chat` | 앞에서 한 말을 기억하는 NPC | 예 | 예 | 360 |
| `judge` | 심판과 채점 | 아니요 | 아니요 | 320 |
| `narrator` | 내레이션과 전적 보고 | 아니요 | 예 | 900 |
| `compute` | 데이터만 돌려주고 연기하지 않아요 | 아니요 | 아니요 | 256 |

반환값에는 `files`(경로와 파일 내용의 대응), `declaration`, `preset`, `warnings` 등이 들어 있어요.

### 그 밖의 함수

| 함수 | 설명 |
|---|---|
| `createContexts([options, …])` | 한 번에 최대 32개를 만들고 `{ contexts, files, warnings }` 객체를 돌려줘요. |
| `assertContextSafe(context, { failOnWarn })` | 검사를 통과하지 못하면 오류를 던져요. 파일을 만들기 전에 넣기 좋아요. |
| `lintContext(context)` | 같은 검사를 하고 문제 목록만 돌려줘요. |
| `formatContextBundle(result)` | 파일과 요약으로 정리해요. |
| `getTemplateSpec(id)`, `listTemplates()` | 템플릿의 기본값을 확인해요. |

`TEMPLATE_IDS`, `WARNING_CODES`, `KNOWN_PRESET_MACROS` 같은 상수도 함께 내보내요.

## 오류 처리

옵션이 잘못되면 `TypeError`가 발생해요. 메시지는 `context-kit:` 접두어로 시작해요.

| 메시지 | 원인과 해결 |
|---|---|
| `unknown template "…"` | 템플릿 이름을 잘못 입력했어요. |
| `id must match …`, `id cannot be "main"` | ID가 규칙에 맞지 않아요. |
| `name must be 1..100 characters` | 이름이 비었거나 너무 길어요. |
| `maxOutputTokens (…) cannot exceed contextBudget (…)` | 답변 길이가 전체 길이보다 커요. |
| `duplicate context id "…"` | 여러 개를 한 번에 만들 때 ID가 겹쳤어요. |

`assertContextSafe` 함수는 `unsafe context configuration` 오류를 던지고, 뒤에 코드가 나열돼요.

| 코드 | 뜻 |
|---|---|
| `unknown-preset-macro` | 프롬프트에 플랫폼이 알지 못하는 `{{…}}` 표기가 있어요. |
| `thinking-budget-risk` | 답변 길이가 짧은데 생각 기능이 켜져 있어, 다 쓰기 전에 멈출 수 있어요. |
| `hardcoded-seat-address` | “Player 2” 같은 좌석 번호를 적어 두어, AI가 그대로 읽을 수 있어요. |
| `voice-slot-with-none`, `writing-style-slot-conflict` | 문체 설정이 서로 모순돼요. |
| `append-budget-low` | 이전 내용을 기억해야 하는데 길이가 부족해요. |
| `cooling-analysis-phrase` | 대화하는 캐릭터에게 주는 프롬프트에 “objectively and calmly” 같은 표현이 있어, 말투가 보고서처럼 돼요. |
| `dynamic-state-in-static-prompt` | 프롬프트에 바뀌지 않은 `${…}` 표기가 남아 있어요. |

옵션 이름을 잘못 입력해도 오류가 나지 않고 그냥 무시돼요.

## 제한과 자주 묻는 질문

**`createContext` 함수는 문제를 발견하면 멈추나요?**
아니요, `warnings`에 넣기만 해요. 막으려면 `assertContextSafe(context, { failOnWarn: true })` 호출을 하세요. 이 옵션이 없으면 `unknown-preset-macro`만 막아요.

**한 번에 많이 만들면 어떻게 검사하나요?**
하나씩 검사해야 해요: `result.contexts.forEach((item) => assertContextSafe(item, { failOnWarn: true }))`. 묶음을 통째로 넣으면 내용은 검사되지 않아요.

**만든 뒤에 객체를 직접 고쳐도 되나요?**
고쳐도 `files`에는 반영되지 않고 다시 검사하지도 않아요. 옵션을 바꿔서 다시 만드세요.

**`rules`에 비밀을 써도 되나요?**
`rules` 내용은 프롬프트에 들어가요. AI가 볼 수 있으니 말할 수도 있어요. AI가 알 필요 없는 것은 쓰지 마세요.
