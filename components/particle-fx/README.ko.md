# 무에셋 2D 파티클 효과

이 컴포넌트(`community/particle-fx`)는 DOM, Canvas 2D, Phaser, Three.js 화면 위에 투명한 2D 오버레이 캔버스를 얹어 이미지 파일 없이 불꽃, 폭발, 색종이 조각, 코인 분수, 충격 링, 참격, 회복 빛무리, 환경 날씨를 그려 줘요. 미리 할당해 둔 `TypedArray` 오브젝트 풀(고정 메모리 슬롯을 재사용해 가비지 컬렉션 끊김을 막는 구조) 덕분에 모바일 화면에서도 60 fps를 매끄럽게 유지하며, 내장 폭발 프리셋은 `community/sfx-synth` 효과음 이름과 연결돼 같은 프레임에 시청각 피드백을 터뜨려요.

모든 파티클은 분리된 내부 시각 난수로 표현 계층에서만 동작하므로 `official/game-core`의 `ctx.rng`를 읽거나 `game.state`를 바꾸지 않아요. 동작 줄이기 설정이 켜져 있으면 입자 수를 자동으로 약 80% 줄이고 플래시 링을 생략해요.

**언제 쓰나요**: 스프라이트 시트나 텍스처 이미지를 관리하지 않고 DOM, Canvas 2D, Phaser, Three.js 게임에 폭발 연출이나 날씨 파티클을 넣고 싶을 때 잘 맞아요. 3D 메시에 가려지는 3D 월드 공간 파티클이 필요하면 `official/engine-three`를 쓰고, 화면 흔들림·히트스톱·플로팅 숫자는 `community/game-juice`와 함께 연결하세요.

![community/particle-fx로 렌더링한 무에셋 파티클 폭발과 환경 효과](media/preview.webp)

*`community/particle-fx`로 렌더링한 무에셋 파티클 폭발과 환경 효과*

## 설치

```sh
hearthroom component add community/particle-fx --dir my-game
hearthroom media manifest my-game
```

`official/game-core`에 의존하지 않고 단독으로도 쓸 수 있어요. 두 번째 명령을 실행한 뒤 에셋 매니페스트에서 `dist/index.mjs`에 짧은 키 이름(예: `particle-fx`)을 붙여 두세요.

## 최소 예제

```js
const { createParticleFx } = await import(url('particle-fx'));

// 단독 사용(기본 autoLoop: true — 활성 파티클이 없으면 자동 절전 대기):
const fx = createParticleFx({ container: playArea, maxParticles: 360, dprCap: 2, sfx });
fx.burst('coinShower', 195, 320);
fx.burst('hitRing', 195, 320, { colors: ['#ff4d6d', '#ffffff'] });
const weather = fx.ambient('embers', { rate: 12 });

// 환경 파티클 정지 및 종료 시 정리:
weather.stop();
fx.destroy();
```

### `community/game-juice`와 히트스톱 `dt` 공유하기

```js
const fx = createParticleFx({ container: playArea, autoLoop: false });
const juice = createJuice({ container: playArea, particles: fx, sfx });

// requestAnimationFrame, Phaser update(time, delta), Three tick(rawDtMs) 안에서:
const dt = juice.step(rawDtMs);
fx.step(dt); // 히트스톱 동안 파티클도 공중에서 함께 멈춰요
```

## API

### `createParticleFx(options)`

`container` 안에 오버레이 캔버스를 만들고 컨트롤러를 반환해요.

| 매개변수 | 필수 | 기본값 | 설명 |
|---|---|---|---|
| `container` | 예 | — | 오버레이 `<canvas>`가 크기를 맞춰 올라갈 부모 요소 |
| `maxParticles` | 아니오 | `360` | 고정 파티클 풀 최대 용량(모바일에서는 `<= 360` 권장) |
| `dprCap` | 아니오 | `2` | 오버레이 캔버스의 기기 픽셀 비율 상한 |
| `reducedMotion` | 아니오 | `'auto'` | `'auto'`면 `prefers-reduced-motion: reduce`를 따르며 불리언 고정도 가능해요 |
| `autoLoop` | 아니오 | `true` | 내부 루프를 돌려 파티클이 없을 때 자동 대기해요. 직접 `fx.step(dt)`를 호출할 때는 `false` |
| `sfx` | 아니오 | `null` | 매핑된 폭발 프리셋 실행 시 자동으로 소리를 낼 `community/sfx-synth` 인스턴스 |

