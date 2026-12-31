# 동명 캐릭터 구분

카드 한 장에 이름이 같은 캐릭터가 둘 있을 때, AI에게 맞는 쪽의 설정을 전달해요.

로어북은 키워드로 항목을 불러와요. 둘 다 "Ella"라면 이름을 부르는 순간 두 항목이 함께 들어가고, AI가 외모나 과거를 섞어 쓸 수 있어요. 이 컴포넌트는 이름이 같은 항목마다 표시를 붙여요. 플레이어의 말을 보내기 전에 누구를 말하는지 판단해서 그 사람의 표시만 덧붙여요. 이름이 겹치지 않는 항목은 건드리지 않아요.

**언제 쓰나요**: 여러 작품이나 세계가 함께 나오는 카드, 같은 이름이 다른 사람을 가리키는 카드에 써요. 이름마다 한 명뿐이라면 필요 없어요.

![Pip의 엄마 Ella를 말하면 Frost Court 쪽 항목만 불러와요](media/cover.webp)

*Pip의 엄마 Ella를 말하면 Frost Court 쪽 항목만 불러와요*

## 설치

```sh
hearthroom component add community/same-name-characters --dir my-game
hearthroom media manifest my-game
```

`hearthroom` 명령이 아직 없다면 [설치 안내](https://cli.hearthroom.club/ko/)를 봐 주세요. 다른 컴포넌트가 필요 없고 AI도 호출하지 않아요.

## 최소 예제

**1. 카드 폴더에 `cast-setup.mjs`를 만들고** 가운데 부분을 내 캐릭터로 바꾼 뒤 `node cast-setup.mjs`를 실행하세요. `lorebook.json`을 고치고 `assets/game/cast.mjs`를 만들어요. 먼저 `lorebook.json`을 백업하세요. 항목을 바꾸면 다시 실행하면 돼요.

```js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const dir = './assets/components/community/';
const version = readdirSync(dir).filter((name) => name.startsWith('same-name-characters@')).at(-1);
const { bind, peopleOf, plainName } = await import(`${dir}${version}/dist/index.mjs`);

// Change only this part
const home = 'Star Harbor';   // the world the story takes place in
const worlds = [{ name: 'Star Harbor' }, { name: 'Frost Court', aka: ['the north'] }];   // aka: other names players may use
const worldOf = { 'Ella, captain': 'Star Harbor', 'Ella, queen': 'Frost Court' };   // entry name -> world
const rels = [{ world: 'Frost Court', a: 'Ella', rel: 'mother', b: 'Pip' }];   // Ella is Pip's mother

const book = JSON.parse(readFileSync('lorebook.json', 'utf8')), owner = {};
book.entries.forEach((entry, i) => { const world = worldOf[plainName(entry)]; if (world) owner[i] = world; });
const { lorebook, done, bad, long } = bind(book, owner, { lang: 'en' });
const people = peopleOf(book, owner).people.map(({ name, world, aka }) => ({ name, world, aka }));
writeFileSync('lorebook.json', JSON.stringify(lorebook, null, 2));
writeFileSync('assets/game/cast.mjs', `export default ${JSON.stringify({ home, worlds, people, rels }, null, 2)};\n`);
console.log(`Changed ${done.length} entries. Left alone, please check:`, [...bad, ...long].map((i) => book.entries[i].name));
```

**2. 플레이어의 말은 내 코드에서 보내요.** `attach`로 메모를 붙인 뒤 보내세요. 아래는 `assets/game/main.mjs` 전체예요. 실행에 필요한 `rules.json`과 `welcome.md`는 [턴 단계와 쿨타임](../game-fsm/README.ko.md)의 최소 예제에 있어요.

```js
export async function start({ sdk, url, use }) {
  const { create, attach } = await use('same-name-characters');
  const { default: cast } = await import(url('game/cast.mjs'));
  const net = create({ ...cast, lang: 'en' });
  const here = [];      // who is in the scene; write a visitor as "Ella (Frost Court)"
  const history = [];   // the player's earlier lines

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="하고 싶은 말" style="min-height:44px;width:60%"> <button style="min-height:44px">보내기</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const text = attach(net, { said, here, history: history.slice(-6) });
    try {
      await sdk.message.send(text);
      history.push(said);
      input.value = '';
      shown.textContent = text;   // for this demo only
    } catch (error) {
      shown.textContent = `보내지 못했어요: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  };
}
```

**3. 에셋 목록을 갱신하고 미리보기를 여세요.** 로컬 미리보기는 크레딧을 쓰지 않아요. 실제로 보낼 때는 평소 메시지와 똑같이 계산되고, 메모 몇 줄이 더해져요.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

**보이는 결과**: "Where is Ella?"라고 쓰면 메모에 Star Harbor의 Ella가 나와요. "And Ella of Frost Court?"라고 쓰면 다른 쪽으로 바뀌어요. 이어서 "Ella, come here"라고 써도 방금 말하던 Frost Court의 Ella예요. 메모에 Pip과의 관계도 적히기 때문에 Pip의 항목도 함께 들어가요.

채팅에 플레이어의 말이 보이는 카드라면 `rules.json`의 `rules`에 이 규칙을 추가하세요. 플레이어에게는 메모가 안 보이고 AI는 그대로 읽어요:

```json
{"name":"Hide character notes","find":"/\\n?\\(Interface · relations:(?:\\n- [^\\n]*)+\\)(?=\\n|$)/g","replace":"","enabled":true}
```

## 판단 순서

1. 말에 세계 이름이 있어요 ("Ella of Frost Court")
2. 말에 나온 다른 사람이 둘 중 한 명과 관계가 있어요 ("Pip's mother Ella")
3. 장면에 있는 사람에게 가족을 물어요 (Pip이 있을 때 "Where is your mother?")
4. 둘 중 한 명이 장면에 있어요
5. 조금 전 말이 둘 중 한 명 이야기였어요 (`history`를 넘겼을 때)
6. 이야기가 벌어지는 세계의 인물
7. 그래도 모르면 표시를 붙이지 않고, 장면 속 누군가가 되묻게 하라고 AI에게 알려요

## API

| 함수 | 설명 |
|---|---|
| `create({ home, worlds, people, rels, lang })` | 한 번 만들어 계속 써요. `lang`은 메모의 언어로 `zh-Hant`(기본), `zh-Hans`, `en`이에요. |
| `attach(net, { said, here, history })` | 플레이어의 말에 메모를 붙여 돌려줘요. 말에 나왔거나 장면에 있는 사람이 `rels`에 관계가 있으면 이름이 겹치지 않아도 관계 줄이 붙어요. 겹치는 이름도 관계도 없으면 그대로 돌려줘요. `here`는 장면에 있는 사람, `history`는 플레이어의 이전 말(오래된 것부터)이에요. |
| `note(net, 위와 같음)` | 메모만 돌려줘요. |
| `strip(text)` | 메모를 빼고 플레이어가 쓴 글로 되돌려요. |
| `bind(lorebook, owner, { lang })` | 고친 로어북의 사본을 돌려줘요. `owner`는 항목 번호와 세계의 짝이에요. `done`, `bad`, `long`에 고친 것과 그대로 둔 것이 나와요. |
| `groups(lorebook)` | 두 항목 이상이 함께 쓰는 키워드를 보여 줘요. |
| `peopleOf(lorebook, owner)` | 항목에서 `create`에 넣을 `people`을 만들어요. |
| `fired(lorebook, messages)` | 키워드 규칙으로 어떤 항목이 들어가는지 계산해요. 테스트용이에요. |
| `plainName(entry)` | `bind`가 고친 항목의 원래 이름이에요. |
| `parseRel(text)` | 중국어 문장으로 쓴 관계를 읽어요. |
| `addRel(net, rel)`／`addRel(net, text, world)` | 1.1.0. 플레이 중에 새 관계를 한 건 더하고, 다음 대사부터 적용돼요. `rel`은 `rels`의 한 건과 같은 모양이고 창(`from`/`to`/`prog`, 판정은 당신의 `active`)도 그대로 가져요. `parseRel`이 읽을 수 있는 문장도 받고, 그때는 세 번째 인자로 세계 이름을 줘요. 같은 관계를 다시 선언해도 두 건이 되지 않고 빠진 `call`만 채워요. `a`, `b`, `rel`이 빠지면 더하지 않고 `null`을 돌려줘요. 새 이름은 자동으로 사전에 들어가요. |

## 검증

이름이 같은 캐릭터 10쌍을 만들고, 설정마다 AI에게 90장면을 쓰게 해서 다른 쪽의 무기, 옛 직업, 외모가 섞인 장면을 세었어요.

| 설정 | 다른 쪽의 특징이 섞인 장면 |
|---|---|
| 원래 로어북, 두 항목이 모두 들어감 | 32% (90장면 중 29) |
| 이 컴포넌트, 맞는 항목만 들어감 | 0% (0) |
| 이 컴포넌트, 다른 항목도 대화에 있음 | 1% (1) |

둘 다 원래 로어북보다 적었어요. p = 0.008이에요. 컴퓨터에서 `qwen/qwen3-14b`로 번체 중국어 장면을 하나씩 쓰게 한 결과예요. 플랫폼은 다른 모델을 쓰고, 긴 대화는 시험하지 않았어요. 플랫폼에서는 메시지 4개로 어떤 항목이 들어가는지만 확인했어요. 이름을 처음 불렀을 때는 맞는 항목만 들어갔고, agent 모드에서는 AI가 직접 이름을 찾아 둘 다 읽었어요.

문제, 모든 장면, 계산 방법, AI에게 검증을 맡기는 프롬프트는 [evidence](evidence/RESULTS.md)에 있어요.

## FAQ

**플랫폼 입력창에 바로 써도 되나요?** 메모가 붙지 않아서 두 항목 모두 들어가지 않아요. 틀린 사람이 나오지는 않지만 AI가 설정도 받지 못해요. 메시지는 내 코드에서 보내세요.

**다른 쪽 항목이 이미 들어가 있다면요?** 한번 들어간 항목은 대화에 남고, 이 컴포넌트로는 뺄 수 없어요. 항목 첫 줄에 누구의 항목인지 적고 메모에서도 지금 누구인지 알려요. AI가 직접 이름을 찾는 agent 모드도 마찬가지예요.

**항목에 보조 키워드가 이미 있어요.** 덮어쓰지 않아요. `bind`가 건너뛰고 `bad`에 넣으니 어떻게 할지 직접 정하세요.

**어떤 언어로 쓸 수 있나요?** 이름은 어떤 언어든 돼요. "Pip의 엄마" 같은 표현은 한국어, 영어, 중국어, 일본어로 알아들어요. 메모 문장은 중국어나 영어예요.

**저장이 필요한가요?** 아니요. 아무것도 기억하지 않고 넘겨받은 `here`와 `history`로 매번 다시 판단해서, 되돌려도 문제없어요.
