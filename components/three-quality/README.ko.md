# 3D 그래픽 설정

화질과 안티앨리어싱을 선택합니다. 화면이 계속 끊기면 직접 선택한 항목은 유지하고 효과를 줄일 수 있습니다.

**언제 쓰나요**: 자체 메뉴에서 화질을 고르게 하려는 Three.js 게임에 씁니다. 2D 카드나 원래 가벼운 장면에는 필요 없습니다. 게임에서 렌더링 루프와 조작, 저장을 관리합니다.

![3D 그래픽 설정](media/cover.webp)

*Three.js r187 · MSAA / FXAA*

## 설치

```sh
hearthroom component add community/three-quality --dir my-game
hearthroom media manifest my-game
```

`assets/components/community/three-quality@0.1.0/` → `use('three-quality')`

## 사용 예시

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

[Three.js 전체 예제](https://github.com/hearthroom/components-community/blob/main/components/three-quality/examples/only.mjs)에서 크기 조절과 장면 전환 방법을 확인할 수 있습니다. 컴포넌트를 설치해도 이 파일은 받아지지 않으니 공개 저장소에서 복사하세요.

`width`와 `height`는 그리기 버퍼의 물리 픽셀 수입니다. `budget`은 바이트 단위로, `slow`와 `gap`은 밀리초 단위로 지정하세요.

## 자주 묻는 질문

- 픽셀 아트에는? 윤곽선은 MSAA를 권합니다. FXAA는 얼굴이 흐려질 수 있습니다.
- 장면이 바뀌면? `rest()`로 현재 화질을 유지하면서 측정을 다시 시작하세요. 처음 화질부터 다시 시도하려면 `reset()`을 사용하세요.
- 공통 샘플 수가 없으면? MSAA를 끄세요.
- 아주 느린 기기에서 화질이 낮아지지 않는 이유는? 기본값은 프레임당 42~250밀리초만 느린 것으로 셉니다. 더 긴 간격은 탭이 가려진 것으로 보고 측정을 다시 시작합니다. 더 느린 기기까지 지원하려면 `gap`을 1000 정도로 늘리고, 탭이 가려질 때 `rest()`를 직접 호출하세요.
- 휴대폰에서 윤곽선이 여전히 거친 이유는? 사용량이 `budget`(기본 32 MiB)을 넘으면 `createSampling`이 0을 반환합니다. 1000×1000은 4, 1920×1080은 2, 휴대폰 전체 화면 1080×2400은 0입니다. `createSampling({ budget: 64 * 1024 * 1024 })`처럼 늘리거나 그리기 해상도를 낮추세요.
