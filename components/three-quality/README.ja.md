# 3D画質設定

画質やアンチエイリアスを選べます。動作が重くなったら、手動設定を残して効果を抑えられます。

**使う場面**：独自のメニューで画質を選べるようにしたい Three.js ゲーム。2D のカードや、もともと軽いシーンには不要です。描画ループ、操作、保存はゲーム側で管理します。

![3D画質設定](media/cover.webp)

*Three.js r187 · MSAA / FXAA*

## インストール

```sh
hearthroom component add community/three-quality --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-quality@0.1.0/` → `use('three-quality')`

## 使用例

```js
const { createQuality, createPace } = await use('three-quality')
const profile = createQuality({ full: { glow: true }, light: { glow: false } })
const pace = createPace({ steps: 2 })
function update(ms, overrides) {
  pace.frame(ms)
  return profile(pace.level ? 'light' : 'full', overrides)
}
```

## API

| API | → |
|---|---|
| createQuality(presets) | (preset, overrides?) → settings |
| createPace({steps, warmup, frames, slow, gap}?) | level, frame(ms), rest(), reset() |
| createSampling({budget}?) | (gl, width, height, requested, allowHigher?) → 0 / 2 / 4 |
| createFXAA(FXAAPass, width, height) | Three.js FXAAPass |

[Three.js の実装例](https://github.com/hearthroom/components-community/blob/main/components/three-quality/examples/only.mjs) でサイズ変更とシーンの切り替えを確認できます。このファイルはインストールでは入らないので、公開リポジトリからコピーしてください。

`width` と `height` は描画バッファの物理ピクセル数、`budget` はバイト単位、`slow` と `gap` はミリ秒単位で指定します。

## よくある質問

- ドット絵には？輪郭には MSAA を。FXAA は顔がぼやける場合があります。
- シーンを切り替えたら？ `rest()` で現在の画質を保ったまま計測をやり直します。初期画質から試すには `reset()` を使います。
- 共通のサンプル数がない場合は？MSAA を切ります。
- とても遅い端末で画質が下がらないのはなぜ？既定では、1 フレーム 42～250 ミリ秒だけを遅いと数えます。それより長い間隔はタブが隠れたものとみなし、計測をやり直します。さらに遅い端末に対応するには `gap` を 1000 などに上げ、タブが隠れたときに `rest()` を呼びます。
- スマホで輪郭がギザギザのままなのはなぜ？使用量が `budget`（既定は 32 MiB）を超えると、`createSampling` は 0 を返します。1000×1000 では 4、1920×1080 では 2、スマホ全画面の 1080×2400 では 0 です。`createSampling({ budget: 64 * 1024 * 1024 })` のように上げるか、描画解像度を下げてください。
