# 대사 컷별 리더

`community/beat-pager`는 스트리밍 중인 긴 AI 답변을 화자, 표정, 장면 헤더가 담긴 한 컷씩의 대화창으로 자동 분할해요. 플레이어는 한 번 탭해 현재 컷을 바로 완성하거나 다음 컷으로 넘기고, 이전 컷 되돌아보기와 자동 넘김을 쓸 수 있으며, 스트리밍이 이어져도 읽던 위치가 초기화되지 않아요.

파싱된 모든 텍스트는 `textContent`로만 렌더링해 HTML을 실행하지 않으며, 대화 화면의 라이트·다크 테마와 5개 언어(`zh-Hant`, `zh-Hans`, `en`, `ja`, `ko`)를 기본 지원해요.

**언제 쓰나요**: 비주얼 노벨(ADV)이나 스토리 중심 텍스트 어드벤처 카드에서 긴 AI 답변을 한 컷씩 읽기 좋게 보여 주고, `community/adv-kit`에 장면·표정 이벤트를 연결할 때 적합해요. 일반 채팅 말풍선 그대로 읽는 카드라면 이 컴포넌트가 필요 없어요.

![community/beat-pager로 렌더링한 대사 컷별 대화창 화면](media/preview.webp)

*`community/beat-pager`로 렌더링한 대사 컷별 대화창(이전 대사 흐림 표시, 화자 배지, 표정 태그 포함)*

## 설치

```sh
hearthroom component add community/beat-pager --dir my-card
hearthroom media manifest my-card
```

둘째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `beat-pager`)을 지정하세요.

## 최소 예제

```js
const { createBeatPager, toAdvKitStep } = await import(url('beat-pager'));

const pager = createBeatPager({
  sdk,
  parser: {
    speakers: ['앨리스', '밥'],
    expressions: ['normal', 'smile', 'surprised'],
    expressionAliases: { 미소: 'smile', 놀람: 'surprised' },
    sceneKeys: { 찻집: 'teahouse' },
  },
  onBeat: (beat, meta) => {
    // community/adv-kit와 함께 쓸 때:
    // director.step(toAdvKitStep(beat), () => drawSprite(beat.speaker, beat.expr));
  },
  onEnd: () => {
    choicesPanel.hidden = false;
  },
});

const unmount = pager.mount(document.querySelector('#dialogue-slot'));
const unbind = pager.bindSdk(sdk);

// 떠날 때 정리:
// unbind(); unmount(); pager.dispose();
```

## API

### `createBeatPager(options)`

대사 컷별 리더를 만들고 동결된 컨트롤러를 반환해요.

| 옵션 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `sdk` | 아니오 | `null` | 플레이어 언어를 자동 감지하는 데 사용 |
| `locale`, `copy` | 아니오 | 자동 | 언어 고정 또는 `BEAT_TEXT` 문구 재정의 |
| `parser` | 아니오 | `{}` | `parseBeatScript`에 전달할 파싱 옵션(`speakers`, `expressions`, `expressionAliases`, `sceneKeys` 등) |
| `speakerColors` | 아니오 | `{}` | 화자 이름표 색상 매핑 |
| `backlogLines` | 아니오 | `2` | 현재 컷 위에 흐리게 유지할 이전 컷 수(`0`이면 단일 창) |
| `charsPerSecond` | 아니오 | `36` | 타자기 출력 속도(동작 줄이기 설정 시 즉시 전체 표시) |
| `autoPlayDelayMs` | 아니오 | `1400` | 자동 넘김 시 컷 사이의 대기 밀리초 |
| `reducedMotion` | 아니오 | `'auto'` | `'auto'`일 때 `prefers-reduced-motion`을 따름 |
| `onBeat(beat, meta)` | 아니오 | — | 컷이 바뀔 때 호출(기록 재방문 시 `meta.animate === false`) |
| `onEnd(meta)` | 아니오 | — | 완료된 답변의 마지막 컷을 다 읽었을 때 호출 |

### 메서드 및 순수 함수

| 멤버 | 설명 |
|---|---|
| `mount(container)` | `container`에 대화창과 조작 바를 그리고 해제 함수를 반환 |
| `bindSdk(sdk, options?)` | `message:stream`/`message:done` 및 `conversation:switch` 초기화를 자동 연결 |
| `setPage(key, text, { complete?, startAt?, history? })` | 텍스트 공급. 같은 `key`는 위치를 유지한 채 꼬리에 추가, `history: true`는 애니메이션 생략 |
| `next()` / `advance()` | 출력 중이면 현재 컷 완성, 완료 상태면 다음 컷으로 이동 |
| `prev()` / `goTo(index)` / `skipToEnd()` | 이전 컷, 지정 컷, 마지막 컷으로 이동(애니메이션 재생 안 함) |
| `setAutoPlay(enabled)` / `toggleAutoPlay()` | 자동 넘김 제어 |
| `finishTyping()` / `reset()` / `dispose()` | 즉시 완성, 상태 초기화, 타이머 정리 |
| `parseBeatScript`, `stripBody`, `normalizePunct`, `splitSpeechBody`, `splitLongProse`, `parseSceneHeader`, `toAdvKitStep`, `createBeatPagerCore` | 관용 파서와 헤드리스 상태 머신 |

## 자주 묻는 질문

**스트리밍이 갱신될 때마다 첫 컷으로 돌아가나요?**
아니요. 같은 메시지 `key`로 `setPage`를 호출하면 새로 완성된 컷만 뒤에 붙이고 현재 읽던 위치는 그대로 유지해요.

**등록되지 않은 단역이나 닫는 따옴표 뒤의 지문은 어떻게 처리되나요?**
표정이나 콜론이 있는 미등록 화자도 `knownSpeaker: false`로 정상 파싱해 이름표를 띄울 수 있고, 닫는 따옴표 뒤의 지문은 자동으로 다음 컷으로 분리돼요.
