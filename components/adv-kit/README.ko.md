# 비주얼 노벨 진행 키트

이 컴포넌트(`community/adv-kit`)는 비주얼 노벨이나 스토리 카드에서 AI 대사 주변에 필요한 핵심 부품을 모아 제공해요. 장면 전환 페이드와 암전(장소·일차 자막 포함), 캐릭터 스탠딩의 자동 눈 깜빡임과 말할 때 입 움직임, 장면에 맞춰 바뀌는 배경 음악, 플레이어가 실제로 본 페이지만 기록하는 도감, 그리고 되감기·분기·다중 저장 슬롯·읽은 위치 기억을 다룰 수 있어요.

스토리 파서, 이미지, 텍스트, DOM 렌더링은 카드가 자유롭게 구현하고, 이 키트는 타이밍 제어, 단계 순서, 중복 집계 방지, 오래된 상태 덮어쓰기 방지를 맡아 줘요.

**언제 쓰나요**: AI 응답을 장면, 대사, 시간·장소 헤더로 파싱해 배경과 스탠딩을 곁들여 한 페이지씩 보여 주는 스토리 카드에 잘 맞아요. 되감기, 저장 슬롯, 도감 해금이 필요할 때 특히 유용해요. 코드 규칙이나 점수·AI 턴이 있는 게임은 `official/game-core`, 2D/3D 캔버스 렌더링은 `official/engine-phaser`나 `official/engine-three`를 쓰세요.

![community/adv-kit으로 구성한 장면 헤더, 스탠딩 일러스트, 되감기·저장 바](media/preview.webp)

*`community/adv-kit`으로 구성한 장면 헤더, 스탠딩 일러스트, 되감기·저장 바*

## 설치

```sh
hearthroom component add community/adv-kit --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않으며 모든 모듈이 `dist/index.mjs` 하나에 묶여 있어요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `adv-kit`)을 붙여 두세요.

## 최소 예제

```js
const { createSceneTable, createSceneDirector, createMusicBinding, createRewindHost, createGallery } =
  await import(url('adv-kit'));

const table = createSceneTable({
  backgrounds: { 'cafe@day': url('bg-cafe-day'), 'cafe@night': url('bg-cafe-night'), park: url('bg-park') },
  places: ['cafe', 'park'],
});
const music = createMusicBinding({ scenes: { cafe: 'calm', park: 'bright' } });
music.connect(() => myPlayerAdapter);          // 카드가 작성하는 { unlock(), music(scene, mix), stop() }

const director = createSceneDirector({
  table,
  later: (fn, ms) => setTimeout(fn, ms), cancelLater: clearTimeout,
  paint: (file, ms) => crossfadeBackground(file, ms),
  veil: (on, ms) => setBlackout(on, ms),
  card: (text) => showCaption(text),
  hook: (name, detail) => { if (name === 'scene') music.scene(detail); },
});
// 파싱된 응답의 각 페이지마다 호출:
director.step({ pre: [{ t: 'head', head: { day: 1, place: 'Cafe', time: '20:00' } }, { t: 'scene', key: 'cafe' }], b: beat },
  () => renderDialogue(beat));

