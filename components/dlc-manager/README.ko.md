# 게임 안 DLC 관리

`community/dlc-manager`는 카드에 공개한 내 DLC를 게임 안에 목록으로 보여 주고, 플레이어가 게임을 떠나지 않고 켜고 끌 수 있게 해 줘요. 페이지를 새로 불러오기 전에 게임을 저장하고, 불러온 뒤에는 보던 화면으로 돌아가 무엇이 바뀌었는지 알려 줘요.

목록에는 카드 작가가 만든 DLC만 나오고, 플레이어가 만든 확장팩은 나오지 않아요. 준비된 목록을 그대로 써도 되고, 상태와 켜고 끄는 기능만 가져와 화면을 직접 그려도 돼요.

**언제 쓰나요**: 캐릭터 팩, 지도, 스토리 같은 DLC를 플레이 중에 찾을 수 있게 하고 싶은 게임에 잘 맞아요. DLC 하나에 들어 있는 세계관 팩만 바꾸려면 `sdk.workshop.packs`를 쓰세요.

![community/dlc-manager로 게임 설정 화면에 표시한 DLC 목록](media/preview.webp)

*`community/dlc-manager`로 게임 설정 화면에 표시한 DLC 목록*

## 설치

```sh
hearthroom component add community/dlc-manager --dir my-game
hearthroom media manifest my-game
```

파일은 `assets/components/community/dlc-manager@<버전>/`에 들어가요. 에셋 매니페스트에서 `dist/index.mjs`에 `dlc-manager` 같은 짧은 키 이름을 붙여 두면 업데이트할 때 코드를 바꾸지 않아도 돼요.

## 최소 예제

```js
const { createDlcManager } = await import(url('dlc-manager'));

const dlc = createDlcManager({
  sdk,
  beforeReload: () => (playing ? game.save.checkpoint() : true),  // 게임 저장. 실패하면 바뀌지 않음
  screen: () => currentScreen,                                    // 작은 JSON 값. 새로 불러온 뒤 그대로 돌려받음
  onResume: (screen) => openScreen(screen),                       // DLC를 바꿔서 방금 새로 불러온 경우
});

await restoreGame();                                              // 직접 작성한 코드: 먼저 저장 데이터를 불러옴
await dlc.load();

// 설정 화면에서:
const remove = dlc.render(document.querySelector('#dlc'));
```

## API

### `createDlcManager(options)`

| 옵션 | 필수 | 설명 |
|---|---|---|
| `sdk` | 예 | 샌드박스에서는 `sdk`, 일반 페이지에서는 `window.stage` |
| `beforeReload({ id, on })` | 예 | 게임을 저장해요. 오류를 던지거나 `false` 또는 `{ ok: false }`를 반환하면 바뀌지 않아요. 플랫폼은 최대 5초까지 기다려요. 게임을 시작하기 전에는 `game.save.checkpoint()`가 저장할 것이 없어 실패를 반환하니, 대신 `true`를 반환하세요 |
| `screen()` | 아니요 | 새로 불러온 뒤 돌아갈 화면을 작은 JSON 값으로 반환해요 |
| `onResume(screen)` | 아니요 | 새로 불러온 페이지에서 목록을 읽었을 때 한 번 호출되고, `screen()`의 값을 받아요 |
| `words(item)` | 아니요 | 공개한 이름이나 소개가 길 때 대신 쓸 `{ name, summary }`를 돌려줘요. `summary: ''`이면 소개를 표시하지 않아요 |
| `locale`, `copy` | 아니요 | 언어를 지정하거나 문구를 바꿔요. `copy: { title: '선단 보급' }`이면 제목이 바뀌어요 |
| `store` | 아니요 | 새로 불러와도 기록을 남기는 `{ get, set, remove }`. Promise가 아니라 결과를 바로 반환해야 해요. 기본값은 이 탭의 `sessionStorage` |

### 메서드

| 메서드 | 설명 |
|---|---|
| `render(container, { heading? })` | 목록을 그리고, 제거하는 함수를 반환해요. `heading: false`면 제목을 숨겨요 |
| `load()` | 목록을 읽어요. 페이지를 시작할 때 호출하세요. `render()`도 호출해요 |
| `set(id, on)` | DLC 하나를 켜거나 꺼요. 클릭 처리 함수 안에서 바로 호출하세요 |
| `getState()`, `subscribe(listener)` | 현재 상태와 변경 알림. `subscribe`는 구독을 해제하는 함수를 반환해요 |
| `dismiss()`, `dispose()` | 결과 알림을 지워요 / 모든 동작을 멈춰요 |

