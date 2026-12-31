# 연표 조회（`community/chronicle-lookup`）

이야기의 연표를 지켜요. 보내기 전에 플레이어의 말과 관련된 날짜 있는 기록을 찾아 메시지에 붙여서, AI가 지어내지 않고 기록대로 말하게 해요. 아직 일어나지 않았거나 아직 연기하지 않은 인물과 사건은 "이 시점에는 아무도 모른다. 지어내지 말 것"이라는 경고로 바뀌어요.

막아 주는 것은 "다른 시대의 인물과 사실이 뒤섞이는 일"이에요:

- 플레이어가 이른 시대를 골랐는데 나중에 등장하는 인물의 이름이 나오면 → 경고 "이 시점에는 존재하지 않음".
- 이미 죽은 인물 → 경고 "죽었음. 등장시키지 말 것".
- 이야기 후반에 밝혀지는 사건을 물으면 → 그 자리의 모두가 들어 본 적 없는 척해요. 스포일러도 창작도 없어요.
- 실제로 일어난 일을 물으면 → 해당 기록을 그대로 붙여 AI가 기록대로 말해요.

경고와 「불러낼 수 있는 인물 목록」도 같은 `secret`·`prog` 게이트를 거쳐요. 아직 연기하지 않은 사망 소식은 경고에 원문으로 나오지 않고(그 인물에게 보이는 다른 기록이 없으면 「아무도 모른다」만 나와요), 기록이 전부 잠긴 인물은 목록에 오르지 않아요.

![아직 연기하지 않은 일을 물으면, 화면이 「아무도 모른다」는 경고를 붙여요](media/cover.webp)

*아직 연기하지 않은 일을 물으면, 화면이 「아무도 모른다」는 경고를 붙여요*

## 설치

```sh
hearthroom component add community/chronicle-lookup --dir my-game
hearthroom media manifest my-game
```

## 데이터 형식

```js
{
  home: "북경계",          // 기본 세계（플레이어가 다른 세계를 지명하지 않으면 여기）
  open: 1,                 // 오픈 월드: 명단 줄을 찍지 않고, 해당 없음이면 빈 문자열
  worlds: [{
    name: "북경계",
    now: { y: 9, d: 120, m: 540 },     // 이 세계의 「현재」: 연도·통산일·분
    records: [{
      id: "r1", src: "1막",
      who: ["청천"],
      text: "청천이 설원에서 아교를 구했다",
      when: { y: 1, d: 91 },
      secret: 1,                          // 선택: 은폐 중이면 밝혀질 때까지 주지 않음
      prog: { arc: "본편", act: 2, i: 3 } // 선택: 진행 게이트——연기한 만큼만 줌
    }],
    bans: [{ who: "주대해", from: { y: 2 }, to: { y: 5 }, hide: 0 }],  // 선택: 작가 제외
    dict: { "침항의 밤": { type: "event", name: "침항의 밤", arc: "본편", act: 3 } }
  }],
  rels: [{ world: "북경계", a: "청천", rel: "스승", b: "아교", prog: { arc: "본편", act: 2, i: 3 } }]  // 선택: 인물 관계——사제의 연을 맺는 장면을 연기해야 줌
}
```

`rels`의 각 관계에는 `from`／`to`(달력 기간: 시작 전이나 끝난 뒤에는 주지 않음)뿐 아니라 `prog`(기록의 `prog`와 같은 형태)도 쓸 수 있어요. 그 사건을 연기해야 관계가 성립하며, 사제의 연·절교·결혼처럼 이야기가 움직이는 관계에 써요. `sceneNote`에 `prog`를 넘기지 않으면 「아직 연기 전」으로 봐요.

### 선택 필드: 증거 등급·출생·속성 변화

```js
{ id: "r2", src: "잡담", who: ["청천"], text: "청천이 철 상자를 바다에 버렸다", when: { y: 2 },
  cred: "belief", by: "아교" },          // 선택: 누군가의 짐작. cred 없음＝사실
{ id: "r3", src: "부두", who: ["주대해"], text: "주대해가 침항의 밤에 죽었다", when: { y: 3 }, died: ["주대해"],
  cred: "hearsay", by: "부두 일꾼" },    // 선택: 소문. 이 사망 소식은 치지 않음
{ id: "r4", src: "2막", who: ["소석"], text: "소석이 태어났다", when: { y: 6 },
  born: ["소석"] },                      // 선택: 누구의 출생 기록인지（이름은 who에도 적어요）
{ id: "r5", src: "3막", who: ["아징"], text: "아징이 환생했다", when: { y: 4 },
  set: { 성별: "여", 나이: 70 } }        // 선택: 이 기록부터 적용되는 속성. 뒤 기록이 덮어써요
```

