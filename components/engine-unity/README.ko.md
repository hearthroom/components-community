# Unity 6 게임 엔진

실험 버전입니다. 카드에서 Unity 6 웹 게임을 실행하고 C#으로 AI 차례와 저장을 제어하세요.

**사용 시점** — 단일 스레드 Web 빌드용입니다. JS 게임에는 웹 게임 로더를 쓰세요. Unity 라이선스는 직접 확인하세요.

![Unity 6 게임 엔진](media/cover.webp)

*Unity 6 게임 엔진 · WebGL 2*

로컬 스테이지에서 Chrome 159, Unity 6000.7.1f1, WebGL 2를 사용했습니다. AI와 저장 서비스는 모의 실행했으며 실제 휴대전화에서는 테스트하지 않았습니다.

## 설치

**`.data` 파일은 바로 업로드할 수 있습니다.** Hearthroom CLI 0.13.53 이상을 사용해 1~4단계로 미리 보기를 마친 뒤 평소처럼 올리세요.

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. 프로젝트 내보내기**

구성 요소 폴더에서 예제 프로젝트를 복사하고 Web Build Support를 설치한 Unity 6000.7.1f1에서 여세요. Web으로 전환하고 **Five Stars → Build Web**을 선택해 장면을 만들고 내보내세요.

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**빌드 크기와 로딩**　예제는 Disk Size with LTO, IL2CPP Optimize Size와 High 코드 스트리핑을 사용합니다. 빌드 시간이 길어질 수 있지만 다운로드 크기가 줄어듭니다. 이름으로 불러오는 타입은 보존하고 웹 빌드에서 테스트하세요. 종료할 때 화면 갱신 콜백과 오디오를 해제하려면 웹 플러그인을 포함해 다시 빌드하세요. 로딩 중에는 진행률이 표시되고 실패하면 다시 시도할 수 있습니다. 메모리가 부족하면 다른 탭이나 앱을 먼저 닫으세요. 다시 열 때도 파일 네 개를 모두 다운로드할 수 있습니다. [Unity Web](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/building-distribution/web-optimization/c-sharp)

**2. 로컬에서 플레이하기**

기본 웹 미리보기에는 혼자 즐기는 게임이 두 가지 있습니다. 첫 페이지는 Five Stars이며 `/runner.html`을 열면 측면 액션 예제인 Beacon Run이 나옵니다. 두 게임 모두 AI를 모의 실행하며 저장 내용은 이 탭에서만 유지됩니다.

A와 D 또는 방향키로 이동하고 스페이스로 점프하며 X로 공격하세요. 동시에 누를 수도 있습니다. 터치 화면에서는 왼손으로 이동하고 오른손으로 점프와 공격을 합니다. 빨간 경비병을 쓰러뜨리고 I로 AI에게 불을 켜 달라고 한 뒤 탑까지 달리세요. S로 위치와 경비병 상태를 저장하고 L로 불러옵니다. 위쪽 AI, SAVE, LOAD 버튼도 사용할 수 있습니다.

```sh
cp dist/index.mjs templates/action/definition.mjs templates/action/runner.html Starter/Build/Stars/ &&
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/runner.html
# http://127.0.0.1:8096/
```

**3. 새 카드에 넣기**

아래 `example=templates/action`은 Beacon Run용입니다. Five Stars는 `example=templates`로 바꾸세요. 같은 버전의 시작 파일과 빌드 파일 네 개를 사용하세요.

```sh
example=templates/action
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp "$example/rules.json" my-game/rules.json &&
cp templates/main.mjs "$example/definition.mjs" my-game/assets/game/ &&
mkdir -p my-game/assets/stars &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data my-game/assets/stars/ &&
hearthroom media manifest my-game &&
node -e "const a=require('./my-game/assets/manifest.json').assets; for(const ext of ['loader.js','framework.js','wasm','data']) if(!a['stars/Stars.'+ext]) throw Error('Missing Stars.'+ext)"
```

**4. 카드 미리 보기**

키가 하나라도 없으면 중단하세요. 네 파일 모두 에셋 매니페스트에 들어 있는지 확인하세요. 미리 보기에서 저장, 불러오기, 종료 및 다시 열기를 확인하세요.

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. 체험 카드 올리기**

미리 보기가 정상이라면 비공개 체험 카드를 올리세요. 반환된 링크를 열고 저장한 뒤 다시 열어 진행 상황를 확인하세요.

```sh
hearthroom card push my-game
```

## 최소 예제

직접 만든 게임은 `ai.sukisuki.hearthroom`을 `Packages`에 복사하고 첫 장면이 로드되기 전에 브리지를 여세요.