한 페이지에 하나만 만들면 되고, `render()`는 여러 번 호출할 수 있어요.

### 상태

| 필드 | 설명 |
|---|---|
| `phase` | `loading`, `ready`, `error`. 플랫폼에 이 기능이 없으면 `unsupported` |
| `scope` | `chat`: 이 대화만 바뀌어요. `new`: 아직 대화가 없어서 앞으로 시작하는 새 대화에 적용돼요 |
| `canChange` | 로그인하지 않았으면 `false` |
| `items` | `{ id, name, summary, coverUrl, rating, kinds, on, state, costs, reloads, confirm, locked }` |
| `busy` | 바꾸는 중이면 `{ id, on, reloading }` |
| `notice` | 마지막 결과. `{ kind: 'changed', … }` 또는 `{ kind: 'failed', key, … }` |

`createDlcCore`는 `render()`, `locale`, `text`가 없을 뿐 사용법이 같아요. `DLC_TEXT`에는 5개 언어 문구가 들어 있어요.

## 문제가 생겼을 때

무슨 일이 있었는지는 목록이 플레이어에게 알려 줘요. 화면을 직접 만든다면 `getState()`를 읽으세요. 전환이 거절되면 `notice`가 `{ kind: 'failed', key, … }`예요. 연결이 끊긴 경우를 빼면 DLC는 그대로예요.

| 무슨 일이 있었나 | 구분하는 법 | 할 일 |
|---|---|---|
| 저장에 실패했거나 5초를 넘겼어요 | `key: 'save'` | `beforeReload`를 확인하세요. 5초 안에 끝나야 하고, 저장했다면 `false`를 돌려주지 마세요 |
| `set()`을 클릭에서 바로 부르지 않았어요 | `key: 'gesture'` | 클릭 처리 함수 안에서 바로 부르고, 그 앞에서 다른 작업을 기다리지 마세요 |
| AI가 답하는 중이거나 앞선 전환이 끝나지 않았어요 | `key: 'busy_reply'`, `'busy_calls'`, `'busy_set'` | 할 일이 없어요. 플레이어가 나중에 다시 바꿔요 |
| 로그인하지 않았거나 나이를 확인하지 않았어요 | `key: 'login'`, `'adult'` | 할 일이 없어요 |
| 전환 도중 연결이 끊겼어요 | `key: 'network'` | 이미 바뀌었을 수 있으니 실패라고 쓰지 마세요. 다음 `load()`가 목록을 다시 읽어 결과를 확인해요 |
| 페이지는 새로 불러왔지만 DLC가 바뀌지 않았어요 | `key: 'unchanged'` | 할 일이 없어요. 플레이어가 다시 시도할 수 있어요 |
| 목록을 읽지 못했어요 | `phase: 'error'` | `render()`는 ‘다시 시도’ 버튼을 보여 줘요. 화면을 직접 만든다면 `load()`를 다시 부르세요 |
| 이곳에서는 켜고 끌 수 없어요 | `phase: 'unsupported'` | 게임은 그대로 진행하세요. 목록이 대화 페이지 메뉴의 ‘확장팩’을 안내해요 |

## 자주 묻는 질문

**스위치가 없는 DLC가 있는 이유는 뭔가요?**
기본으로 추가되게 설정한 DLC는 대화를 시작한 뒤에만 끌 수 있어요. 그 전에는 스위치 대신 이유를 보여 줘요.

**진행 중인 게임에 영향이 있나요?**
페이지를 새로 불러오므로 저장한 데이터에서 게임을 복원하세요. DLC가 캐릭터 같은 데이터를 제공한다면, 판을 시작할 때 필요한 내용을 게임 상태에 복사해 두세요.

**카드 디자인에 맞추려면 어떻게 하나요?**
목록은 카드의 `--chat-*` 색상을 써요. 스타일은 CSS 레이어 안에 있어서, 카드에서 `.hr-dlc-row` 같은 `.hr-dlc-*`에 쓴 일반 CSS가 우선해요.

**이름과 표지가 없는 DLC가 있는데 오류인가요?**
아니요. 나이를 확인하기 전에는 플랫폼이 두 가지를 알려 주지 않아요. 목록에는 만 18세 이상으로 표시되고, 플레이어가 켤 때 플랫폼이 나이 확인 창을 열어요.
