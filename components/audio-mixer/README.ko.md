# 오디오 믹서

Web Audio 위에서 녹음된 배경음악, 여러 환경 루프, 단발 효과음을 함께 믹싱합니다. 모바일 첫 탭 잠금 해제, 겹침 없는 장면 페이드 전환, 우선 효과음 재생 시 배경음 자동 낮춤(덕킹), 탭 전환 시 즉시 음소거, 퇴장 시 깔끔한 리소스 정리까지 처리해요.

재생과 디코딩 버퍼만 맡고 게임 상태와 에셋 목록, 장면 전환 규칙은 카드나 엔진에 남깁니다. `game-core`의 `assets.audioBytes`를 그대로 연결해 다운로드와 해제를 공유할 수 있고, `game-core` 없이 단독으로 쓰거나 엔진이 이미 가진 `AudioContext`와 출력 노드를 넘겨 연결할 수도 있어요.

**이럴 때 쓰세요**: MP3·OGG·WAV 같은 녹음 파일을 쓰면서 장면 전환 페이드, 다중 환경음, 덕킹이 필요할 때 적합합니다. 파일 없는 코드 효과음은 `community/sfx-synth`를 쓰세요.

![오디오 믹서 버스 라우팅, 크로스페이드, 덕킹, 생명주기 개요](media/cover.webp)

*`community/audio-mixer` — 버스 믹싱, 장면 크로스페이드, 우선 덕킹, 탭 전환 음소거.*

## 설치

```sh
hearthroom component add community/audio-mixer --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/audio-mixer@1.0.0/` → `use('audio-mixer')`

버전이 올라가도 코드를 고치지 않도록 `use('audio-mixer')`나 짧은 에셋 매니페스트 키로 불러오세요. 오디오 파일을 추가하거나 바꾼 뒤에는 `hearthroom media manifest my-game`을 다시 실행합니다.

## 최소 예제

### `game-core`와 기존 엔진 `AudioContext` 함께 쓰기

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  assets: game.assets,                     // game-core의 audioBytes / releaseAudio 공유
  audioContext: threeCtx.listener.context, // 선택: 기존 엔진 AudioContext 공유
  destination: threeCtx.listener.gain,     // 선택: 엔진 출력 노드로 연결
  volumes: { music: 0.7, loops: 0.6, effects: 0.9 },
});

const ac = new AbortController();
mixer.attachUnlock(stageEl, ac.signal);
mixer.attachLifecycle({ sdk, signal: ac.signal });

mixer.setScene({
  music: 'harbor-theme',
  loops: ['sea-wind', 'rain'],
  preload: ['bell', 'coin'],
});

// 배경음악과 환경 루프를 잠시 낮추고 재생이 끝나면 부드럽게 복구해요
mixer.play('bell', { priority: true });

// 퇴장 시: 믹서 노드만 정리하고 외부 AudioContext는 닫지 않아요
sdk.on('dispose', () => {
  ac.abort();
  mixer.dispose();
});
```

### `game-core` 없이 단독 사용

```js
const { createAudioMixer } = await use('audio-mixer');

