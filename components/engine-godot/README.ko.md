# Godot 4 엔진

Godot에서 웹으로 내보낸 게임을 카드에서 실행합니다. GDScript로 장면을 그리고 입력을 받습니다. 규칙과 AI 턴, 저장은 `official/game-core`가 처리합니다.

**언제 쓰나요?** — Godot 4.3 이상에서 GDScript와 호환성 렌더러를 쓰는 단일 스레드 웹 게임에 적합합니다. JavaScript로만 만든 게임에는 웹 게임 로더도 쓸 수 있습니다.

![Lantern Pier · Godot 4.8](media/preview.webp)

*Chrome에서 실행한 Lantern Pier 화면입니다(1600 × 900). 로컬 미리보기에서 AI 응답과 저장을 모의 실행했습니다. 실제 휴대폰에서는 테스트하지 않았습니다.*

## 설치

[Godot 표준판](https://godotengine.org/download/), 버전이 같은 웹 내보내기 템플릿, [Hearthroom CLI](https://cli.hearthroom.club/guides/install/), [Node.js](https://nodejs.org/)를 준비하고 빈 폴더에서 시작하세요.

**1. 구성 요소를 설치하고 프로젝트를 카드 폴더 밖으로 복사하기**

```sh
hearthroom card init my-game --language ko
hearthroom component add community/engine-godot@1.2.0 --dir my-game
```

먼저 복사한 다음 Godot에서 복사본을 여세요. 숨김 폴더인 `.author`는 에셋 목록에 들어가지 않습니다. macOS Finder에서 **Command + Shift + .** 을 누르면 보입니다. 다음 두 방법 중 하나로 복사하세요.

```sh
test ! -e godot-project && cp -R my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot godot-project
```

Windows PowerShell

```powershell
if (!(Test-Path godot-project)) { Copy-Item -Recurse 'my-game/assets/components/community/engine-godot@1.2.0/.author/templates/starter/godot' 'godot-project' }
```

**2. Lantern Pier 내보내기**

`godot-project/project.godot`을 열고 **편집기 → 내보내기 템플릿 관리**에서 템플릿을 설치하세요. 프로젝트 안에 `build` 폴더를 만들고 **프로젝트 → 내보내기**에서 Web을 선택하세요. **Thread Support**를 끄고 `build/game.html`로 내보내세요. `godot` 명령을 쓸 수 있다면 원래 폴더에서 아래 명령으로도 내보낼 수 있습니다.

```sh
mkdir -p godot-project/build
godot --headless --path godot-project --export-release Web build/game.html
```

**3. 새 카드에 게임 연결하기**

[setup-lantern.mjs](https://github.com/hearthroom/components-community/blob/main/components/engine-godot/templates/starter/setup-lantern.mjs) 페이지에서 **Download raw file**을 눌러 `my-game`과 같은 위치에 저장하세요. 한 번만 실행하면 로더, WASM, PCK와 생성된 오디오 worklet이 `my-game/assets/godot/`로 복사되고 버전이 고정된 두 구성 요소가 연결됩니다. HTML은 프로젝트에 남겨 두세요.

```sh
node setup-lantern.mjs
hearthroom media manifest my-game
hearthroom game check my-game --offline
hearthroom card check my-game
```

**4. 카드 미리보기**

```sh
hearthroom game preview my-game --serve
```

터미널에 표시된 로컬 주소를 여세요. **Step North**(N)를 누른 뒤 **Ask Oracle (AI)**를 누르세요. 은빛 물고기는 모의 응답이며 크레딧이 들지 않습니다. **Checkpoint**(S)를 누르고 **Saved**가 뜨면 새로고침해서 진행 상황을 확인하세요. **End Run**을 누르면 게임이 끝납니다.

**5. 비공개로 플레이하기**

테스트 명단에 있는 계정만 게임 카드를 올릴 수 있습니다. “찾을 수 없음”이 뜨면 계정의 이용 권한을 확인하거나 [공개 안내](https://sukisuki.ai/updates)를 기다려 주세요. 로그인 후 `hearthroom card push my-game --dry-run`으로 카드 설정을 확인하고 `hearthroom card push my-game`으로 올리세요. [비용 및 공유 방법(영어)](STARTER-CARD.md)

## 최소 예제

직접 만든 프로젝트에서는 `.author/addons/hearthroom`을 `res://addons/hearthroom`에 복사하고 플러그인을 켜세요. 에셋 목록에서 `engine/godot`을 설치된 `dist/index.mjs`에 연결하세요. 같은 빌드의 파일을 사용하고 생성되지 않은 worklet 항목은 빼세요. 아래 예제는 샘플의 game과 SDK를 사용합니다.

```js
const { createGodotAdapter } = await import(game.assets.url('engine/godot'));
const adapter = createGodotAdapter({ sdk, files: {
  loader: 'godot/game.js', wasm: 'godot/game.wasm', pck: 'godot/game.pck',
  worklet: 'godot/game.audio.worklet.js',
  positionWorklet: 'godot/game.audio.position.worklet.js'
} });
sdk.stage.open('full');
await game.save.restore();
await adapter.mount(sdk.stage.el(), game);
```

```gdscript
func _on_step_pressed() -> void:
    Hearthroom.dispatch("step", {"direction": "north"})

func _on_ai_pressed() -> void:
    Hearthroom.run_turn([{"step": "ask_oracle"}])
```

## API

| JavaScript | GDScript |
| --- | --- |
| `game.state` / `game.turnNo` | `Hearthroom.get_state()` / `get_turn_no()` |
| `game.dispatch(cmd, args)` | `Hearthroom.dispatch(cmd, args)` → `events_received` |
| `game.turn.run(steps)` | `Hearthroom.run_turn(steps)` → `turn_step`, `turn_completed` |
| `game.save.checkpoint()` / `restore()` | `Hearthroom.checkpoint()` / `restore()` → `save_result` |
| `adapter.rebuild(state)` | `state_rebuilt` |
| `adapter.pause()` / `resume()` / `setMuted(bool)` | `paused_changed` / `muted_changed` |

진행률은 `options.onProgress(loaded, total)`로 받습니다. `options.loadTimeoutMs` 기본값은 120000밀리초입니다. 레이아웃 변경 후에는 `adapter.resize()`를, 직접 화면을 닫기 전에는 `adapter.unmount()`를 호출하세요.

## 자주 묻는 질문

**화면이 비어 있나요?**

`webgl2_unsupported`라면 WebGL 2 지원 브라우저에서 하드웨어 가속을 켜세요. `threads_unsupported`라면 Thread Support를 끄고 다시 내보내세요. C# 프로젝트는 지원하지 않습니다.

**로드에 실패하면 어떻게 하나요?**

`asset_missing`이면 표시된 에셋 키를, `loader_timeout`이면 로더 경로와 네트워크를 확인하세요. 한 번에 내보낸 파일로 모두 바꾸고 `hearthroom media manifest my-game`을 실행하세요. 파일당 최대 100 MiB입니다.

**업데이트가 왜 멈추나요?**

설치 폴더에서 프로젝트를 열면 `.godot` 캐시가 생깁니다. 변경 내용을 보존하려면 버전 폴더 전체를 카드 밖으로 옮기고 `hearthroom component restore my-game`을 실행한 뒤 업데이트하세요. 이후에는 복사본만 편집하세요.

**“conflicting sources for game-core”가 표시되나요?**

1.0.1 이하에서 업데이트한다면 카드를 백업하고 `community/engine-godot`부터 제거하세요. 다른 구성 요소가 더 이상 사용하지 않으면 `community/game-core`도 제거하세요. 새 엔진을 다시 추가하면 `official/game-core`도 설치됩니다. 시작 규칙의 에셋 키도 갱신하세요.

**휴대폰에서는 무엇을 확인하나요?**

실제 기기에서 터치, 탭한 후의 소리와 새로고침을 확인하세요. 메모리가 부족하면 텍스처를 줄이세요. 편집기에서는 동작을 흉내 내므로 웹 미리보기에서 조작을 시험하세요.

**플레이어가 화면을 닫은 뒤에는 어떻게 다시 돌아오나요?**
입력창 위에 ‘게임으로’ 버튼이 나와요. 누르면 스테이지를 다시 열고 지금 상태로 장면을 다시 그리니 진행 상황은 그대로예요. 다른 대화로 바꾸면 엔진의 버튼은 사라져요. `community/game-barrier`를 쓰면 대화를 바꾼 뒤에도 해당 구성 요소의 버튼만 표시돼요. 카드에 직접 만든 입구가 있거나 스테이지가 닫힐 때 `adapter.unmount()`를 직접 호출한다면 `returnEntry: false`를 넘기세요. ‘게임으로’를 누르면 장면만 다시 만들어지고, `await adapter.mount()` 뒤의 코드는 다시 실행되지 않아요. 게임에 들어올 때마다 필요한 작업은 장면의 `_ready()`에 넣으세요.

**1.1.0에서 업데이트할 때 바꿀 것이 있나요?**
카드에 직접 만든 입구가 있다면 업데이트할 때 `returnEntry: false`를 추가하세요. 그러지 않으면 입구가 두 개 보여요. 다른 카드는 바꾸지 않아도 돼요.
