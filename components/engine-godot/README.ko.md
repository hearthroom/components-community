# Godot 4 게임 엔진

이 컴포넌트(`community/engine-godot`)를 쓰면 Godot 4.3 이상에서 싱글 스레드로 웹 내보내기한 게임을 카드 전체 화면에서 실행할 수 있어요. 규칙, AI 차례, 저장은 `official/game-core`가 맡고, Godot 프로젝트는 씬 렌더링과 조작을 담당하며 함께 들어 있는 GDScript 플러그인(Autoload `Hearthroom`)으로 명령과 상태를 주고받아요. 캔버스 크기 조절, 내보낸 파일 주소 연결, 백그라운드 일시 정지, 첫 터치 오디오 잠금 해제, 종료 시 WebGL 2 리소스 정리까지 알아서 처리해요.

Godot의 `.js` 로더, `.wasm`, `.pck`, 오디오 Worklet은 같은 Godot 버전에서 함께 내보낸 파일끼리 짝이 맞아야 해서 이 컴포넌트에는 `.wasm` 본체를 묶지 않고, 내보낸 파일을 카드의 `assets/` 아래에 두도록 구성되어 있어요. 패키지에는 JavaScript 연동 래퍼(`dist/index.mjs`), 스타터 실행 모듈(`dist/templates/starter.mjs`), GDScript 플러그인(`.author/addons/hearthroom/`), 최소 구성의 Godot 4 입문 프로젝트(`.author/templates/starter/godot/`)가 들어 있어요.

**언제 쓰나요**: Godot 4 에디터와 GDScript로 RPG, 탐험 지도, 전술 보드, 인터랙티브 연출 씬을 만들고 캐릭터나 이벤트를 AI 차례와 연결하고 싶은 제작자에게 잘 맞아요. GDScript로 작성하고 **Thread Support**를 끈 싱글 스레드 설정과 **Compatibility** 렌더러로 웹 내보내기한 프로젝트를 지원해요. C# 프로젝트와 멀티 스레드 웹 내보내기는 카드 환경에서 실행되지 않아요. JavaScript로 직접 2D나 3D 화면을 그린다면 `community/engine-phaser`나 `community/engine-three`가 훨씬 가벼워요.

## 설치와 웹 내보내기

