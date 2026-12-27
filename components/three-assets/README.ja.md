# モデルとテクスチャの読込

GLB をシーンに読み込んだり、圧縮テクスチャだけを使ったりできます。

メッシュを圧縮する場合は meshopt（EXT_meshopt_compression）で GLB にまとめます。Draco では `UNSUPPORTED_EXTENSION` が返ります。meshopt に切り替えるか、圧縮をオフにして書き出し直してください。

three.js 専用です。プラットフォーム API は不要です。シーン、時間、状態、描画ループはカードが管理します。

**使いどころ**　外部画像は先に GLB にまとめてください。どちらの関数も表示機能はなく、ローカル素材の URL と WebGL レンダラーが必要です。圧縮形式によっては Worker と WebAssembly も使います。

![モデルとテクスチャの読込](media/preview.webp)

*community/three-assets · モデルとテクスチャの読込*

## インストール

```sh
hearthroom component add community/three-assets --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-assets@0.1.0/` → `use('three-assets')`

three.js r187 のオブジェクトを渡します。入口に素材一覧の短いキーを割り当て、素材の変更後は次を再実行してください `hearthroom media manifest my-game`。

## 最小の例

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

## よくある質問

- 表示されない場合は？ 入力を確認して初期化時に一度読み込んでください。
- テクスチャだけ使うには？ loadKTX2(env, key, signal) の戻り値にある texture をマテリアルに渡します。
- 素材は？ ソースで npm ci を実行後、空の素材フォルダーで Node 24 を使って生成します。 [fixture.mjs](../../templates/hd2d/fixture.mjs)
- 読み込み中に終了するには？ コントローラーの abort() を呼び、読み込み済みの各結果は dispose() で解放します。

## GLB アニメーションの再生

自動再生はしません。静的モデルでは空配列が返ります。シーンに追加後、既存の描画ループで更新し、終了時に解放します。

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

## 単体の KTX2 を箱に貼る

左上原点の画像が既定の箱で上下逆になる場合は、自分のジオメトリの V 座標を一度だけ反転します。共有の場合は先に複製してください。texture.flipY と GLB 内の UV は変更しません。

```js
const geometry = new THREE.BoxGeometry()
const uv = geometry.getAttribute('uv')
for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
uv.needsUpdate = true
```
