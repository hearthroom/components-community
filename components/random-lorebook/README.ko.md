# 랜덤 로어북

장면에 "누구를 만날지 모르는" 풀을 달아 두고, 이야기가 거기 도달하면 추첨합니다. 뽑힌 캐릭터의 로어북 항목만 로드됩니다.

로어북은 키워드로 항목을 로드합니다. "야시장에서 우연히 누군가를 만난다"를 만들 때 보통은 이름을 키워드로 걸지만—그러면 플레이어가 이름을 말하기 전까지 아무도 나타나지 않고, 구조를 아는 플레이어가 이름을 하나씩 쳐 보면 아직 만나지 않은 항목까지 전부 낚아 볼 수 있습니다. 이 컴포넌트는 풀 항목의 열쇠를 카드 전용 코드로 바꿉니다. 누가 나타날지는 가중치와 카드의 상태가 정하고, 코드는 추첨된 순간에만 메시지에 붙습니다. 이름은 더 이상 열쇠가 아니므로 낚시는 빈손으로 끝납니다.

**언제 쓰나**: 랜덤 조우(오늘 밤 야시장에서 누굴 만날까), 랜덤 이벤트(이 방은 보물상자일까 괴물일까), 이야기 분기(비 오는 밤 서점에 들어오는 사람은 누구인가). 등장인물이 고정이고 스포일러 걱정이 없는 카드에는 필요 없습니다.

![야시장 풀이 아마를 뽑아 그녀의 항목만 로드된다. 이름을 다 쳐 봐도 아무것도 낚이지 않는다](media/cover.webp)

*야시장 풀이 아마를 뽑아 그녀의 항목만 로드된다. 이름을 다 쳐 봐도 아무것도 낚이지 않는다*

## 설치

```sh
hearthroom component add community/random-lorebook --dir my-game
hearthroom component add community/chat-state-sync --dir my-game
hearthroom media manifest my-game
```

