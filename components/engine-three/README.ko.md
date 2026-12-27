# Three.js 3D 엔진

Three.js 라이브러리로 카드 안에 3D 장면을 그려요. Three.js는 이미 들어 있어서 따로 내려받지 않아도 돼요. 캔버스 크기, 프레임마다 하는 갱신, 물체 누르기, 탭이 백그라운드로 가면 일시 정지하기, 나갈 때 리소스 해제하기는 이 컴포넌트가 처리해요.

장면에 무엇을 둘지, 카메라를 어떻게 놓을지는 직접 작성한 코드가 정해요. glTF, FBX 같은 3D 모델 파일은 불러올 수 없고, 카메라를 돌리는 기능도 없어요.

**언제 쓰나요**: 입체 장면이 필요한 전체 화면 게임에 알맞아요. 2D 화면만 필요하면 `community/engine-phaser` 쪽이 더 가벼워요. 3D 모델을 가져오거나 완전한 게임 편집기가 필요하면 `community/engine-godot` 컴포넌트를 쓰세요.

![engine-three 컴포넌트로 만든 항구 미니게임. 배, 화물 상자, 등대가 있어요](media/harbor-3d.webp)

*engine-three 컴포넌트로 만든 항구 미니게임. 배, 화물 상자, 등대가 있어요*

## 설치

이미 있는 카드에 넣으려면 먼저 컴포넌트를 설치하세요. 필요한 다른 컴포넌트도 함께 설치돼요.

```sh
hearthroom component add community/engine-three --dir my-game
hearthroom media manifest my-game
```

그다음 파일 세 개를 설정하세요. 카드마다 한 번만 하면 되고, 다른 컴포넌트를 추가할 때 다시 할 필요는 없어요.

1. `rules.json`: 파일이 없으면 최소 예제의 내용을 그대로 쓰세요. 이미 있으면 `game-launch` 규칙을 `rules`에 추가하고 `pageMode`를 `sandbox`로 바꾸세요. 원래 `classic`이었다면 바꾼 뒤 기존 스타일을 확인하세요.
2. `welcome.md`: `⟦hearthroom-game-launch⟧` 한 줄을 추가하세요. 플레이어에게는 보이지 않아요. 대체 도입부가 있으면 각각 추가하세요.
3. `assets/game/main.mjs`: 여러분의 코드를 넣으세요. 작성 방법은 최소 예제와 같아요. 예제에 `contexts/` 파일이나 `card.json`의 도구가 있으면 함께 넣으세요.

파일을 모두 넣었으면 에셋 목록을 갱신하고 미리보기를 여세요. `assets/` 안의 파일을 추가하거나 바꾸거나 삭제했을 때도 다시 해야 해요.

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

`Cannot read properties of undefined (reading 'url')` 오류가 나오면 에셋 목록을 아직 갱신하지 않은 거예요. 도입부에 `⟦hearthroom-game-launch⟧` 문구가 보이면 `rules.json`에 `game-launch` 규칙이 있는지 먼저 확인하고 에셋 목록을 갱신하세요. 기존 카드는 `hearthroom card check`로 검사하세요. `game check`는 `game init`으로 만든 카드에만 써요.