const mixer = createAudioMixer({
  fetchBuffer: (key) => fetch(url(`audio/${key}`)).then((r) => r.arrayBuffer()),
});
const ac = new AbortController();
mixer.attachUnlock(document, ac.signal);
mixer.attachLifecycle({ signal: ac.signal });
mixer.setScene({ music: 'tavern', loops: ['hearth'] });
```

## API

### `createAudioMixer(options)`

| 옵션 | 기본값 | 설명 |
|---|---|---|
| `assets` | `null` | `game-core` 에셋 객체(`audioBytes`, `releaseAudio` 사용, 구버전은 `url` 폴백). |
| `fetchBuffer` / `load` | `null` | 단독 사용 로더 `(key) => Promise<ArrayBuffer \| TypedArray \| AudioBuffer>`. |
| `buffers` | `null` | 미리 디코딩한 `AudioBuffer` 맵 또는 객체. |
| `tracks` | `null` | 키별 설정: `{ gain?, loopStart?, loopEnd?, offset?, duration? }`. |
| `audioContext`, `destination` | 첫 해제 시 생성 | 기존 `AudioContext`와 출력 노드. 호출자가 소유권을 유지하며 `dispose()`가 닫지 않습니다. |
| `volumes` | `{ master: 1, music: 0.8, effects: 1, muted: false }` | 버스 볼륨(`0..1`). `loops`를 생략하면 `effects` 볼륨을 따릅니다. |
| `fadeSeconds` | `0.25` | 장면 전환 기본 페이드 시간(초). |
| `duckLevel`, `duckAttack`, `duckRelease` | `0.45`, `0.015`, `0.08` | `priority: true` 재생 중 배경 배율과 낮춤/복구 시간. |
| `maxEffects`, `maxCachedBuffers` | `16`, `64` | 동시 효과음 상한과 디코딩 캐시 상한(현재 장면 키는 보호). |
| `boost` | `1` | 모든 소리를 똑같이 키웁니다(`1..16`, 1이면 그대로). 작게 녹음되어 휴대폰에서 잘 들리지 않는 파일에 적합합니다. |
| `retryBaseMs`, `retryMaxMs` | `1500`, `30000` | 장면 오디오 로드 실패 시 지수 백오프 재시도 범위(ms). 오프라인 연타 없이 자동 복구합니다. |
| `onError` | `null` | `load`, `decode`, `unlock` 오류 콜백 `(error, { key, stage })`. |

### 인스턴스 메서드와 속성

| 멤버 | 설명 |
|---|---|
| `await unlock()` | `AudioContext`를 생성·재개하고 대기 중인 장면을 시작합니다. 실행 중이면 `true`. |
| `attachUnlock(target?, signal?)` | `detach()`·`abort`·`dispose()` 전까지 `pointerdown`·`pointerup`·`touchend`·`keydown`을 유지해 첫 탭과 통화 후 `interrupted` 상태 모두 다음 탭으로 복구합니다. |
| `attachLifecycle({ document?, window?, sdk?, signal? })` | 탭 숨김·`pagehide`·스테이지 닫힘 시 즉시 음소거(`sdk.stage.el()` 속성을 관찰해 플랫폼 복귀 바를 유지하고 재개 시 자동 복구), `online` 시 재시도, `sdk` `dispose` 시 정리합니다. |
| `setScene({ music?, loops?, preload?, fadeSeconds? })` | 새 배경음악 디코딩이 끝날 때까지 이전 곡을 유지한 뒤 동시에 크로스페이드하고(새 곡을 내려받지 못하면 이전 곡을 계속 재생하며 자동으로 재시도, `music: null`은 즉시 페이드아웃), 유지되는 환경 루프를 끊김 없이 diff하며 `preload`를 불러옵니다. |
| `await preload(keys)` | 지정한 키를 미리 불러와 디코딩합니다. |
| `play(key, { volume?, priority?, delay?, rate?, detune?, offset?, duration? })` | 단발 효과음을 재생하고 `{ stop() }`을 반환합니다. 잠금/음소거/미디코딩 상태면 `null`을 반환해요. |
| `setVolumes({ master?, music?, loops?, effects?, muted? })`, `setMuted(bool)` | 볼륨과 음소거를 부드럽게 갱신합니다. 음소거하면 믹서가 만든 `AudioContext`도 쉬게 하여 전력을 아끼고, 해제하면 음악이 같은 위치에서 이어집니다. 외부에서 전달한 것은 계속 작동합니다. |
| `pause()`, `resume()`, `stop({ fadeSeconds? })` | 출력을 일시 정지·재개하거나 모든 소리를 멈추고 현재 장면을 비웁니다. |
| `setBuffer(key, audioBuffer)`, `evict(key)` | 디코딩 버퍼를 직접 등록하거나 제거합니다. |
| `dispose()` | 모든 보이스 정지, 대기 중인 `releaseAudio` 해제, 리스너 제거, 내부 노드 분리, 자체 생성 `AudioContext`만 종료. |
| `unlocked`, `muted`, `paused`, `disposed`, `volumes`, `scene`, `activeVoices`, `cachedKeys`, `context` | 읽기 전용 상태와 진단 정보. |

## 자주 묻는 질문

**모바일에서 첫 탭 전이나 통화 후에 소리가 안 나면 어떻게 하나요?**
모바일 브라우저는 첫 제스처 전까지 Web Audio를 막고 Safari는 통화 뒤 `interrupted`로 바뀔 수 있습니다. `attachUnlock(root, signal)`은 `dispose()` 전까지 유지되므로 첫 탭과 통화 후 모두 다음 탭으로 자동 복구됩니다.

**스테이지를 나갔다가 다시 게임으로 돌아오면 계속 음소거되나요?**
아니요. `attachLifecycle({ sdk, signal })`은 `stage:close` 대신 `sdk.stage.el()`의 `data-stage`를 관찰해 플랫폼의 돌아가기 바를 유지하면서도 닫힐 때 즉시 음소거하고 다시 열릴 때 자동으로 복구합니다.

**Three.js나 Phaser의 `AudioContext`를 넘긴 뒤 `dispose()`를 부르면 엔진 소리도 끊기나요?**
아니요. 외부에서 넘긴 `AudioContext`는 닫지 않고, 믹서 자신의 보이스와 내부 게인 노드만 분리해 정리합니다.

**MP3 루프 이음새에 짧은 공백이 들려요.**
MP3 인코더가 앞뒤에 패딩을 넣기 때문입니다. `tracks: { rain: { loopStart: 0.03, loopEnd: 7.96 } }`처럼 루프 구간을 지정하거나 OGG/WAV를 사용하세요.

**다운로드 중에 장면을 빠르게 여러 번 바꾸면 이전 음악이 겹치지 않나요?**
겹치지 않습니다. `setScene()`마다 세대 번호가 올라가므로 이미 지나간 장면의 늦은 다운로드·디코딩은 재생을 시작하지 않습니다.

**여러 소리가 한꺼번에 나면 소리가 깨지나요?**
아니요. 출력에 상한이 있어 소리가 아무리 겹쳐도 최대 음량을 넘지 않습니다. 효과음에는 별도의 리미터가 있어 큰 효과음이 나도 음악은 거의 작아지지 않습니다. 음악과 환경음이 최대 음량의 89% 미만, 효과음이 70% 미만, 합계가 85% 미만이면 소리는 원래대로 나갑니다. 그보다 큰 효과음은 조금 작아집니다. 리미터 때문에 모든 소리가 6밀리초 늦어지며, 상한은 믹서가 시작되고 0.25초 뒤부터 작동합니다.

**음소거 중에 재생하려던 효과음이 해제 후 한꺼번에 나오나요?**
아니요. 음소거 중에는 `play()`가 `null`을 반환합니다. 믹서가 만든 `AudioContext`에서는 음소거할 때 아직 끝나지 않은 효과음도 그대로 종료됩니다.