// 도감: 완료된 페이지에서 실제로 표시된 그림만 기록해요
const { host, producer } = createRewindHost({ on: (name, cb) => sdk.on(name, cb), isAllowed: (id, actor) => id === 'cg-1' && actor === 'mio' });
const gallery = createGallery(store, [{ id: 'cg-1', actor: 'mio' }], { key: 'gallery' });  // store: { get(key, fallback), set(key, value) }
host.on('performed', (e) => gallery.recordPerformed(e, host.getContext()));
```

## API

모든 생성자는 필수 포트나 옵션이 빠지면 `TypeError`를 던져요.

### 장면과 전환

| 내보내기 | 설명과 주요 매개변수 |
|---|---|
| `createSceneTable(spec)` | 장소와 시간대(`place@time`, `place`)별 배경 표를 만들어요. 필수: `backgrounds`, `places`. 선택: `specials`, `alternates`, `timeWords`, `hourOf`(기본 `clockHour`), `skipOf`, `moodOf` |
| `createSceneDirector(options)` | 장면 전환(첫 장면 즉시 전환, 배경 600 ms 페이드, 장소 이동 암전 500/300/500 ms, 날짜 변경·시간 경과 암전 800/1000/800 ms, 모션 줄이기·빨리 감기 시 자동 단축)과 자막·훅을 조율해요. 필수: `table`, `later`, `cancelLater`, `paint`, `veil`, `card`. 선택: `load`, `apply`, `cardText`, `hook`, `reduced`, `fast`, `hidden`, `durations`, `fallbackFile` |
| `createCoverTransition(options)` | DOM을 생성하는 유일한 부품으로, 오른쪽 아래 건너뛰기 버튼이 있는 전체 덮개를 만들어요(클릭, Enter, Space, Esc로 건너뛰기). 필수: `root`, `label` |
| `transitionCss(config?)` | `createCoverTransition`과 함께 쓰는 CSS 문자열을 생성해요 |
| `DURATIONS`, `clockHour(text)` | 기본 전환 시간 상수와 텍스트에서 `HH:MM` 시간을 추출하는 기본 함수 |

### 스탠딩과 배경 음악

| 내보내기 | 설명과 주요 매개변수 |
|---|---|
| `createSpriteDiff(env?)` | 스탠딩 `<img>` 뒤에 눈 깜빡임·말하기 차분 이미지를 겹쳐요(기본 2.5–5.5초마다 110 ms 깜빡임, 대사 중 115 ms마다 입 전환). `{ bind, unbind, talk, dispose, frame }` 반환 |
| `createMusicBinding(options)` | 장면 변화를 음악 전환으로 연결하고 임시 덮어쓰기(`overlay`)와 첫 탭·키 입력 오디오 잠금 해제를 관리해요. 필수: `scenes`. `connect(load)`로 `{ unlock(), music(scene, mix), stop?() }` 연결 |

### 도감, 전환, 되감기 저장

| 내보내기 | 설명과 주요 매개변수 |
|---|---|
| `createGallery(store, allowedEntries, options)` | 본 CG나 이벤트를 기록해요(최대 64개, 8192바이트, 소문자 ID). 예외 대신 `status`를 반환하며, `store.set`이 Promise를 반환하면 `recordPerformed`도 같은 상태의 Promise를 반환해요(실패 시 `'write-error'`). 목록에서 제거된 ID는 읽을 때 건너뛰지만 저장 데이터에는 남아요. `createRewindHost`의 `performed` 이벤트와 함께 써요 |
| `createSwitch(ports)` | 화면·패널 전환을 관리해요(`createCoverTransition` 연동, 한글 조합 입력 중 오작동 방지). 필수: `has`, `load`, `commit`, `clear` |
| `createRewindHost(options)` | 현재 대화와 응답을 추적해 페이지 표시가 끝나면 `performed` 이벤트를 내보내요. 필수: `on`, `isAllowed` |
| `startIdentitySeed({ archive?, producer, host })` | `archive.list()`에 `isCurrent` 항목이 하나뿐일 때 초기 대화 ID를 채워요 |
| `createViewSync(options)` | 현재 응답의 안정적인 식별 키(`reply-sha256:…` 또는 `opening-sha256:…`)를 계산·동기화해요 |
| `createArchiveSession(host, scope, ports?)` | 저장 슬롯의 `save`(제목 최대 100자), `open`, `start`, `fork`, `rename`, `remove`를 2단계 확인(`prepare` → `confirm`)으로 클릭 이벤트 안에서 동기 호출해요 |
| `createHistoryReader(config)` | 대화 기록을 200건씩(최대 10만 건) 읽어 `reduce`로 상태를 복원하고, 리비전이 바뀌면 1회 재시도해요 |
| `logRows(list, parse, { decodeUser, unitOf? })`, `latestOf(list, parse, maxChars?)` | 백로그 행·칩 목록이나 저장 슬롯 요약(일차, 장소, 시간, 마지막 대사)을 만들어요 |
| `createSlotMeta(store, options)` | 최신 20개 저장 슬롯의 요약 메타데이터를 관리해요(장소·시간 16자, 마지막 대사 40자 제한) |
| `createShardStore(options)` | 장편 진행을 최대 6개 키로 나눠 저장해요(키당 60,000바이트 상한, 회차별 최근 8턴 + 10턴마다 체크포인트 유지). 가득 차면 가장 오래된 회차부터 정리해요 |
| `createReadPosition(options)`, `onLeave(doc, win, fn)` | 최근 20개 응답의 읽은 페이지를 기억하고(6초 정지 시 저장), 화면 숨김·이탈 시 정리를 실행해요 |

## 자주 묻는 질문

**스토리 파서를 직접 만들어야 하나요?**
네. 이 키트는 특정 텍스트 형식을 강제하지 않아요. 카드가 AI 응답을 장면, 헤더, 대사 단위(beat)로 파싱해 `createSceneDirector`와 `logRows`에 넘겨야 해요.

**`official/adaptive-music`을 `createMusicBinding`에 바로 넘길 수 있나요?**
얇은 래퍼가 하나 필요해요. `createMusicBinding`은 `{ unlock(), music(scene, mix), stop?() }` 메서드를 가진 플레이어 객체를 기대해요.

**특정 시간대의 배경 이미지가 없으면 어떻게 되나요?**
`createSceneDirector`가 같은 장소의 다른 시간대 → 그 장소의 아무 이미지 → `fallbackFile` 순으로 자동 대체해요. 모르는 장면 키가 오면 이전 장면을 유지해요.

**스트리밍 중인 이미지가 도감에 미리 등록되거나 중복되지 않나요?**
아니요. `createGallery`는 페이지 표시가 끝나고 대화, 세대, 응답 ID, 캐릭터 허용 목록이 모두 일치할 때만 한 번 기록해요.

**도감, 기록 조회, 분할 저장에서 오류가 나면 게임이 멈추나요?**
멈추지 않아요. `createGallery`와 `createHistoryReader.refresh()`는 예외 대신 상태를 반환해요. `createShardStore`는 용량 오류 시 상한을 줄여(최소 20,000바이트) 재시도하고, 호출 제한 시 5초 뒤 재시도하며 `onWarn`으로 한 번 알려 줘요.

**저장, 불러오기, 새로 시작, 분기 후에는 화면이 어떻게 되나요?**
네 동작 모두 플레이어를 다른 대화로 전환해요. `save`는 지금 대화를 제목과 함께 저장하고 복사본에서 이어서 진행해요. `confirm`이 `status: 'ok'`를 돌려주든, `status: 'stale'`과 `settled: 'resolved'`를 돌려주든 둘 다 성공이에요. 어느 쪽이 오는지는 플랫폼 응답과 전환 중 무엇이 먼저 도착하느냐에 달려 있고, 두 경우 모두 `value`에 플랫폼의 반환값이 들어 있어요. 전환 후 기존 저장 세션은 이전 대화에 묶여 있어 이후 모든 호출에 `stale`을 돌려주고, 패널 표시 상태도 해제돼 있어요. `conversation:switch` 처리에서 기존 세션을 정리하고, 패널을 계속 열어 둘 거라면 패널 표시 상태를 다시 설정한 뒤 새 `createArchiveSession`을 만드세요. 플랫폼은 전환할 때마다 카드 스테이지를 닫고 `stage:close`를 보내니, 같은 처리에서 `sdk.stage.open()`을 다시 호출하세요. 저장 동작은 한 번에 하나만 실행되고 나머지는 `BUSY`로 실패하며, `BUSY`로 거절된 호출도 분당 10회에 포함돼요.
