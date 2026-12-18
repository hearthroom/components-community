# Three.js 3D 씬 엔진

이 컴포넌트(`community/engine-three`)를 쓰면 웹에서 가장 널리 쓰이는 3D 그래픽 라이브러리인 Three.js로 전체 화면 3D 씬을 만들 수 있어요. 점수, 규칙, 저장은 `community/game-core`가 맡고, Three.js는 상태에 맞춰 도형과 이미지 텍스처 오브젝트를 배치하며 클릭을 조작 명령으로 바꿔요. 렌더러, 카메라, 클릭 선택, GPU 리소스 정리를 알아서 관리하며, 브라우저가 WebGL 컨텍스트를 잃어도 자동으로 복구해요.

`dist/index.mjs` 하나에 Three.js r187과 연동 래퍼가 함께 묶여 있어요. 바로 플레이할 수 있는 항구 예제 화면(`dist/templates/harbor.mjs`에서 `harborScene`과 항구 게임 정의를 내보냄, 자세한 내용은 `community/template-harbor` 참고)도 들어 있어요.

**언제 쓰나요**: 도형과 이미지 텍스처로 꾸미는 3D 보드, 지도, 작은 씬에 잘 맞아요. 2D 게임은 `community/engine-phaser`를 쓰세요. 외부 3D 모델 파일 불러오기는 아직 지원하지 않으니 캐릭터 모델이 필요하면 2D 이미지나 텍스처 평면을 활용하세요.

![community/engine-three로 렌더링한 3D 항구 예제 화면](media/harbor-3d.webp)

*`community/engine-three`로 렌더링한 3D 항구 예제 화면*

## 설치

```sh
hearthroom component add community/engine-three --dir my-game
hearthroom media manifest my-game
```

설치하면 `community/game-core`도 자동으로 함께 들어가요. 파일은 `assets/components/community/engine-three@<버전>/` 아래에 놓여요. 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `engine/three`)을 붙여 두면 나중에 컴포넌트를 올려도 코드를 고치지 않아도 돼요.

## 최소 예제

```js
const { THREE, createThreeAdapter } = await import(url('engine/three'));

const scene = {
  async create(ctx) {
    ctx.camera.position.set(0, 8, 8);
    ctx.camera.lookAt(0, 0, 0);
    ctx.scene.add(new THREE.HemisphereLight(0xffffff, 0x335577, 2));
    const map = await ctx.texture('crate');            // 에셋 매니페스트의 키 이름
    if (!ctx.active()) return;                         // 불러오는 도중 플레이어가 나감
    ctx.box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map }));
    ctx.scene.add(ctx.box);
  },
  pick(ctx, hits) { if (hits.length) ctx.dispatch('open', {}); },
  onEvents(ctx, events) { for (const e of events) if (e.type === 'box:opened') ctx.box.rotation.y += 1; },
};

sdk.stage.open('full');
const adapter = createThreeAdapter({ THREE, sdk, scene });
await adapter.mount(sdk.stage.el(), game);
```

`url(key)`는 카드의 에셋 매니페스트에서 URL을 찾는 함수이며, `game`은 `community/game-core`의 `createGame`으로 만든 인스턴스예요.

## API

### `createThreeAdapter(options)`

씬 정의와 환경 SDK를 연결한 Three.js 컨트롤러를 만들어요.

| 매개변수 | 필수 | 설명 |
|---|---|---|
| `THREE` | 예 | `engine/three`에서 불러온 Three.js 객체 |
| `sdk` | 예 | 게임 환경에서 제공하는 SDK 객체 |
| `scene` | 예 | 씬 라이프사이클 콜백 객체(아래 표 참고) |
| `options` | 아니오 | `options.renderer`는 `WebGLRenderer`로 전달되고, `options.fov`는 카메라 시야각(기본값 `50`)을 설정해요 |

### `scene` 콜백

| 함수 | 호출 시점 |
|---|---|
| `create(ctx)` | 필수. `ctx.game.state`에 맞춰 3D 씬을 구성해요 |
| `update(ctx, dt)` | 매 프레임 실행되며 `dt`는 이전 프레임과의 초 단위 간격(최대 `0.1`)이에요 |
| `onEvents(ctx, events)` | 명령 실행으로 발생한 이벤트 목록을 받아요 |
| `rebuild(ctx, state)` | 불러오기, 되감기, 대화 전환 후 복원될 때 실행돼요. 생략하면 씬을 비우고 `create`를 다시 호출해요 |
| `pick(ctx, hits, event)` | 클릭 시 레이캐스트 적중 결과와 함께 호출돼요. 여기서 조작 명령을 보내세요 |
| `key(ctx, event)` | 캔버스에 포커스가 있을 때 키를 누르면 호출돼요 |
| `resize(ctx, width, height)` | 화면 크기가 바뀔 때 호출돼요(CSS 픽셀) |
| `dispose(ctx)` | 정리 직전에 직접 만든 리소스를 해제할 때 호출돼요 |

`ctx`에는 `THREE`, `scene`, `camera`, `renderer`, `game`, `adapter`, `dispatch(name, args)`, `url(key)`, `texture(key)`(같은 이미지 텍스처는 한 번만 로드), `audio(key)`(코어가 미리 불러온 오디오 디코딩), `active()`(이번 마운트가 끝나면 `false` 반환)가 들어 있어요.

### 반환 객체 멤버

| 메서드 | 설명 |
|---|---|
| `mount(el, game)` | 지정한 컨테이너 요소 `el` 안에서 Three.js를 시작해요 |
| `unmount()` | Three.js를 종료하고 GPU 리소스를 해제해요 |
| `pause()`, `resume()` | 렌더링 루프와 오디오를 멈추거나 재개해요 |
| `resize()` | 캔버스 크기를 현재 컨테이너에 맞춰 즉시 조정해요 |
| `setMuted(on)` | 음소거를 전환해요 |

## 자주 묻는 질문

**씬 안에서 `game.state`를 직접 바꿔도 되나요?**
직접 바꾸지 말고 `ctx.dispatch(name, args)`로 명령을 보내세요. 상태를 직접 건드리면 리플레이 결과와 화면이 달라질 수 있어요.

**텍스처를 비동기로 불러오는 도중에 플레이어가 나가면 어떻게 하나요?**
`await` 다음에는 `if (!ctx.active()) return;`으로 마운트가 살아 있는지 확인한 뒤 씬을 다루세요.

**모바일 3D 씬의 성능 기준은 어떻게 되나요?**
드로잉 버퍼는 최대 240만 픽셀, 기기 픽셀 비율은 최대 2로 제한돼요. 모바일에 맞게 가볍게 구성하세요(항구 예제는 드로 콜 24회, 삼각형 2만 개 이하로 유지해요).

**게임을 닫거나 WebGL 컨텍스트가 끊기면 리소스가 자동으로 정리되나요?**
네. 페이지가 숨겨지거나 WebGL 컨텍스트가 끊기면 자동으로 일시 정지하고, 복구되면 씬을 다시 만들어요. `stage:close`와 `dispose` 시 지오메트리, 머티리얼, 텍스처, 렌더러를 모두 해제해요.

**직접 만든 닫기 버튼으로 닫았더니 정리가 안 돼요.**
`sdk.stage.close()`를 직접 호출하면 `stage:close` 이벤트가 전달되지 않아요. `community/game-barrier`의 닫기 버튼을 쓰고, 레이아웃이 바뀔 때는 `adapter.resize()`를 호출하세요.
