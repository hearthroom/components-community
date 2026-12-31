# 피사계 심도와 빛 번짐

먼 배경을 흐리게 하거나 밝은 곳에 빛 번짐을 더합니다. 캐릭터는 따로 그릴 수 있습니다.

three.js 전용이며 플랫폼 API는 필요 없습니다. 장면, 시간, 상태, 렌더링 루프는 카드에서 관리합니다.

**사용 시점**　WebGL 후처리용 전체 화면 메시를 제공합니다. 빛 번짐에는 선형 색상만 쓰고 깊이 흐림에는 같은 프레임과 해상도, 동일한 원근 카메라의 깊이가 필요합니다. 틸트 시프트는 깊이 없이 동작합니다.

![피사계 심도와 빛 번짐](media/preview.webp)

*community/three-lens · 피사계 심도와 빛 번짐*

## 설치

```sh
hearthroom component add community/three-lens --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-lens@0.2.0/` → `use('three-lens')`

직접 만든 three.js r187 객체를 전달하세요. 매니페스트의 짧은 키를 연결하고 에셋 변경 후 다음 명령을 다시 실행하세요 `hearthroom media manifest my-game`.

## 최소 예제

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const use = name => import(url(`components/community/${name}@0.2.0/dist/index.mjs`))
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
| `render(renderer, {color, camera, depth?, focus?, nearBand?, farBand?, tilt?, safeZone?, bloom?, downsample?})` | `Texture, Camera, DepthTexture, distance > 0, [nearEnd, nearStart], [farStart, farEnd], {center, band}, {uv, radius}, intensity ≥ 0, integer ≥ 1` |

`focus = null → 빛 번짐만 · nearBand / farBand → 앞뒤 흐림 구간 · tilt → 틸트 시프트(깊이 불필요) · safeZone → 선명 보호 영역 · downsample = 2 / 4`

## 자주 묻는 질문

- target은 어떻게 만드나요? DepthTexture가 있는 WebGLRenderTarget에 장면을 한 번 그리고 출력 대상을 복원한 뒤 draw()를 호출하세요.
- nearBand, farBand, tilt, safeZone은 어떻게 쓰나요? 생략하면 0.1.0과 똑같이 동작합니다. `nearBand` / `farBand`로 앞뒤 흐림 구간을 따로 지정하고, `tilt: { center, band: [inner, outer] }`로 깊이 없이 틸트 시프트를 적용하며, `safeZone: { uv: [u, v], radius: [rx, ry] }`로 초점 대상 주변을 선명하게 유지할 수 있습니다.
- 위아래는 어떻게 세나요? `tilt.center`와 `tilt.band`는 화면 높이에 대한 비율이며 위에서부터 셉니다. 0.2는 위쪽 가장자리에 가깝습니다. `safeZone`은 UV 좌표라서 `v`를 아래에서부터 세며, 0.2는 아래쪽 가장자리에 가깝습니다. `tilt`를 지정하면 `focus`, `nearBand`, `farBand`는 무시됩니다. `safeZone`은 선명함만 지키며, 빛 번짐은 그대로 겹쳐집니다.
- 예제 에셋은 어디에 있나요? 소스에서 npm ci 실행 후 빈 에셋 폴더에서 Node 24로 생성하세요. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 빛 번짐만 원하나요? bloom을 1로 설정하고 focus, 흐림 구간, tilt, depth를 생략하세요. 종료할 때 lens와 렌더 타깃을 각각 해제하세요.