게임 기능은 현재 테스트 명단에 있는 계정만 사용할 수 있어요. 전체 공개 소식은 [업데이트 안내](https://sukisuki.ai/updates)에 게시됩니다.

[Hearthroom CLI](https://cli.hearthroom.club/guides/install/) v0.13.36 이상과 [Godot 표준 편집기](https://godotengine.org/download/) 4.3 이상을 사용하세요. **Editor → Manage Export Templates**에서 편집기와 같은 버전의 템플릿을 설치하세요.

**Godot에서 열기 전에 `.author/templates/starter/godot/`을 카드 폴더 밖에 복사하세요.**

```sh
hearthroom auth login
hearthroom card init my-game --language en
hearthroom component add community/engine-godot@1.0.3 --dir my-game
cp -R my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot godot-project
```

일부 파일 관리자에서는 `.author` 폴더가 숨겨집니다. macOS Finder에서 **Command + Shift + .**를 누르면 숨긴 파일을 볼 수 있습니다. Windows PowerShell에서는 아래 복사 명령을 사용하세요.

```powershell
Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.0.3/.author/templates/starter/godot' 'godot-project'
```

`official/game-core`도 함께 설치됩니다. 버전이 표시된 폴더에는 실행용 어댑터와 로컬 편집용 파일이 들어 있습니다. 에셋 목록에는 게임 실행에 필요한 파일만 들어갑니다.

설치된 프로젝트를 바로 열면 `.godot/` 같은 추가 파일 때문에 `component update`가 중단될 수 있습니다. 변경 내용을 보존하려면 설치된 버전 폴더 전체를 카드 폴더 밖으로 옮기세요. `hearthroom component restore my-game`으로 검증된 버전을 복원한 뒤 업데이트하고, 편집은 별도 프로젝트에서 이어 가세요.

내보내기 전에 [Lantern Pier 카드 설정(영어)](STARTER-CARD.md) (영어)에 따라 새 카드를 설정하세요. 게임 선언, 에셋 키, 실행 규칙, AI 컨텍스트를 만듭니다.

1. 기존 프로젝트에서는 컴포넌트의 `.author/addons/hearthroom/`을 프로젝트의 `addons/hearthroom/`에 복사하세요. **Project → Project Settings → Plugins**에서 **Hearthroom Bridge**를 켜면 `Hearthroom` Autoload가 등록됩니다.
2. 프로젝트 설정에서 렌더러를 **Compatibility**(`gl_compatibility`)로 맞추고, 모바일 브라우저와 Safari의 메모리 사용량을 줄이도록 **ETC2/ASTC** VRAM 텍스처 압축을 켜세요.
3. **Web** 내보내기 프리셋을 추가해 **Thread Support**를 끄고(`variant/thread_support=false`) `game.html`로 내보낸 뒤, 생성된 `game.js`, `game.wasm`, `game.pck`(함께 생성된 경우 `game.audio.worklet.js`와 `game.audio.position.worklet.js` 포함)를 카드의 `assets/godot/` 폴더에 넣으세요.
4. 푸시하기 전에 에셋 목록을 갱신하고 카드를 검사합니다.

```sh
hearthroom media manifest my-game
hearthroom game check my-game
hearthroom card check my-game
```

사이트 내 미디어 라이브러리(`library`)와 GitHub 호스팅(`github`) 모두 파일당 100 MiB 이하의 `.js`, `.wasm`, `.pck`를 지원해요. 압축 전 Godot `.wasm` 파일이 약 30 MiB이므로, 용량이 큰 프로젝트는 2 GiB 미디어 라이브러리 한도를 아낄 수 있게 `card.json`에서 `github` 호스팅을 고르는 편이 좋아요. 입문 예제는 CLI가 생성한 에셋 키를 사용합니다. 실행 스크립트를 직접 작성한다면 `dist/index.mjs`에 `engine/godot` 같은 짧은 키를 붙일 수 있습니다.

## 최소 예제

카드 실행 스크립트(JavaScript):

```js
const { createGodotAdapter } = await import(url('engine/godot'));

sdk.stage.open('full');
const adapter = createGodotAdapter({
  sdk,
  files: {
    loader: 'godot/game.js',
    wasm: 'godot/game.wasm',
    pck: 'godot/game.pck',
    worklet: 'godot/game.audio.worklet.js',
    positionWorklet: 'godot/game.audio.position.worklet.js',
  },
  options: {
    onProgress(loaded, total) {
      // 여기서 로딩 진행 막대를 갱신하세요
    },
  },
});
await adapter.mount(sdk.stage.el(), game);
```

`url(key)`는 카드의 에셋 매니페스트에서 주소를 찾는 함수(`game.assets.url(key)` 등)이고, `game`은 `official/game-core`의 `createGame`으로 만든 인스턴스예요. 사용 중인 Godot 버전에서 오디오 Worklet 파일이 나오지 않았다면 `worklet`이나 `positionWorklet`은 생략하세요.

Godot 씬 스크립트(GDScript, 바로 실행 가능한 전체 예제는 `.author/templates/starter/godot/main.gd`에 있어요):

```gdscript
extends Control

func _ready() -> void:
	Hearthroom.events_received.connect(_on_events)
	Hearthroom.state_rebuilt.connect(_on_state_rebuilt)
	Hearthroom.turn_completed.connect(_on_turn_completed)
	_render(Hearthroom.get_state())

func _on_move_pressed() -> void:
	Hearthroom.dispatch("step", {"direction": "north"})

func _on_ask_ai_pressed() -> void:
	Hearthroom.run_turn([{"step": "ask_oracle", "input": {"prompt": "Listen to the harbor bell."}}])

func _on_save_pressed() -> void:
	Hearthroom.checkpoint({"scene": "pier"})

func _on_events(_events: Array) -> void:
	_render(Hearthroom.get_state())

func _on_state_rebuilt(state: Dictionary) -> void:
	_render(state)

func _on_turn_completed(_req_id: String, result: Dictionary) -> void:
	if result.get("ok", false):
		_render(result.get("state", Hearthroom.get_state()))

func _render(state: Dictionary) -> void:
	pass
```

데스크톱 Godot 에디터에서 바로 미리보기로 실행하면 `Hearthroom`이 자동으로 로컬 스텁 모드로 전환되어 웹으로 내보내기 전에 씬과 UI 동작을 먼저 확인할 수 있어요.

## API

### `createGodotAdapter({ sdk, files, options })`

내보낸 파일 키, 환경 SDK, `official/game-core`를 연결한 Godot 컨트롤러를 만들어요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `sdk` | 예 | 종료와 정리 이벤트를 받기 위해 카드 환경에서 전달하는 SDK 객체예요 |
| `files` | 예 | 에셋 매니페스트 키 객체예요. `loader`(`.js`), `wasm`(`.wasm`), `pck`(`.pck`)는 필수이고, `worklet`(`.audio.worklet.js`), `positionWorklet`(Godot 4.8 이상의 `.audio.position.worklet.js`), `extra`(`{ 별칭파일명: 에셋키 }`)는 선택이에요 |
| `options` | 아니오 | 로딩과 실행 설정이에요. `executableName`(기본값 `'game'`), `loadTimeoutMs`(기본값 `120000`밀리초), `muted`(기본값 `false`), `focusCanvas`(기본값 `true`), `onProgress(loaded, total)`, `onPrint`, `onPrintError`, `onContextLost`, `onContextRestored`, `onAudioUnlock`, `engineConfig`를 지정할 수 있어요 |

`dist/index.mjs`는 `computeCanvasMetrics(width, height, devicePixelRatio?)`도 함께 내보내며, `dist/templates/starter.mjs`는 `starterGameDef`, `defaultGodotFiles`, `mountGodotStarter({ sdk, game, files?, options? })`를 내보내요.

### 반환 객체 멤버

| 멤버 | 설명 |
|---|---|
| `mount(el, game, mountOpts?)` | 컨테이너 요소 `el` 안에 캔버스를 만들고 WebGL 2 확인과 에셋 주소 연결을 마친 뒤 Godot를 시작해요. WebGL 2를 쓸 수 없으면 `code: 'webgl2_unsupported'`, 멀티 스레드 내보내기를 불러오면 `code: 'threads_unsupported'` 오류를 던져요 |
| `unmount()` | Godot 종료를 요청하고 이벤트와 주소 연결을 해제한 뒤 WebGL 2 컨텍스트를 정리하고 캔버스를 제거해요 |
| `pause()`, `resume()` | 일시 정지하거나 재개하며 `paused_changed` 시그널로 GDScript에 알려요 |
| `resize()` | 현재 컨테이너 크기에 맞춰 캔버스 크기를 즉시 다시 계산해요(기기 픽셀 비율 최대 `2`, 총 픽셀 수 최대 `2,400,000`) |
| `setMuted(on)` | 음소거 상태를 바꾸고 `muted_changed` 시그널로 GDScript에 알려요 |
| `snapshotTransient()`, `restoreTransient(data)` | `checkpoint` 시 GDScript가 함께 넘긴 임시 화면 데이터를 읽거나 복원해요 |
| `canvas`, `engine`, `paused`, `muted` | 현재 캔버스 요소, Godot 인스턴스, 일시 정지 및 음소거 상태를 읽는 읽기 전용 속성이에요 |

### GDScript `Hearthroom` Autoload

| 메서드 또는 시그널 | 설명 |
|---|---|
| `dispatch(command, args = {}) -> Dictionary` | 플레이어 조작을 `game.dispatch`로 보내고 `{ "ok": true, "events": [...] }` 또는 오류 사유를 돌려줘요 |
| `get_state() -> Dictionary`, `get_turn_no() -> int` | 현재 게임 상태 스냅샷과 차례 번호를 읽어요 |
| `get_locked() -> String`, `get_capabilities() -> Dictionary` | 진행 잠금 사유(잠기지 않았으면 빈 문자열)와 카드에서 켜진 기능 목록을 읽어요 |
| `run_turn(steps: Array) -> String` | 1개부터 16개까지의 AI 단계를 바로 실행하고 `req_id`를 돌려줘요. 진행 상황과 완료 결과는 `turn_step`과 `turn_completed`로 전달돼요. 실제 사용 내역은 카드의 활동 기록에 표시되며, 모델 선택은 전체 화면 제어 막대와 `card.json`의 `model.prefer`가 관리해요 |
| `get_pending()`, `resume_pending(manual = false)`, `cancel_turn()` | 끝나지 않은 차례를 확인하거나, 플레이어가 확인 버튼을 눌렀을 때 `manual = true`로 대조를 이어 가거나, 실행 중인 차례를 취소해요 |
| `checkpoint(transient = {}, label = "") -> String`, `restore() -> String` | 대화 저장 데이터를 기록하거나 불러오며(임시 화면 데이터와 라벨 첨부 가능), 결과는 `save_result`로 전달돼요 |
| `is_web_platform() -> bool`, `is_connected_to_host() -> bool` | 웹 환경에서 실행 중인지와 카드 호스트에 연결되었는지를 확인해요 |
| Signal `events_received(events)`, `state_rebuilt(state)` | 명령 실행으로 이벤트가 나왔을 때나 초기 연결, 불러오기, 되감기, 대화 전환 복원 직후에 발생해요 |
| Signal `turn_step(row)`, `turn_completed(req_id, result)` | AI 단계별 상태 갱신과 전체 차례 완료 시 발생해요 |
| Signal `save_result(req_id, result)` | `checkpoint` 또는 `restore`가 끝났을 때 발생해요 |
| Signal `paused_changed(paused)`, `muted_changed(muted)`, `capability_missing(info)` | 백그라운드 일시 정지, 음소거 전환, 필요한 카드 기능 누락 시 발생해요 |

## 자주 묻는 질문

**왜 C# 프로젝트나 멀티 스레드 웹 내보내기는 쓸 수 없나요?**
Godot 4 공식 웹 내보내기가 C# 프로젝트를 지원하지 않고, 멀티 스레드 웹 내보내기에 필요한 교차 출처 격리(`SharedArrayBuffer`)도 카드 샌드박스에서는 켜져 있지 않기 때문이에요(불러오면 `threads_unsupported` 오류가 나요). Godot 4.3 이상에서 GDScript로 만들고, **Thread Support**를 끈 뒤 **Compatibility** 렌더러로 내보내세요.

**`dispatch`를 거치지 않고 GDScript 변수에만 게임 상태를 두어도 되나요?**
규칙과 공식 상태는 `official/game-core`에 두고, 상태 변경은 모두 `Hearthroom.dispatch(command, args)`로 보낸 뒤 `events_received`와 `state_rebuilt`에서 노드 화면을 갱신하세요. 그래야 로컬 `hearthroom game test` 리플레이와 브라우저 실행 결과가 일치하고, 새로고침이나 대화 전환 뒤에도 진행 상태가 온전히 복원돼요.

**Safari와 모바일 기기에서 멈추거나 메모리가 부족해지는 문제를 막으려면 어떻게 하나요?**
**Compatibility** 렌더러를 쓰고 **ETC2/ASTC** VRAM 텍스처 압축을 켜세요. 긴 배경 음악은 가져오기 설정이나 플레이어 설정에서 `PLAYBACK_TYPE_STREAM`으로 바꾸고 짧은 효과음은 `Sample`로 두면 싱글 스레드 오디오 끊김을 줄일 수 있어요. 처음 불러올 때 약 30 MiB 크기의 `.wasm`을 내려받는 데 몇 초가 걸리므로 `options.onProgress`로 로딩 막대를 보여 주는 편이 좋아요(기본 제한 시간은 120초예요).

**GDScript에서 카드의 비공개 Lorebook, 응답 서식 규칙, 프롬프트를 읽을 수 있나요?**
읽을 수 없어요. Lorebook, 프롬프트, 응답 서식 규칙은 모두 서버에서 조립돼요. 브라우저 안의 브리지 객체는 동결되어 JSON 형식의 명령, 단계 입력, 상태 스냅샷만 주고받으며 원본 `sdk`, `window.parent`, `postMessage`를 GDScript에 노출하지 않아요.

**직접 만든 닫기 버튼으로 전체 화면 게임을 닫았더니 리소스가 정리되지 않아요.**
`sdk.stage.close()`를 직접 호출하면 `stage:close` 이벤트가 전달되지 않아요. `community/game-barrier`의 닫기 버튼을 쓰면 종료 처리와 WebGL 정리까지 함께 실행돼요. 레이아웃이 바뀔 때는 `adapter.resize()`도 호출하세요.