`hearthroom` 명령이 아직 없다면 [설치 안내](https://cli.hearthroom.club/ko/)를 보세요. 이 컴포넌트 자체는 다른 컴포넌트가 필요 없고 AI 를 호출하지도 않습니다. 둘째 줄의 `chat-state-sync` 는 최소 예제가 저장용으로 쓰는 것으로, 자기 저장 메커니즘이 있으면 설치하지 않아도 됩니다.

## 최소 예제

**1. 카드 폴더에 `pool-setup.mjs` 를 추가**하고 가운데 섹션을 자기 풀로 바꾼 뒤 `node pool-setup.mjs` 를 실행합니다. `lorebook.json` 을 고쳐 쓰고(풀 항목의 열쇠를 코드로 교체) `assets/game/pools.mjs`(나중에 코드가 맞아떨어지도록 카드의 솔트 포함)를 생성합니다. 먼저 `lorebook.json` 을 백업하세요. 풀이나 항목을 바꿨으면 다시 한 번 실행하면 됩니다.

```js
import { readFileSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const { readdirSync } = await import('node:fs');
const version = readdirSync(dir).filter((name) => name.startsWith('random-lorebook@')).at(-1);
const { create, bind } = await import(`${dir}${version}/dist/index.mjs`);

// 이 섹션만 바꾸면 됩니다
const salt = '자기만의 난수 문자열로 바꾸고, 이후 절대 바꾸지 말 것';
const pools = [
  { name: '야시장', mode: 'redraw', items: [
    { entry: '아마', base: 40, mods: [{ when: { stat: '호감.아마', gte: 50 }, add: 20 }] },
    { entry: '올드앵커', base: 25, mods: [{ when: { prog: { 메인: { act: 3 } } }, mul: 0 }] },
    { entry: null, base: 35 }] },                                  // entry: null＝아무도 만나지 않음
  { name: '비오는 밤 서점', mode: 'lock', line: '메인', items: [
    { entry: '단골', base: 60 }, { entry: '낯선 손님', base: 30 }, { entry: null, base: 10 }] }];

const P = create({ salt, pools });
const book = JSON.parse(readFileSync('lorebook.json', 'utf8'));
const { lorebook, done, bad, missing } = bind(book, P);
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/pools.mjs', `export default ${JSON.stringify({ salt, pools }, null, 2)};\n`);
console.log(`${done.length}건 수정. 상주 항목은 숨길 수 없음(직접 수정):`, bad, '풀에는 있는데 항목이 없는 이름:', missing);
```

**2. 추첨과 플레이어 발화 전송은 당신의 코드에서.** 장면이 시작될 때 `draw` 를 한 번 호출하고, `lock` 풀의 코드는 `attach` 가 계속 실어 나릅니다. 아래는 `assets/game/main.mjs` 전문입니다. 구동에 필요한 `rules.json` 과 `welcome.md` 는 [턴 단계와 쿨다운](../game-fsm/README.ko.md)의 최소 예제를 참고하세요.

```js
export async function start({ sdk, url, use }) {
  const { create, draw, attach } = await use('random-lorebook');
  const { createChatStateSync } = await use('chat-state-sync');   // 저장용(자기 저장 메커니즘으로 바꿔도 됨)
  const { default: def } = await import(url('game/pools.mjs'));
  const P = create(def);
  const sync = createChatStateSync({ sdk, schema: { rl: { owner: 'code', initial: '' } } });
  const prog = { 메인: { act: 1 } };   // 자기 진행도에 연결

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><button style="min-height:44px" disabled>야시장 걷기</button></p><pre style="white-space:pre-wrap"></pre>';
  const [go, shown] = root.querySelectorAll('button, pre');

  go.onclick = async () => {
    go.disabled = true;
    // game 세 가지 모두 저장: S(추첨 기록과 천장), turn(턴 수), run(이 플레이스루의 난수 값. 시드에 없으면 모든 플레이어가 같은 조우 순서를 봅니다).
    // 클릭할 때마다 저장본에서 다시 읽기: 플레이어가 방금 되감았다면, 메모리에 남은 더 새로운 결과를 도로 저장하지 않기 위해서입니다.
    const saved = sync.getState().rl;
    const game = saved ? JSON.parse(saved) : { S: {}, turn: 0, run: Math.random().toString(36).slice(2, 10) };
    game.turn += 1;
    const r = draw(P, game.S, { pool: '야시장', prog, turn: game.turn, seed: `${game.run}:야시장:${game.turn}` });
    game.S = r.S;
    sync.applyCodePatch({ rl: JSON.stringify(game) });   // 채팅과 함께 저장. 되감으면 추첨 결과도 함께 돌아감
    const said = attach(P, game.S, { said: '야시장을 거닐고 있다', prog }) + (r.code ? `\n${r.code}` : '');
    try {
      await sdk.message.send(said);
      shown.textContent = r.hit ? `만났다: ${r.hit}` : '이번엔 아무도 만나지 못했다';
    } catch (error) {
      shown.textContent = `전송 실패: ${error.message}`;
    } finally {
      go.disabled = false;
    }
  };

  await sync.start();
  go.disabled = false;   // 저장본을 다 읽은 뒤에야 버튼이 열리므로, 일찍 눌러도 잃는 것은 없습니다
}
```

**3. 미디어 매니페스트를 갱신하고 미리보기를 엽니다.** 로컬 미리보기는 크레딧을 쓰지 않습니다. 실제 전송은 보통 메시지와 같은 과금이고, 붙는 코드는 십여 글자뿐입니다.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**보게 될 것**: "야시장 걷기"를 누르면 약 40% 아마, 25% 올드앵커, 35% 빈손. 뽑힌 사람의 항목이 AI 에 전달되어 우연한 만남이 연출됩니다. 빈손이면 평범한 밤입니다. 플레이어가 입력창에 "아마" "올드앵커"를 쳐도 항목은 로드되지 않습니다—이름은 더 이상 열쇠가 아니니까요.

채팅 화면에는 플레이어 메시지가 표시되므로, `rules.json` 의 `rules` 에 이 한 줄을 넣으면 플레이어에게는 코드가 보이지 않고 AI 에는 그대로 전달됩니다.

```json
{"name":"Hide encounter codes","find":"/\\n?〔遇·[a-z0-9]+〕/g","replace":"","enabled":true}
```

## 세 가지 풀

| mode | 용도 | 추첨 후 |
|---|---|---|
| `redraw` | 랜덤 조우 | `draw` 할 때마다 다시 추첨. 빈손은 천장 카운트에 쌓임 |
| `once` | 랜덤 이벤트 | 첫 추첨으로 확정(빈 방도 확정). 이후 `draw` 는 항상 같은 결과 |
| `lock` | 이야기 분기 | `line` 라인의 `act` 가 바뀔 때까지 잠금. 같은 막 동안 `attach` 가 코드를 계속 실어 나름. 잠그지 않으면 다음 줄에서 다른 분기를 뽑아 AI 가 자기모순에 빠짐 |

## 가중치 계산

각 항목의 실효 가중치＝`base` 에 각 `mods` 의 보정을 **쓴 순서대로 하나씩** 적용(한 보정 안에서는 곱셈이 덧셈보다 먼저), 하한 0. 0 은 이번엔 뽑히지 않는다는 뜻입니다. 풀에서 빼려면 0 으로 만드는 보정(`mul: 0`)을 **맨 뒤에** 두세요. 그 뒤에 `add` 가 있으면 되살아납니다. 천장은 아직 뽑힐 수 있는 항목에만 얹힙니다. 보정 결과가 0 인 항목은 천장이 아무리 쌓여도 0 그대로입니다. 보정은 코드가 아니라 데이터라서 검사할 수 있고, 작가용 표로 뽑아 줄 수도 있습니다.

```js
{ entry: '아마', base: 40, mods: [
  { when: { stat: '호감.아마', gte: 50 }, add: 20 },   // 친해지면 먼저 찾아온다
  { when: { turn: { gte: 30 } }, add: 10 },            // 오래 플레이했다
  { when: { prog: { 메인: { act: 3 } } }, mul: 0 }      // 3막 이후 마을을 떠난다
]}
```

`when` 은 세 가지를 봅니다: `stat`(카드 상태의 숫자, 점 구분 경로, `gte`/`lte`/`eq`), `prog`(진행도. 적은 라인의 `act` 에 도달하면 성립), `turn`(턴 수). 천장은 풀 쪽에 적습니다: `pity: { after: 3, add: 100, to: ['귀한 손님'] }`＝3연속 빈손 이후 빈손마다 "귀한 손님"에 100 을 더하고, 뽑히면 리셋.

## 뜯어볼 수 없는 이유

`bind` 는 풀 항목을 이렇게 바꿉니다: 열쇠는 코드 하나뿐(솔트＋이름의 해시, 카드마다 다름), 시맨틱 리콜은 끔, 스캔 깊이는 1. 그 결과—

- **이름을 친다**: 이름은 열쇠가 아니므로 아무것도 로드되지 않음.
- **말을 바꿔 묻는다**("야시장 국수 파는 아주머니가 누구야?"): 시맨틱 리콜이 꺼져 있어 로드되지 않음. 실기기로 검증—끄지 않은 항목은 이런 질문에 정말로 끌려 나옵니다.
- **본 코드를 다시 친다**: 이미 만난 그 한 건만 다시 로드될 뿐. 만나지 않은 항목의 코드는 애초에 본 적이 없습니다.

## API

| 함수 | 설명 |
|---|---|
| `create({ salt, pools })` | 한 번 만들어 재사용. `salt` 가 카드의 코드를 결정. 보관 필수—setup 과 플레이에서 같은 것을 쓸 것. |
| `draw(P, S, { pool, stat, prog, turn, seed })` | 한 번 추첨. `{ hit, code, S, held }` 반환: `hit` 누가 뽑혔나(`null`＝빈손), `code` 붙일 코드, `S` 새 상태(저장할 것), `held`＝재추첨 없음, 잠긴 기존 결과. `seed` 를 주면 같은 시드는 같은 결과. |
| `attach(P, S, { said, prog })` | 플레이어의 말에 이번 막에 유효한 `lock` 풀의 코드를 붙여 반환. `redraw`/`once` 의 코드는 `draw` 가 즉석에서 돌려주므로 그 턴에 직접 붙일 것. |
| `strip(text)` | 코드를 제거하고 플레이어의 입력을 복원. |
| `bind(lorebook, P)` | 고쳐 쓴 로어북을 반환. 원본은 건드리지 않음. `done` 고친 항목, `bad` 숨길 수 없는 상주 항목, `missing` 풀에는 있는데 항목이 없는 이름. |
| `weightOf(item, ctx, pity)` | 한 항목의 실효 가중치 계산. 테스트나 작가용 표에. |
| `reached(prog, want)` | `when.prog` 가 쓰는 도달식 진행도 판정. 직접 판정하고 싶을 때. |

## 실측

최소 프로브 카드로 세 가지를 실기기 검증했습니다(항목마다 암호를 심어, AI 가 인용하면 항목이 모델에 전달된 것):

| 검증 항목 | 방법 | 결과 |
|---|---|---|
| 이름으로 낚이지 않음 | 다섯 이름을 전부 나열한 한 문장 | 고쳐 쓴 네 항목 전부 차단. 일반 키워드의 대조 항목은 로드됨(메커니즘은 살아 있음) |
| 시맨틱 리콜 끄기가 유효 | "야시장 국수 파는 아주머니가 누구야?"(항목 본문과 거의 같은 문장) | 차단. 모델은 "컨텍스트에 그런 사람 없음"이라 답함 |
| 코드는 온전히 도달하고 그 항목만 로드 | 뽑힌 상대의 코드를 실은 메시지 | 그 한 건만 로드. 플랫폼은 코드를 고쳐 쓰지 않음 |

대조 항목은 뒷면도 증명했습니다: 시맨틱 리콜을 끄지 않은 항목은 말 바꾼 질문에 정말로 끌려 나옵니다—끄는 것은 조심이 아니라 필수입니다. 엔진 쪽에서는 시드 있는 10,000회 추첨의 분포 오차가 ±2% 이내, 천장 덕에 1,000라운드 중 최장 연속 빈손이 63회에서 7회로 줄었습니다. 상세와 원본 로그는 [evidence](evidence/RESULTS.md)에.

## FAQ

**플레이어가 플랫폼 입력창을 직접 써도 작동하나요?** 추첨과 코드 부착은 당신의 코드가 하므로 당신의 UI 에서 전송하세요. 플레이어의 입력으로는 풀 항목이 발동하지 않습니다—그것이 바로 보호의 핵심입니다.

**플레이어가 코드를 보면?** 위의 `rules` 로 숨기세요. 보더라도 다시 쳐서 로드되는 건 이미 만난 항목뿐이라 새 정보는 새지 않습니다.

**보호는 어디까지인가요?** 막는 것은 채팅에서 이름을 치거나 말을 바꿔 묻는 것입니다. `pools.mjs` 는 카드 에셋과 함께 배포되고 솔트와 모든 이름이 들어 있어, 에셋 파일을 읽을 수 있는 사람은 코드를 계산해 낼 수 있습니다. 스포일러 방지이지 암호화가 아닙니다.

**추첨 결과를 저장해야 하나요?** 네. `draw` 가 돌려주는 `S` 를 카드 상태와 함께 저장해 되감기에도 따라가게 하세요. 컴포넌트 자체는 아무것도 기억하지 않습니다.

**풀의 인물이 이야기 속에서 죽었다면?** 진행도를 조건으로 `mul: 0` 보정을 걸면 풀에서 사라집니다. `community/chronicle-lookup` 의 타임라인과 함께 쓰면 더 매끄럽습니다.

**"아무도 안 만남"에도 확률을 줘야 하나요?** 권장합니다(`entry: null`). 매번 반드시 누군가를 만나면 금방 시들해집니다. 빈손이 있어야 만남이 살고, 천장이 빈손의 장기화를 막습니다.

**어떤 언어를 쓸 수 있나요?** 이름과 풀 이름은 어떤 언어든 됩니다. 코드는 영숫자＋「〔遇·〕」 괄호로, 어느 언어의 키워드 매칭에서도 통합니다.
