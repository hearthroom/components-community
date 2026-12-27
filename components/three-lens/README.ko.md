# 피사계 심도와 빛 번짐

먼 배경을 흐리게 하거나 밝은 곳에 빛 번짐을 더합니다. 캐릭터는 따로 그릴 수 있습니다.

three.js 전용이며 플랫폼 API는 필요 없습니다. 장면, 시간, 상태, 렌더링 루프는 카드에서 관리합니다.

**사용 시점**　WebGL 후처리용 전체 화면 메시를 제공합니다. 빛 번짐에는 선형 색상만 쓰고 초점에는 같은 프레임과 해상도, 동일한 원근 카메라의 깊이도 필요합니다.

![피사계 심도와 빛 번짐](media/preview.webp)

*community/three-lens · 피사계 심도와 빛 번짐*

## 설치

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.1.0/` → `use('three-lens')`

직접 만든 three.js r187 객체를 전달하세요. 매니페스트의 짧은 키를 연결하고 에셋 변경 후 다음 명령을 다시 실행하세요 `hearthroom media manifest my-game`.

## 최소 예제

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.1.0/dist/index.mjs`))
const { createLens } = await use('three-lens')
const screen = new THREE.Scene()
const lens = createLens(THREE)
screen.add(lens.mesh)
function draw(target, focus) {
  lens.setSize(target.width, target.height)
  lens.render(renderer, { camera, focus, color: target.texture, depth: target.depthTexture })
  renderer.render(screen, camera)
}
```

## API

| API | → |
|---|---|
| `createLens(THREE)` | `{ mesh, setSize, render, releaseGPU, dispose }` |
| `setSize(width, height)` | `px × px` |
| `render(renderer, {color, camera, depth?, focus?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, intensity ≥ 0, integer ≥ 1` |

`focus = null → bloom only · bloom = 0 → focus only · downsample = 2 / 4`

## 자주 묻는 질문

- target은 어떻게 만드나요? DepthTexture가 있는 WebGLRenderTarget에 장면을 한 번 그리고 출력 대상을 복원한 뒤 draw()를 호출하세요.
- 예제 에셋은 어디에 있나요? 소스에서 npm ci 실행 후 빈 에셋 폴더에서 Node 24로 생성하세요. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 빛 번짐만 원하나요? bloom을 1로 설정하고 focus와 depth를 생략하세요. 종료할 때 lens와 렌더 타깃을 각각 해제하세요.