아직 `hearthroom` 명령이 없다면 [설치 안내](https://cli.hearthroom.club/ko/)를 보세요.

## 최소 예제

빈 폴더에서 시작해 내 컴퓨터의 미리보기에서 실행하는 것까지 네 단계로 진행해요. 포인트는 쓰지 않아요.

**1. 새 카드를 만들고 컴포넌트를 설치하세요.**

```sh
hearthroom game init my-game --engine dom --language ko
hearthroom component add community/engine-three --dir my-game
```

**2. `my-game/rules.json` 전체를 아래 내용으로 바꾸세요.** 코드를 시작하는 규칙이고, 한 번만 설정하면 돼요.

```json
{
  "pageMode": "sandbox",
  "cardFormat": "tavern",
  "mountLayer": "over",
  "rules": [
    {
      "id": "game-launch",
      "name": "Launch game",
      "find": "⟦hearthroom-game-launch⟧",
      "enabled": true,
      "replace": "<script type=\"module\">\nconst manifest = /*hr:manifest*/{\"version\":1,\"assets\":{}}/*/hr:manifest*/;\nconst url = (key) => new URL(manifest.assets[key].url, location.origin).href;\nconst use = (name, file = 'dist/index.mjs') => import(url(Object.keys(manifest.assets).find((k) => k.includes('/' + name + '@') && k.endsWith('/' + file))));\nconst { start } = await import(url('game/main.mjs'));\nawait start({ sdk: window.sdk, manifest, url, use });\n</script>"
    }
  ]
}
```

**3. `my-game/assets/game/main.mjs`를 만들고 이 코드를 붙여 넣으세요.**

```js
export async function start({ sdk, manifest, use }) {
  const { createGame } = await use('game-core');
  const { THREE, createThreeAdapter } = await use('engine-three');

  const game = createGame({
    id: 'three-demo',
    saveVersion: 1,
    initial: () => ({ turns: 0 }),
    commands: {
      spin: {
        description: 'Turn the box',
        schema: { type: 'object', additionalProperties: false },
        apply(state) {
          state.turns += 1;
          return [{ type: 'box:spun' }];
        },
      },
    },
  }, sdk, { assetManifest: manifest });
  if (!(await game.save.restore())) await game.save.startNew();

  let box;
  const scene = {
    create(ctx) {
      ctx.scene.background = new THREE.Color('#1b2238');
      ctx.scene.add(new THREE.HemisphereLight('#ffffff', '#445577', 3));
      ctx.camera.position.set(4, 4, 8);
      ctx.camera.lookAt(0, 0, 0);
      box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshStandardMaterial({ color: '#ff6b8f' }));
      box.rotation.y = game.state.turns * Math.PI / 4;
      ctx.scene.add(box);
    },
    pick(ctx, hits) {
      if (hits.length && ctx.dispatch('spin', {}).ok) game.save.checkpoint();
    },
    update(ctx, dt) {
      const target = game.state.turns * Math.PI / 4;
      box.rotation.y += (target - box.rotation.y) * Math.min(1, dt * 8);
    },
  };

  sdk.stage.open('full');
  const view = document.createElement('div');
  view.style.height = '100dvh';
  sdk.stage.el().append(view);
  await createThreeAdapter({ THREE, sdk, scene }).mount(view, game);
}
```

`sdk`는 모든 카드에 주어지는 플랫폼 인터페이스예요. `use('이름')`은 에셋 목록에서 설치된 컴포넌트를 불러와요. 버전 번호를 쓰지 않으니 컴포넌트를 업데이트해도 코드를 고칠 필요가 없어요. `manifest`는 에셋 목록이고, `game-core`에 넘겨요. `game-core`는 새 카드를 만들 때 이미 설치돼 있어요.

`create` 함수에서 조명, 카메라, 물체를 배치해요. 플레이어가 화면을 누르면 `pick` 함수가 호출되고, `update` 함수는 프레임마다 호출돼서 애니메이션에 써요.

**4. 에셋 목록을 갱신하고 미리보기를 여세요.**

```sh
hearthroom media manifest my-game
hearthroom game preview my-game --serve
```

터미널에 표시된 주소를 열면 화면이 보여요. Ctrl-C를 누르면 미리보기가 끝나요.

**보이는 화면:** 짙은 파란색 배경에 분홍색 상자가 하나 보여요. 누르면 45도 돌아가요. 새로고침해도 마지막 각도 그대로예요.

## API

### `createThreeAdapter({ THREE, sdk, scene, options })`

| 옵션 | 설명 |
|---|---|
| `THREE` | 필수예요. 이 컴포넌트가 내보내는 것을 쓰세요. |
| `scene` | 필수예요. 직접 만드는 장면이고, 아래 표를 보세요. |
| `sdk` | 넘겨 두면 플레이어가 화면을 닫을 때 장면을 자동으로 정리해요. |
| `options.fov` | 카메라 시야각이에요. 기본값은 50도예요. |
| `options.renderer` | Three.js 렌더러에 넘기는 설정이에요. 예: `{ alpha: true }` |
| `returnEntry` | `false`를 넘기면 화면을 닫은 뒤의 ‘게임으로’ 버튼이 나오지 않아요. 기본값은 `true`예요. |

`scene`에서는 `create`만 필수예요.

| 함수 | 호출되는 때 |
|---|---|
| `create(ctx)` | 시작할 때 장면을 만들어요. `async` 함수여도 돼요. |
| `update(ctx, dt)` | 프레임마다 호출돼요. `dt` 값은 이전 프레임부터 지난 초이고, 최대 0.1이에요. |
| `pick(ctx, hits, event)` | 플레이어가 화면을 눌렀을 때예요. `hits` 값은 누른 결과로 가까운 순서이고, 물체는 `hits[0].object`에 있어요. 빈 곳을 누르면 빈 배열이에요. |
| `onEvents(ctx, events)` | 게임 상태가 바뀌면 이번에 일어난 이벤트를 받아요. |
| `resize(ctx, width, height)` | 화면 크기가 바뀔 때예요. 시작할 때도 한 번 호출돼요. |
| `key(ctx, event)` | 캔버스에 포커스가 있을 때 키를 누르면 호출돼요. |
| `rebuild(ctx, state)` | 저장을 불러오거나 그리기가 중단됐다가 복구된 뒤예요. 작성하지 않으면 장면을 비우고 `create` 함수를 다시 호출해요. |
| `dispose(ctx)` | 끝날 때 직접 만든 것을 해제해요. |

`ctx` 객체에 들어 있는 것은 다음과 같아요.

| 멤버 | 설명 |
|---|---|
| `scene`, `camera`, `renderer`, `THREE` | Three.js의 장면, 카메라, 렌더러예요. |
| `game`, `dispatch(name, args)` | 게임, 그리고 플레이어의 행동을 보내는 함수예요. |
| `await texture(key)` | 이미지를 텍스처로 불러와요. `key` 값은 에셋 목록에 있는 이름이에요. |
| `await audio(key)`, `listener` | 효과음을 불러와요. 재생할 때는 `new THREE.Audio(ctx.listener).setBuffer(buffer).play()` 코드를 써요. |
| `url(key)`, `active()` | 에셋 주소, 그리고 이 장면이 아직 있는지예요. |

반환되는 객체는 다음과 같아요.

| 멤버 | 설명 |
|---|---|
| `await mount(element, game)` | 시작해요. 요소에는 높이가 있어야 해요. |
| `unmount()` | 끝내고 리소스를 해제해요. 그 뒤에 `mount` 함수를 다시 호출할 수 있어요. |
| `pause()`, `resume()` | 화면 갱신을 일시 정지하고 다시 시작해요. 소리는 멈추지 않아요. |
| `setMuted(on)`, `muted` | 음소거예요. |
| `resize()`, `renderer` | 크기를 바로 다시 재는 함수와 현재 렌더러예요. |

항구 장면 템플릿도 `dist/templates/harbor.mjs` 파일로 함께 들어 있어요. `use('engine-three', 'dist/templates/harbor.mjs')` 코드로 불러오면 `harborScene` 함수를 내보내요.

## 오류 처리

| 메시지 또는 증상 | 원인과 해결 |
|---|---|
| `createThreeAdapter: THREE is required` | `THREE` 객체를 넘기지 않았어요. |
| `createThreeAdapter: scene.create is required` | 장면에 `create` 함수가 없어요. |
| `Error creating WebGL context` | 플레이어의 기기가 3D를 표시하지 못해요. `mount`에서 난 오류를 잡고 대신 글로 안내하세요. |
| `Scene closed` | 이미지나 소리를 다 불러오기 전에 플레이어가 나갔어요. 오류를 잡기만 하면 되고, 따로 처리할 것은 없어요. |
| 이미지 불러오기 실패 | `ctx.texture()` 함수가 오류를 내고, 잡지 않으면 장면 전체가 열리지 않아요. `try`로 잡고 단색으로 바꾸세요. |
| 화면이 온통 검정 | 조명이 없거나 카메라가 아직 원점에 있어요. 조명을 추가하고 `ctx.camera.position` 값을 설정하세요. |

`ctx.dispatch()` 함수는 오류를 내지 않아요. 행동을 쓸 수 없으면 `{ ok: false, error }` 값을 돌려줘요.

**예전 카드를 업데이트할 때 `conflicting sources for game-core` 메시지가 나오면**: `hearthroom` 0.13.42 이하에서만 생겨요. `hearthroom`을 업데이트한 뒤 다시 실행하면 돼요. 실행하기 전까지는 카드가 바뀌지 않아 그대로 쓸 수 있어요.

```sh
hearthroom upgrade
hearthroom component update community/engine-three --dir my-game
```

## 제한과 자주 묻는 질문

**3D 모델 파일을 불러올 수 있나요?**
아니요. 이미지와 소리를 불러오는 기능만 있어요. `THREE`에 내장된 도형을 조합하거나 Godot 엔진을 쓰세요.

**보이지 않는 물체가 왜 눌리나요?**
Three.js는 숨긴 물체도 함께 계산해요. `pick` 함수에서 `hit.object.visible` 값을 먼저 확인하세요.

**자동으로 해제되는 것은 무엇인가요?**
장면에 남아 있는 도형, 재질, 텍스처와 `ctx.texture()`로 불러온 이미지예요. 이미 장면에서 뺀 물체, 배경 텍스처, 재생 중인 소리는 `dispose`에서 직접 처리해야 해요.

**휴대전화에는 너무 무겁지 않나요?**
해상도는 최대 2배이고 화면 전체는 240만 픽셀을 넘지 않게 자동으로 낮춰요. 화면에 변화가 없어도 계속 다시 그리니, 물체를 너무 많이 두지 마세요.

**`game-core` 없이 써도 되나요?**
네. `on` 함수가 있는 객체를 넘기면 시작할 수 있어요: `mount(element, { on: () => () => {} })`. `ctx.texture`, `ctx.audio`, `ctx.url`, `ctx.dispatch`를 쓰려면 `assets`와 `dispatch`도 넣어야 해요.

**플레이어가 화면을 닫은 뒤에는 어떻게 다시 돌아오나요?**
입력창 위에 ‘게임으로’ 버튼이 나와요. 누르면 스테이지를 다시 열고 지금 상태로 장면을 다시 그리니 진행 상황은 그대로예요. 다른 대화로 바꾸면 엔진의 버튼은 사라져요. `community/game-barrier`를 쓰면 대화를 바꾼 뒤에도 해당 구성 요소의 버튼만 표시돼요. 카드에 직접 만든 입구가 있거나 스테이지가 닫힐 때 `adapter.unmount()`를 직접 호출한다면 `returnEntry: false`를 넘기세요. ‘게임으로’를 누르면 장면만 다시 만들어지고, `await adapter.mount()` 뒤의 코드는 다시 실행되지 않아요. 게임에 들어올 때마다 필요한 작업은 `scene.create`에 넣으세요.

**1.0에서 업데이트할 때 바꿀 것이 있나요?**
카드에 직접 만든 입구가 있다면 업데이트할 때 `returnEntry: false`를 추가하세요. 그러지 않으면 입구가 두 개 보여요. 다른 카드는 바꾸지 않아도 돼요.
