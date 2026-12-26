# Unity 6 게임 엔진

실험 버전입니다. 카드에서 Unity 6 웹 게임을 실행하고 C#으로 AI 차례와 저장을 제어하세요.

**사용 시점** — 단일 스레드 Web 빌드용입니다. JS 게임에는 웹 게임 로더를 쓰세요. Unity 라이선스는 직접 확인하세요.

![Unity 6 게임 엔진](media/cover.webp)

*Unity 6 게임 엔진 · WebGL 2*

Unity 6000.7.1f1에서 내보낸 파일 4개의 합계는 16.35 MiB입니다. Chrome 159에서 캐시를 끄고 로컬 스테이지에서 각 크기로 한 번씩 측정했습니다. 시작부터 첫 C# 상태 요청에 응답하기까지 데스크톱(1600×900)은 3.15초, 터치 에뮬레이션(390×844)은 2.81초가 걸렸습니다. AI와 저장 서비스는 모의 실행했으며 실제 휴대전화에서는 테스트하지 않았습니다.

## 설치

**아직 `.data` 파일을 업로드할 수 없습니다. 먼저 1~2단계를 진행하고 업로드가 가능해지면 3단계부터 계속하세요.**

[templates/Starter](https://github.com/hearthroom/components-community/tree/main/components/engine-unity/templates/Starter) · [C#](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-interactingwithbrowserscripting.html) · [Web](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-templates.html)

**1. 프로젝트 내보내기**

구성 요소 폴더에서 예제 프로젝트를 복사하고 Web Build Support를 설치한 Unity 6000.7.1f1에서 여세요. Web으로 전환하고 **Five Stars → Build Web**을 선택해 장면을 만들고 내보내세요.

```sh
test ! -e Starter && cp -R templates/Starter Starter
```

**2. 로컬에서 플레이하기**

아래 주소에서 별 하나를 켜고 저장한 뒤 AI에게 다음 별을 켜 달라고 하고 불러와서 별 하나로 돌아가세요. 이 페이지에서는 AI를 모의 실행하며 저장 내용은 이 탭에서만 유지됩니다.

```sh
python3 -m http.server 8096 --bind 127.0.0.1 --directory Starter/Build/Stars
# http://127.0.0.1:8096/
```

**3. 새 카드에 넣기**

새 터미널에서 구성 요소 폴더로 돌아가 같은 버전의 소스로 새 카드를 만드세요. 빌드 파일 네 개만 복사하고 편집기 프로젝트는 카드 밖에 두세요.

```sh
test ! -e my-game &&
hearthroom game init my-game --engine dom &&
hearthroom component add community/engine-unity --dir my-game &&
cp templates/rules.json my-game/rules.json &&
cp templates/main.mjs templates/definition.mjs my-game/assets/game/ &&
mkdir -p my-game/assets/stars &&
cp Starter/Build/Stars/Build/Stars.loader.js Starter/Build/Stars/Build/Stars.framework.js Starter/Build/Stars/Build/Stars.wasm Starter/Build/Stars/Build/Stars.data my-game/assets/stars/ &&
hearthroom media manifest my-game &&
node -e "const a=require('./my-game/assets/manifest.json').assets; for(const ext of ['loader.js','framework.js','wasm','data']) if(!a['stars/Stars.'+ext]) throw Error('Missing Stars.'+ext)"
```

**4. 카드 미리 보기**

검사를 통과해도 `.data`가 빠질 수 있으니 키가 하나라도 없으면 중단하세요. 미리 보기에서 저장, 불러오기, 종료 및 다시 열기를 확인하세요.

```sh
hearthroom game check my-game
hearthroom game preview my-game --serve
```

**5. 체험 카드 올리기**

미리 보기가 정상이라면 비공개 체험 카드를 올리세요. 반환된 링크를 열고 저장한 뒤 다시 열어 별 개수를 확인하세요.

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

예제는 버튼만 사용합니다. 테스트 중 Unity 터치 처리에서 `SuspendError`가 발생해 `options.tapOnly: true`로 브라우저 클릭을 사용합니다. 드래그나 멀티 터치가 필요하면 기본값 `false`를 유지하고 실제 기기에서 확인하세요.

## FAQ

**화면이 비어 있나요?**

WebGL 2를 선택하고 멀티스레드, 압축, 데이터 캐시를 끄세요. 같은 빌드의 파일 네 개를 각각 100 MiB 이하로 준비하세요. 추가 StreamingAssets, .br, .gz, .unityweb은 지원하지 않습니다. [WebGL](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-technical-overview.html) · [Compression](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-deploying.html)

**휴대폰에서는요?**

iOS Safari 15 이상과 Android Chrome 58 이상에서 실제 기기로 시험하세요. 평소 힙 사용량에 초기 메모리를 맞추고 텍스처와 압축 해제 후 크기를 줄이세요. iframe 안의 IndexedDB에 의존하지 마세요. [Browsers](https://docs.unity.com/en-us/engine/6000.7/manual/platform-specific/webgl/intro/browsercompatibility) · [Memory](https://docs.unity3d.com/6000.0/Documentation/Manual/webgl-memory.html)

**bridge_unavailable이 표시되나요?**

제공된 웹 페이지나 카드에서 Web 빌드를 실행하세요. 에디터 재생 모드에서는 연결할 수 없습니다.
