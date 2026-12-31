# 캐릭터 인지와 전언

누가 무엇을 알고, 누구에게 들었으며, 어떻게 기억하고 믿는지 기록하고, 그 캐릭터가 들은 내용만 AI에 전달합니다.

`community/character-knowledge`는 의존성이 없는 순수 JSON 데이터 라이브러리입니다. 실제로 나온 말과 각 캐릭터의 개인 메모를 분리해 저장하며, 잘못 들은 내용, 의도적 거짓말, 다단계 소문 변형, 복수 출처 교차 확인, 중간 취소가 가능한 예약 전달을 다룹니다. 게임 규칙, 객관적 진실, UI, 저장 입출력은 작품이 직접 제어합니다.

**언제 쓰나요**: 추리 심문, 궁중 암투, 상단 정보전, 마을 소문, 은밀한 제보처럼 캐릭터마다 기억하는 버전과 믿는 정도가 다를 때 사용합니다. 같은 채널의 모든 캐릭터가 완전히 똑같은 객관 로그를 본다면 `community/multi-context-table`만으로 충분합니다.

![저택 예제에서 세 캐릭터가 같은 밤에 대해 서로 격리된 기억과 입장을 갖는 모습.](media/cover.webp)

*저택 예제에서 세 캐릭터가 같은 밤에 대해 서로 격리된 기억과 입장을 갖는 모습.*

## 설치

```sh
hearthroom component add community/character-knowledge --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/character-knowledge@1.0.0/dist/index.mjs`

매니페스트 로더에서 짧은 에셋 키로 매핑해 `url(...)`에 넘기면 버전이 올라가도 한 곳만 고치면 됩니다.

## 최소 예제

가장 단순한 게임은 `createKnowledge`, `record`, `knownBy` 세 이름만 알면 됩니다.

```js
const { createKnowledge } = await use('character-knowledge');

const know = createKnowledge();
know.record({ by: 'lin', to: 'chen', text: '북쪽 다리가 오늘 다시 열렸다.' });

know.knownBy('chen'); // [{ id: 1, text: '북쪽 다리가 오늘 다시 열렸다.', from: 'lin', origin: 'lin', stance: 'heard', ... }]
know.knownBy('zhou'); // [] — 저우는 듣지 못했으므로 비어 있음
```

## API

| 메서드 | 용도 |
|---|---|
| `createKnowledge(options?)` | 새 순수 JSON 상태를 만들거나 저장된 `state`에 연결(`limits`, `onReceive`, `onRehear` 선택). |
| `record(input)` | 새 주장·목격을 기록(`by`, `to`, `text`, 선택적으로 `tags`, `byStance`, `derivedFrom`, `ref`, `due`, `perceived`, `revealAudience`). |
| `share(claimId, to, opts?)` | 기존 주장을 다른 캐릭터에게 즉시 전달(`onRehear`로 제2 출처 재청취 처리)하거나 `due`로 예약 전달. |
| `deliver(now, opts?)` | 기한이 된 예약 전달을 결정적 순서로 실행하고, 오래된 비고정 메모를 만료시키며 참조 없는 주장을 정리. |
| `cancelPending(filter?)` | `seq`, `claimId`, `to`, `via`, `from` 조건으로 미전달 예약을 취소. |
| `updateNote(actor, claimId, patch)` | 한 캐릭터의 `stance`, `origin`, `read`, `pinned`, `perceived`(`null`이면 원문 복원), `perceivedTags`, `perceivedMeta`, `with`를 갱신. 듣지 못한 항목이면 `false`. |
| `forget(actor, claimId?)` | 메모 1건(`pinned` 포함)을 삭제하거나 퇴장 캐릭터의 전체 메모와 예약을 비우고 참조 없는 주장을 정리. |
| `knownBy(actor, query?)` | **AI 입력용 유일한 읽기 창구.** `actor`가 들은 항목만 반환하며 `tags`(하나라도 일치), `allTags`(모두 일치), `stances`, `excludeStances`, `unreadOnly`, `sort`(`'recent'` 또는 `'unread-first'`), `limit` 지원. |
| `whoKnows(claimId, filter?)` | **게임 규칙 전용.** 현재 이 메모를 가진 캐릭터와 입장을 조회. AI에 직접 넣지 마세요. |
| `trace(claimId)` | **게임 규칙 전용.** `derivedFrom`을 따라 변형 경로를 역추적. AI에 직접 넣지 마세요. |

## FAQ

**왜 객관적 진위 `truth` 필드가 없나요?** 진실은 게임 자체 상태(또는 서버 측 `context-kit` 심판 preset)에 보관하세요. 라이브러리에 진실이 없으므로 `knownBy`가 진실을 돌려주는 일도 없습니다.

**`stance`에 항목을 자동으로 숨기는 특수 키워드가 있나요?** 없습니다. 기본값 `'know'`(발화자)와 `'heard'`(청취자) 외에는 모두 일반 문자열이며, `'refuted'`나 `'fabricated'`로 바꿔도 자동으로 숨겨지지 않습니다. 걸러내야 할 때만 `knownBy`에 `excludeStances`를 넘기세요.

**잘못 들은 메모나 전달에서 선택 필드를 빠뜨리면 누설되나요?** 기본적으로 안전하게 닫힙니다. `perceived`가 있는데 `perceivedTags`를 생략하면 `tags`는 빈 배열이 되고, `perceivedMeta`가 없으면 원래 `meta`도 숨겨집니다. 전언(`derivedFrom` 또는 원 발화자가 아닌 `share`)에서 `origin`을 생략하면 `origin: null`이 되며, 동석자 `with`도 `revealAudience: true`나 `with`를 명시하지 않으면 기록되지 않습니다.

**저장을 64 KiB 이내로 유지하려면 어떻게 하나요?** `limits: { maxNotes, maxAge }`로 오래된 잡담을 자동 정리하고, 퇴장한 캐릭터는 `forget(actor)`로 비우며 핵심 단서만 `pinned: true`로 고정하세요. 모두가 당연히 아는 세계 사건은 캐릭터별 메모로 복제하지 말고 일반 게임 상태에 두세요.

**이 컴포넌트를 쓰면 AI가 비밀을 말해 버리는 일이 없어지나요?** 아니요. 이 컴포넌트가 관리하는 것은 `knownBy()`가 돌려주는 내용뿐입니다. 캐릭터 설정, 월드북, 공용 프롬프트, 같은 대화 기록에 적힌 내용은 그 캐릭터도 볼 수 있고, AI가 우연히 맞힐 수도 있습니다. 비밀은 그런 곳에 적지 말고, 절대 드러나면 안 되는 내용은 게임 규칙에서 확인하세요.
