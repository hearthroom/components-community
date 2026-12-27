# 픽셀 캐릭터 걷기 애니메이션

3D 장면에서 캐릭터가 움직일 때 걷는 동작을 보여 줍니다. 카메라가 따라가도 윤곽이 선명합니다.

three.js 전용이며 플랫폼 API는 필요 없습니다. 장면, 시간, 상태, 렌더링 루프는 카드에서 관리합니다.

**사용 시점**　균일한 격자 시트에 적합합니다. 골격 애니메이션에는 AnimationMixer를 사용하세요. 캐릭터 메시를 제공하며 이름표에만 Canvas 2D가 필요합니다.

![픽셀 캐릭터 걷기 애니메이션](media/preview.webp)

*community/three-pixel-actor · 픽셀 캐릭터 걷기 애니메이션*

## 설치

```sh
hearthroom component add community/three-pixel-actor --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-pixel-actor@0.1.0/` → `use('three-pixel-actor')`

직접 만든 three.js r187 객체를 전달하세요. 매니페스트의 짧은 키를 연결하고 에셋 변경 후 다음 명령을 다시 실행하세요 `hearthroom media manifest my-game`.

## 최소 예제

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.1.0/dist/index.mjs`))
const { createPixelActor } = await use('three-pixel-actor')
const actor = createPixelActor(THREE, { texture, frame: [16, 16], walk: [0, 1] })
scene.add(actor.mesh)
const size = new THREE.Vector2()
function update(position, dt) {
  camera.updateMatrixWorld()
  actor.update(position, camera, renderer.getDrawingBufferSize(size), dt)
}
```

## API

| API | → |
|---|---|
| `createPixelActor(THREE, {texture, frame, walk?, fps?, height?, label?})` | `{ mesh, caster, texture, labelTexture, update, reset, dispose }` |
| `update(position, camera, size, dt, depth?, frame?)` | `Vector3 / [x,y,z], Camera, Vector2 (px), Δs, DepthTexture, 0…N−1` |

`32×16 PNG → 2 × 16×16 · walk [0, 1] · dt = 1/60 · depth = null → WebGL`

## 자주 묻는 질문

- 걷게 하려면요? 한 번 생성하고 매 프레임 그리기 전에 update에 발 위치와 경과 시간을 초 단위로 전달하세요. 첫 칸은 왼쪽 위입니다.
- 예제 에셋은 어디에 있나요? 소스에서 npm ci 실행 후 빈 에셋 폴더에서 Node 24로 생성하세요. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 깊이가 필요한가요? 장면 안에서는 생략하세요. 따로 그릴 때는 같은 프레임과 카메라, 같은 크기의 원본 깊이를 전달하세요. actor.dispose() 후에도 시트를 쓸 수 있습니다.