- `born`: 태어나는 해보다 앞서 이름이 나오면 첨부에 이렇게 적혀요（`lang: 'en'`）: "Xiaoxi is born at year 6; it is now year 5. Xiaoxi has not been born yet: this person must not appear, be mentioned or be known, and even their parents do not know the name yet." "아직 등장 전"보다 한 단계 더 앞이라, 태어나기 전에는 이름조차 없어요.
- `set`: 그 자리에 있는 사람（`here`）에게 set 값이 있으면 한 줄이 더 붙어요: "Acheng right now: 성별: 여, 나이: 70. When a character entry disagrees, this line wins." 키 이름은 작성한 언어 그대로이고 번역하지 않아요. 값은 그 기록의 `who` 전원에게 적용되니, `who`에는 실제로 바뀐 사람만 적으세요.
- `when`은 `{ y }`만 적어도 돼요. 플레이 중 `add`한 기록에 `things`가 있으면 그 물건 이름도 검색돼요.

## 소문과 짐작

기록의 확실성은 세 등급이에요.

| 작성 | 뜻 | AI가 보는 것（`lang: 'en'`） |
|---|---|---|
| `cred` 없음 | 사실 | 원문 그대로 |
| `cred: "belief"`＋`by` | 누군가의 짐작 | 원문 앞에 "[what 아교 believes, not necessarily true]"（`by` 없음: "[what someone believes, not necessarily true]"） |
| `cred: "hearsay"`＋`by` | 소문·전해 들은 말 | 원문 앞에 "[rumor spread by 부두 일꾼, unverified]"（`by` 없음: "[rumor, unverified]"） |

**철칙: 상태를 바꾸는 건 사실뿐이에요.** 소문 속 사망 소식（`died`＋`cred: "hearsay"`）은 "이미 죽었다"는 강한 경고를 띄우지 않고, 그 인물은 부를 수 있는 명단에 그대로 남아요. 소문 속 연도도 그 인물의 시대로 치지 않아요. 짐작과 소문은 표시만 붙고, 생사·등장·시대·출생·속성은 모두 사실 기록만으로 판정해요. `cred`가 없는 기존 데이터의 동작은 전혀 바뀌지 않아요.

## 최소 예제

아래는 `assets/game/main.mjs`의 전체 내용이에요. 그대로 복사하면 돼요. 실행에 필요한 `rules.json`과 `welcome.md` 작성법은 [턴 단계와 재사용 대기](../game-fsm/README.ko.md)의 최소 예제를 보세요. 「What did Harell do?」라고 입력하면 해당 기록이 말 뒤에 붙어요.

```js
export async function start({ sdk, use }) {
  const { createWorlds, sceneNote } = await use('chronicle-lookup');

  // 자신의 기록으로 바꾸기
  const DATA = {
    home: 'Northreach',
    open: 1,
    worlds: [{
      name: 'Northreach',
      now: { y: 9, d: 120 },
      records: [
        { id: 'r1', src: 'act1', who: ['Harell'], text: 'Harell found the iron box in the boathouse', when: { y: 1, d: 91 } },
      ],
    }],
  };
  const M = createWorlds(DATA, { lang: 'en' });   // 한 번 만들어 계속 사용
  // 선택 사항인 동명이인 판별(설치하지 않았다면 넘기지 않음. 내장 사본이 대신 동작):
  // createWorlds(DATA, { net: await use('same-name-characters'), lang: 'en' })

  sdk.stage.open('full');
  const root = sdk.stage.el();
  root.innerHTML = '<p><input aria-label="What you say" style="min-height:44px;width:60%"> <button style="min-height:44px">Send</button></p><pre style="white-space:pre-wrap"></pre>';
  const [input, button, shown] = root.querySelectorAll('input, button, pre');

  button.onclick = async () => {
    const said = input.value.trim();
    if (!said) return;
    button.disabled = true;
    const note = sceneNote(M, { said, here: [] });   // 보낼 때마다 먼저 첨부문 계산
    const text = said + (note ? '\n' + note : '');
    try {
      await sdk.message.send(text);
      input.value = '';
      shown.textContent = text;   // 데모용 표시
    } catch (error) {
      shown.textContent = `Not sent: ${error.message}`;
    } finally {
      button.disabled = false;
    }
  };
}
```

`sceneNote`에는 `loc`(현재 위치)와 `prog`(이번 플레이의 진행도, 예: `{ main: { act: 2, i: 3, st: 'res' } }`)도 넘길 수 있어요. 빈 문자열은 붙일 것이 없다는 뜻이에요.

## API