제공된 시작 파일을 쓰거나 설치된 진입점에 engine/unity 키를 지정하세요. game-core가 규칙과 AI 차례, 저장을 관리합니다. 콜백에서 최신 상태를 읽으세요.

```js
const { createUnityAdapter } = await import(game.assets.url('engine/unity'));
const adapter = createUnityAdapter({ sdk, files: {
  loader: 'stars/Stars.loader.js', framework: 'stars/Stars.framework.js',
  wasm: 'stars/Stars.wasm', data: 'stars/Stars.data'
} });
sdk.stage.open('full');
if (!(await game.save.restore())) await game.save.startNew();
await adapter.mount(sdk.stage.el(), game);
```

```cs
var bridge = Hearthroom.Web.HearthroomBridge.Open();
bridge.Ask("aiCollect", reply => {
    if (reply.ok) { /* update the scene from reply.state */ }
});
```

## API

| JavaScript | C# |
| --- | --- |
| `adapter.mount(target, game)` | `HearthroomBridge.Open()` |
| `game.dispatch(command, args)` | `bridge.Dispatch(command, args, done)` |
| `game.turn.run([{step}])` | `bridge.Ask(step, done)` |
| `game.save.checkpoint()` / `restore()` | `bridge.Save(done)` / `Load(done)` |
| `adapter.resize()` / `pause()` / `resume()` / `unmount()` | `bridge.Changed += OnChange` |
| `options.onProgress(0…1)` / `options.timeoutMs` | `Reply.ok` / `code` / `state` / `rows` |

## FAQ

**터치할 때 왜 SuspendError가 발생하나요?**

Chrome 159에서 Unity 6000.7.1f1 기본 터치 콜백의 오류를 재현했습니다. Five Stars는 `tapOnly`로 클릭을 받습니다. Beacon Run은 `options.controls`로 손가락별 Pointer Events를 추적하고 원본 터치 이벤트를 Unity 콜백에 보내지 않습니다. 둘 다 설정하지 않으면 기본 입력을 유지합니다. 게임 메뉴를 열기 전에 일시 정지하고 닫은 뒤 다시 시작하세요. 누르고 있던 키는 다시 눌러야 합니다.

**소리와 성능은 어떻게 관리하나요?**

처음 화면을 누르거나 키를 누르면 효과음이 켜집니다. 일시 정지하거나 탭이 백그라운드로 가면 음소거되고 종료하면 오디오 리소스를 해제합니다. Update마다 입력을 한 번만 읽고 물리 연산은 Unity에서 처리하며 필요할 때 저장하세요. 실제 기기에서 10분간 플레이해 프레임 시간, 입력 지연, 메모리를 비교하고 필요하면 텍스처 크기와 렌더링 해상도를 줄이세요. [Unity Web Audio](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/develop/audio)

**화면이 비어 있나요?**

WebGL 2를 선택하고 멀티스레드, 압축, 데이터 캐시를 끄세요. 같은 빌드의 파일 네 개를 각각 100 MiB 이하로 준비하세요. 추가 StreamingAssets, .br, .gz, .unityweb은 지원하지 않습니다. [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**휴대폰에서는요?**

iOS Safari 15 이상과 Android Chrome 58 이상에서 실제 기기로 시험하세요. 평소 힙 사용량에 초기 메모리를 맞추고 텍스처와 압축 해제 후 크기를 줄이세요. iframe 안의 IndexedDB에 의존하지 마세요. [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**bridge_unavailable이 표시되나요?**

제공된 웹 페이지나 카드에서 Web 빌드를 실행하세요. 에디터 재생 모드에서는 연결할 수 없습니다.

**플레이어가 화면을 닫은 뒤에는 어떻게 다시 돌아오나요?**
입력창 위에 ‘게임으로’ 버튼이 나와요. 누르면 스테이지를 다시 열고 지금 상태로 장면을 다시 그리니 진행 상황은 그대로예요. 다른 대화로 바꾸면 엔진의 버튼은 사라져요. `community/game-barrier`를 쓰면 대화를 바꾼 뒤에도 해당 구성 요소의 버튼만 표시돼요. 카드에 직접 만든 입구가 있거나 스테이지가 닫힐 때 `adapter.unmount()`를 직접 호출한다면 `returnEntry: false`를 넘기세요. ‘게임으로’를 누르면 장면만 다시 만들어지고, `await adapter.mount()` 뒤의 코드는 다시 실행되지 않아요. 게임에 들어올 때마다 필요한 작업은 장면의 `Start()`에 넣으세요.

**0.5.0에서 업데이트할 때 바꿀 것이 있나요?**
카드에 직접 만든 입구가 있다면 업데이트할 때 `returnEntry: false`를 추가하세요. 그러지 않으면 입구가 두 개 보여요. 다른 카드는 바꾸지 않아도 돼요.
