# 모델과 텍스처 로더

장면에 GLB 모델을 추가하거나 압축 텍스처만 불러올 수 있습니다.

메시 압축에는 meshopt(EXT_meshopt_compression)를 사용하세요. Draco 모델은 `UNSUPPORTED_EXTENSION` 오류가 발생합니다. meshopt로 변경하거나 메시 압축을 끈 뒤 GLB로 다시 내보내세요.

three.js 전용이며 플랫폼 API는 필요 없습니다. 장면, 시간, 상태, 렌더링 루프는 카드에서 관리합니다.

**사용 시점**　외부 이미지는 GLB 안에 넣어 주세요. 두 함수 모두 자체 화면이 없으며 로컬 에셋 URL과 WebGL 렌더러가 필요합니다. 압축 형식에 따라 Worker와 WebAssembly를 사용합니다.

![모델과 텍스처 로더](media/preview.webp)

*community/three-assets · 모델과 텍스처 로더*

## 설치

```sh
hearthroom component add community/three-assets --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-assets@0.1.0/` → `use('three-assets')`

직접 만든 three.js r187 객체를 전달하세요. 매니페스트의 짧은 키를 연결하고 에셋 변경 후 다음 명령을 다시 실행하세요 `hearthroom media manifest my-game`.

## 최소 예제

[examples/only.mjs](examples/only.mjs) · [HD-2D](../../templates/hd2d/README.md)

```js
const entries = Object.keys(manifest.assets).filter(key =>
  key.startsWith('components/community/three-assets@') && key.endsWith('/dist/index.mjs'))
if (entries.length !== 1) throw Error('Expected one three-assets entry')
const assetDir = entries[0].slice(0, -'index.mjs'.length)
const { loadModel, loadKTX2 } = await import(url(entries[0]))
const controller = new AbortController()
const { signal } = controller
const env = { THREE, renderer, url, active: () => !signal.aborted,
  decoderURL: file => url(assetDir + 'decoders/' + file) }
const model = await loadModel(env, 'art/scene.glb', signal)
if (signal.aborted) model.dispose()
else scene.add(model.root)
```

## API

| API | → |
|---|---|
| `loadModel(env, key, signal)` | `Promise<{ root: Object3D, animations: AnimationClip[], warnings, dispose() }>` |
| `loadKTX2(env, key, signal)` | `Promise<{ texture: Texture, dispose() }>` |
| `env` | `{ THREE, renderer, url(key), decoderURL(file), active() }` |

`GLB, KTX2 → dispose() · AbortController → abort() · TRANSMISSION_DISABLED → warnings`

## 자주 묻는 질문

- 화면이 안 보이나요? 입력을 확인하고 초기화 시 한 번만 불러오세요.
- 텍스처만 필요하나요? loadKTX2(env, key, signal)의 반환값에서 texture를 꺼내 재질에 지정하세요.
- 예제 에셋은 어디에 있나요? 소스에서 npm ci 실행 후 빈 에셋 폴더에서 Node 24로 생성하세요. [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 로딩 중 나가나요? 컨트롤러의 abort()를 호출하고 이미 불러온 각 결과는 dispose()로 해제하세요.

## GLB 애니메이션 재생

자동으로 재생되지 않습니다. 정적 모델은 빈 배열을 반환합니다. 장면에 추가한 후 기존 렌더링 루프에서 갱신하고 종료할 때 해제하세요.

```js
const mixer = new THREE.AnimationMixer(model.root)
const clip = model.animations[0]
if (clip) mixer.clipAction(clip).play()
function updateAnimation(deltaSeconds) {
  mixer.update(deltaSeconds)
}
function disposeModel() {
  mixer.stopAllAction()
  mixer.uncacheRoot(model.root)
  scene.remove(model.root)
  model.dispose()
}
```

## 독립 KTX2를 상자에 붙이기

왼쪽 위가 원점인 이미지가 기본 상자에서 거꾸로 보이면 자신의 지오메트리에서 V 좌표를 한 번만 뒤집으세요. 공유 지오메트리는 먼저 복제하세요. texture.flipY와 GLB 내부 UV는 그대로 두세요.

```js
const geometry = new THREE.BoxGeometry()
const uv = geometry.getAttribute('uv')
for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
uv.needsUpdate = true
```