- `createWorlds(data, opts?)` → 다중 세계 연표. `opts.net`은 아래 참고.
- `sceneNote(M, { said, here, loc, prog })` → 보내기 전에 붙일 문자열. 해당 없으면 `""`.
- `createChronicle()` → 단일 세계 코어（`build`, `add`, `query`, `at` 등）. 세계가 하나면 바로 사용.
- `lang`(`opts`에 지정) → AI에게 주는 첨부문의 언어: `zh-Hant`(기본), `zh-Hans`, `en`. 첨부문 언어는 지금 이 세 가지뿐이에요. 일본어·한국어 카드에는 `en`을 권해요.

## 동명이인 판별（선택）

여러 세계에 같은 이름의 인물이 있을 때（두 세계에 「청천」이 있는 경우 등）, 누구를 말하는지는 판별 컴포넌트에 맡겨요. 기본 사본을 내장하고 있지만 `community/same-name-characters`를 쓰려면 넘겨 주세요:

```js
const net = await use('same-name-characters');
const M = createWorlds(DATA, { net });
```

（컴포넌트는 ES 모듈이라 전역을 설정하지 않으므로, 넘기는 것이 유일한 연결이에요.）넘기지 않으면 내장 사본이 같은 동작을 해요.

## FAQ

**「아무도 모른다」경고가 은폐 중인 비밀을 들키게 하지 않나요?** 아니요. `secret: 1` 기록은 조용히 제외되고, 비밀이 있다는 힌트도 내지 않아요.

**넓은 질문 하나로 첨부가 터지지 않나요?** 아니요. 문장 일치 최대 5건, 장면 관련 최대 3건, 본문 약 650자에서 끊고, 넘치면 "어느 하나를 물으면 그것을 찾아보겠다"로 맺어요.

**`set`은 어디에 쓰나요?** 환생, 성별 전환, 회춘처럼 도중에 바뀌는 설정이에요. 인물 항목에는 예전 모습이 적혀 있어도 AI는 지금 값을 받고, "this line wins"（이 줄이 우선）가 함께 붙어요.

**플레이 중 새로 일어난 일은 어떻게 기록에 들어가나요?** 기본 세계에 `Ch.add(C, record)`. 바로 검색돼요.

**기록에 `prog`(이야기 진행도)가 있으면 조회할 때 무엇을 넘기나요?** `sceneNote`를 부를 때마다 `prog`도 넘기세요. 넘기지 않은 호출은 모두 「아직 연기 전」으로 보고, `prog`가 있는 기록은 한 건도 주지 않아요. 의도된 동작이라, 빠뜨려도 스포일러가 새지 않아요. "아무도 모른다" 경고는 그 인물의 볼 수 있는 기록이 하나도 없을 때만 나와요. 한 건이라도 해금되어 있으면 경고는 나오지 않고, 아직 잠긴 기록은 그냥 주지 않아요. `rels`도 같은 `prog` 게이트를 따라요.

`prog`는 두 가지 형태로 쓸 수 있고 섞어 써도 돼요. `{ 줄거리이름: { act, i } }`는 원래 세계(`home`)의 진행도이고, `{ 세계이름: { 줄거리이름: { act, i } } }`는 지정한 세계의 진행도예요. 진행도를 주지 않은 세계는 「아직 연기 전」으로 봐서, 그 세계의 `prog` 달린 기록은 한 건도 주지 않아요. 아래 블록을 통째로 복사하면 되고, 주석이 출력 결과예요:

```js
const { createWorlds, sceneNote } = await use('chronicle-lookup');

const M = createWorlds({
  home: '북경계',
  open: 1,
  worlds: [
    { name: '북경계', now: { y: 9, d: 120 }, records: [
      { id: 'a1', src: 'act2', who: ['청천'], text: '청천이 철 상자를 찾았다', prog: { arc: '본편', act: 2, i: 3 } },
    ] },
    { name: '남해', now: { y: 500, d: 1 }, records: [
      { id: 'b1', src: 'side2', who: ['등아'], text: '등아가 등대를 이어받았다', prog: { arc: '외전', act: 2, i: 0 } },
    ] },
  ],
});

const said = '청천이랑 남해의 등아는 뭘 했어?';
const seen = (prog) => {
  const note = sceneNote(M, { said, here: [], prog });
  console.log(note.includes('청천이 철 상자를 찾았다'), note.includes('등아가 등대를 이어받았다'));
};

seen();                                                  // false false  진행도 없음
seen({ '본편': { act: 2, i: 3, st: 'res' } });          // true false   원래 세계만
seen({                                                    // true true    두 세계 모두
  '본편': { act: 2, i: 3, st: 'res' },
  '남해': { '외전': { act: 2, i: 0, st: 'res' } },
});
```

## 테스트

```
node test/chronicle-lookup.test.mjs
```