### 반환 객체 멤버

| 메서드 | 설명 |
|---|---|
| `burst(preset, x, y, overrides?)` | `container` 왼쪽 위 기준 CSS 픽셀 좌표 `(x, y)`에 파티클을 터뜨리고 `{ spawned, sfx }`를 반환해요(`{ sfx: false }`로 단발 음소거 가능) |
| `ambient(preset, { rate?, colors?, scale?, speed? })` | 지속형 환경 이미터를 시작하고 `{ stop() }`을 반환해요 |
| `step(dtMs)` | 수동으로 물리와 캔버스 그리기를 진행해요(현재 활성 입자 수를 반환해요) |
| `pause()`, `resume()` | 내부 루프를 멈추거나 재개해요 |
| `resize()` | 오버레이 캔버스 크기를 현재 `container`에 맞춰요 |
| `setSfx(sfx)`, `setReducedMotion(on)`, `clear()`, `destroy()` | 사운드 엔진 변경, 동작 줄이기 전환, 활성 입자 비우기, 캔버스 제거 |

`burst()`의 `overrides`에는 `count`, `colors`, `scale`, `speed`, `gravity`, `spreadDeg`, `angleDeg`, `shape`, `glyph`, `lifeMs`, `drag`, `sfx`, `sfxOpts`를 지정할 수 있어요.

### 내장 프리셋과 도형

| 폭발 프리셋 | 화면 연출 | 짝지어진 `sfx-synth` |
|---|---|---|
| `spark` | 빠르게 퍼지는 방향성 광선과 별빛 | `hit` |
| `explosion` | 퍼지는 충격파 링, 불꽃 조각, 피어오르는 연기 | `explosion` |
| `confetti` | 흔들리며 흩날리는 다색 색종이 조각 | `victory` |
| `coinShower` | 위로 솟구치는 금빛 분수와 반짝이는 별 | `coin` |
| `comboBurst` | 이중 네온 링, 별빛, 축하 색종이 | `levelUp` |
| `smoke` | 부드럽게 번지며 올라가는 연기 | `explosion` |
| `hitRing` | 빠른 타격 링과 방사형 불꽃 | `hit` |
| `dust` | 발걸음과 착지에 어울리는 가벼운 먼지 | `step` |
| `heal` | 떠오르는 초록 빛방울과 `+` 기호 | `heal` |
| `slash` | 날카로운 사선 참격 궤적과 별빛 | `slash` |
| `hearts` | 살랑이며 떠오르는 분홍 `♥` 기호 | `powerup` |
| `snow` | 포근하게 내리는 눈송이 | — |
| `embers` | 천천히 피어오르는 따뜻한 불씨 | — |
| `trail` | 이동 궤적용 은은한 잔상 점 | — |

환경 지속 프리셋(`AMBIENT_PRESETS`): `'snow'`, `'embers'`, `'dust'`, `'bubbles'`. 무에셋 도형(`PARTICLE_SHAPES`): `'circle'`, `'square'`, `'star'`, `'line'`, `'ring'`, `'glyph'`. `PARTICLE_PRESETS`와 `PARTICLE_SFX_MAP` 상수도 함께 내보내요.

## 자주 묻는 질문

**위에 올라간 파티클 캔버스가 아래쪽 버튼 클릭이나 터치를 가로채지 않나요?**
가로채지 않아요. 오버레이 `<canvas>`에 `pointer-events: none`과 `aria-hidden="true"`가 적용돼 있어서 모든 포인터 입력과 스크린 리더가 아래 게임 UI로 그대로 통과해요.

**`fx.burst(preset, x, y)`의 `x`, `y`는 어떤 좌표 단위인가요?**
`container`의 왼쪽 위 모서리를 원점으로 하는 CSS 픽셀 좌표예요(기기 픽셀 비율 DPR을 직접 곱할 필요가 없어요).

**파티클이 터질 때 쓰는 무작위 값이 `official/game-core` 리플레이에 영향을 주나요?**
주지 않아요. 파티클은 분리된 내부 시각 난수만 사용하며 `ctx.rng`나 `game.state`를 건드리지 않아요.

**플레이어가 기기에서 ‘동작 줄이기’를 켜면 어떻게 되나요?**
`reducedMotion: 'auto'`일 때 폭발 입자 수가 자동으로 약 20% 수준으로 줄어들고 확산 플래시 링이 생략되어 눈이 편안한 피드백을 유지해요.
